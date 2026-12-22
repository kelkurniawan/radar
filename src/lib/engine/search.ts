import type {
  CommutePeriod,
  CommuterLocation,
  FareLevel,
  LatLng,
  MacetStatus,
  OptionCategory,
  Region,
  RouteDataSources,
  RouteHandoff,
  RouteLeg,
  RouteOption,
  RouteSearchRequest,
  RouteSearchResponse,
  TravelMode,
} from "@/types/commute";
import { COMMUTER_LOCATIONS, findLocation } from "@/lib/engine/locations";
import { lastMileGoRideHandoff, rideHandoffFor, type HandoffTripContext } from "@/lib/handoff";
import type { PlannedLeg, TransitPlan } from "@/lib/transit/plan";

type Field = "origin" | "destination" | "departureTime" | "request";
type Role = "origin" | "destination";

export class RouteSearchError extends Error {
  code: string;
  field?: Field;
  constructor(code: string, message: string, field?: Field) {
    super(message);
    this.name = "RouteSearchError";
    this.code = code;
    this.field = field;
  }
}

const DISCLAIMER =
  "Heuristic estimates for planning only — not live operator fares, traffic, or availability.";
const LIVE_DISCLAIMER =
  "Jarak dan waktu jalan dihitung dari data OpenStreetMap (OSRM/Valhalla); jadwal angkutan umum dari feed GTFS. Tarif ride-hailing, kemacetan, dan akses jalan kaki/feeder adalah estimasi — bukan tarif resmi operator atau lalu lintas live. Road distance, travel time and transit schedules are real data; ride-hailing fares, congestion and walk/feeder access remain estimates.";
const RIDE_WAIT = { bike: 4, car: 6 } as const;
const pad = (n: number): string => String(n).padStart(2, "0");
const round1 = (n: number): number => Math.round(n * 10) / 10;
const round2 = (n: number): number => Math.round(n * 100) / 100;
const round500 = (n: number): number => Math.round(n / 500) * 500;
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** Real road route supplied by a routing service. */
export interface RoadMetrics {
  distanceKm: number;
  durationMin: number;
  geometry: LatLng[];
  source: "osrm" | "valhalla";
}

/** Real data injected by the live search; every field is optional and falls back to the heuristic. */
export interface SearchContext {
  origin?: CommuterLocation;
  destination?: CommuterLocation;
  /** Origin → destination by road. */
  road?: RoadMetrics;
  /** Origin → boarding station by road (park & ride). */
  accessRoad?: RoadMetrics;
  /** Alighting station → destination by road (last-mile ride). */
  lastMileRoad?: RoadMetrics;
  krl?: TransitPlan;
  transjakarta?: TransitPlan;
  /** Additional single-line itineraries across every Jabodetabek network. */
  transitPlans?: TransitPlan[];
  dataSources?: RouteDataSources;
}

export function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (d: number): number => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(s)));
}

function unit(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

interface JakartaParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number;
}
const WEEKDAY_INDEX: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

function jakartaParts(date: Date): JakartaParts {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? "";
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")) % 24,
    minute: Number(get("minute")),
    weekday: WEEKDAY_INDEX[get("weekday")] ?? 7,
  };
}

function invalidDeparture(): RouteSearchError {
  return new RouteSearchError(
    "INVALID_DEPARTURE",
    "Enter a departure time as HH:mm (24-hour) or an ISO date-time.",
    "departureTime",
  );
}

const JAKARTA_OFFSET_MIN = 7 * 60;
const ISO_DEPARTURE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(?:(Z)|([+-])(\d{2}):?(\d{2}))?)?$/;

function daysInMonth(year: number, month: number): number {
  const probe = new Date(0);
  probe.setUTCFullYear(year, month, 0);
  return probe.getUTCDate();
}

function resolveDeparture(raw: string | undefined, base: Date): { instant: Date; parts: JakartaParts } {
  if (raw === undefined || raw === "") return { instant: base, parts: jakartaParts(base) };
  const hm = /^(\d{1,2}):(\d{2})$/.exec(raw);
  if (hm) {
    const hh = Number(hm[1]);
    const mm = Number(hm[2]);
    if (hh > 23 || mm > 59) throw invalidDeparture();
    const today = jakartaParts(base);
    const instant = new Date(Date.UTC(today.year, today.month - 1, today.day, hh - 7, mm));
    return { instant, parts: jakartaParts(instant) };
  }

  const match = ISO_DEPARTURE.exec(raw);
  if (!match) throw invalidDeparture();
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = match[4] !== undefined ? Number(match[4]) : 0;
  const minute = match[5] !== undefined ? Number(match[5]) : 0;
  const second = match[6] !== undefined ? Number(match[6]) : 0;
  const millis = match[7] !== undefined ? Number(match[7].padEnd(3, "0")) : 0;
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) throw invalidDeparture();
  if (hour > 23 || minute > 59 || second > 59) throw invalidDeparture();

  let offsetMin = JAKARTA_OFFSET_MIN;
  if (match[8] === "Z") {
    offsetMin = 0;
  } else if (match[9]) {
    const offsetHour = Number(match[10]);
    const offsetMinute = Number(match[11]);
    if (offsetHour > 14 || offsetMinute > 59 || (offsetHour === 14 && offsetMinute > 0)) {
      throw invalidDeparture();
    }
    offsetMin = (match[9] === "-" ? -1 : 1) * (offsetHour * 60 + offsetMinute);
  }

  const wallClock = new Date(0);
  wallClock.setUTCFullYear(year, month - 1, day);
  wallClock.setUTCHours(hour, minute, second, millis);
  const instant = new Date(wallClock.getTime() - offsetMin * 60_000);
  if (Number.isNaN(instant.getTime())) throw invalidDeparture();
  return { instant, parts: jakartaParts(instant) };
}

function periodFor(p: JakartaParts): CommutePeriod {
  const m = p.hour * 60 + p.minute;
  const weekday = p.weekday <= 5;
  if (weekday && m >= 390 && m <= 570) return "am-peak";
  if (weekday && m >= 960 && m <= 1170) return "pm-peak";
  return "off-peak";
}

export interface ResolvedDeparture {
  instant: Date;
  parts: JakartaParts;
  period: CommutePeriod;
  minuteOfDay: number;
  departureLabel: string;
  departureIso: string;
}

/** Parses the requested departure time (defaults to now) in Asia/Jakarta time. */
export function resolveDepartureTime(raw: string | undefined, base: Date): ResolvedDeparture {
  const dep = resolveDeparture(raw, base);
  return {
    instant: dep.instant,
    parts: dep.parts,
    period: periodFor(dep.parts),
    minuteOfDay: dep.parts.hour * 60 + dep.parts.minute,
    departureLabel: `${pad(dep.parts.hour)}:${pad(dep.parts.minute)} WIB`,
    departureIso: dep.instant.toISOString(),
  };
}

export function readSearchString(value: unknown, name: string): string | undefined {
  return readString(value, name);
}

const LOCATION_BY_ID = new Map(COMMUTER_LOCATIONS.map((l) => [l.id, l] as const));

function readString(value: unknown, name: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new RouteSearchError("INVALID_REQUEST", `Field "${name}" must be a string.`, "request");
  }
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function resolvePlace(idRaw: string | undefined, queryRaw: string | undefined, role: Role): CommuterLocation {
  const fail = (kind: "MISSING" | "UNKNOWN"): RouteSearchError => {
    const code = `${kind}_${role === "origin" ? "ORIGIN" : "DESTINATION"}`;
    const message =
      kind === "MISSING"
        ? `Choose a ${role} in Indonesia to plan your trip.`
        : `We couldn't find that ${role} in Indonesia. Try another area or landmark.`;
    return new RouteSearchError(code, message, role === "origin" ? "origin" : "destination");
  };
  if (idRaw === undefined && queryRaw === undefined) throw fail("MISSING");
  const byQuery = queryRaw !== undefined ? findLocation(queryRaw) : undefined;
  if (byQuery) return byQuery;
  if (idRaw !== undefined) {
    const found = LOCATION_BY_ID.get(idRaw);
    if (found) return found;
  }
  throw fail("UNKNOWN");
}

interface Hub {
  id: string;
  name: string;
  lat: number;
  lng: number;
  region: Region;
}
const hub = (id: string, name: string, lat: number, lng: number, region: Region): Hub => ({
  id,
  name,
  lat,
  lng,
  region,
});

const HUBS: Record<string, Hub> = {
  gambir: hub("gambir", "Stasiun Gambir", -6.1767, 106.8306, "Jakarta"),
  manggarai: hub("manggarai", "Stasiun Manggarai", -6.21, 106.8503, "Jakarta"),
  sudirman: hub("sudirman", "Stasiun Sudirman", -6.2026, 106.8231, "Jakarta"),
  "tanah-abang": hub("tanah-abang", "Stasiun Tanah Abang", -6.1864, 106.8106, "Jakarta"),
  jatinegara: hub("jatinegara", "Stasiun Jatinegara", -6.215, 106.8705, "Jakarta"),
  "depok-baru": hub("depok-baru", "Stasiun Depok Baru", -6.3935, 106.8225, "Depok"),
  "pondok-cina": hub("pondok-cina", "Stasiun Pondok Cina", -6.369, 106.832, "Depok"),
  bogor: hub("bogor", "Stasiun Bogor", -6.5945, 106.7903, "Bogor"),
  tangerang: hub("tangerang", "Stasiun Tangerang", -6.1765, 106.6325, "Tangerang"),
  batuceper: hub("batuceper", "Stasiun Batuceper", -6.162, 106.665, "Tangerang"),
  serpong: hub("serpong", "Stasiun Serpong", -6.32, 106.665, "Tangerang"),
  bekasi: hub("bekasi", "Stasiun Bekasi", -6.235, 106.999, "Bekasi"),
  "bekasi-timur": hub("bekasi-timur", "Stasiun Bekasi Timur", -6.238, 107.02, "Bekasi"),
  cikarang: hub("cikarang", "Stasiun Cikarang", -6.255, 107.145, "Bekasi"),
};

const REGION_HUBS: Record<Region, string[]> = {
  Jakarta: ["gambir", "manggarai", "sudirman", "tanah-abang", "jatinegara"],
  Depok: ["depok-baru", "pondok-cina"],
  Bogor: ["bogor"],
  Tangerang: ["tangerang", "batuceper", "serpong"],
  Bekasi: ["bekasi", "bekasi-timur", "cikarang"],
};

function nearestHub(loc: CommuterLocation, pool: Hub[]): Hub {
  let best = pool[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (const h of pool) {
    const d = haversineKm(loc, h);
    if (d < bestDist) {
      bestDist = d;
      best = h;
    }
  }
  return best;
}

function pickHubs(origin: CommuterLocation, destination: CommuterLocation): [Hub, Hub] {
  const originHub = nearestHub(origin, REGION_HUBS[origin.region].map((id) => HUBS[id]));
  const destPool = REGION_HUBS[destination.region].map((id) => HUBS[id]).filter((h) => h.id !== originHub.id);
  let destHub = nearestHub(destination, destPool.length > 0 ? destPool : REGION_HUBS[destination.region].map((id) => HUBS[id]));
  if (destHub.id === originHub.id) {
    const others = Object.values(HUBS)
      .filter((h) => h.id !== originHub.id)
      .sort((a, b) => haversineKm(destination, a) - haversineKm(destination, b));
    destHub = others[0];
  }
  return [originHub, destHub];
}

function carMultFor(period: CommutePeriod, km: number, cross: boolean): number {
  if (period === "off-peak") return round2(1.0 + Math.min(0.1, km * 0.0022));
  const base = period === "pm-peak" ? 1.3 : 1.28;
  return round2(base + Math.min(0.07, km * 0.0014) + (cross ? 0.06 : 0));
}

function bikeMultFor(period: CommutePeriod, carMult: number): number {
  return round2(Math.max(1.0, carMult - (period === "off-peak" ? 0.03 : 0.06)));
}

function roadMacet(kind: "bike" | "car", mult: number): MacetStatus {
  if (kind === "car") return mult >= 1.3 ? "high" : mult >= 1.12 ? "moderate" : "low";
  return mult >= 1.34 ? "high" : mult >= 1.12 ? "moderate" : "low";
}

type SurgeKind = "gojek-bike" | "grab-bike" | "gojek-car" | "grab-car" | "indrive" | "smdrives";

function surgeFor(kind: SurgeKind, period: CommutePeriod, seed: string): number {
  const r = unit(`${seed}|${kind}`);
  let lo: number;
  let hi: number;
  let t = r;
  if (period === "off-peak") {
    if (kind === "indrive") {
      lo = 0.94;
      hi = 1.0;
    } else if (kind === "smdrives") {
      lo = 0.97;
      hi = 1.02;
    } else {
      lo = 1.0;
      hi = 1.05;
    }
  } else if (kind === "indrive") {
    lo = 1.08;
    hi = 1.18;
  } else if (kind === "smdrives") {
    lo = 1.12;
    hi = 1.24;
  } else if (kind === "gojek-bike" || kind === "grab-bike") {
    lo = 1.15;
    hi = 1.28;
  } else {
    lo = 1.22;
    hi = 1.4;
    t = 0.45 + 0.55 * r;
  }
  return round2(lo + (hi - lo) * t);
}

function fareLevelFor(surge: number): FareLevel {
  return surge >= 1.3 ? "high" : surge >= 1.12 ? "elevated" : "normal";
}

function rideFareReason(provider: string, surge: number, level: FareLevel, period: CommutePeriod): string {
  if (level === "normal") {
    return period === "off-peak"
      ? "No peak surge on this provider right now."
      : `${provider} is holding this fare near the normal rate despite peak demand.`;
  }
  const pct = Math.max(1, Math.round((surge - 1) * 100));
  return level === "high"
    ? `High peak-hour demand lifts this ride-hailing fare about ${pct}% above the normal rate.`
    : `Peak-hour surge lifts this ride-hailing fare about ${pct}% above the normal rate.`;
}

function rideBaseFare(kind: "bike" | "car", km: number): number {
  return kind === "bike" ? Math.max(9000, 2500 + 2300 * km) : Math.max(18000, 6000 + 4600 * km);
}

function krlFare(km: number): number {
  return clamp(3000 + Math.ceil(Math.max(0, km - 25) / 10) * 1000, 3000, 7000);
}

function walkDur(km: number): number {
  return clamp(Math.ceil((km / 4.5) * 60), 1, 15);
}

interface LegDraft {
  mode: TravelMode;
  provider: string;
  from: string;
  to: string;
  durationMin: number;
  distanceKm: number;
  fareIdr: number;
  note?: string;
}

function finalizeLegs(legs: LegDraft[]): { legs: RouteLeg[]; distanceKm: number; durationMin: number; fareIdr: number } {
  const out = legs.map((l) => ({
    ...l,
    distanceKm: round1(Math.max(0, l.distanceKm)),
    durationMin: Math.max(l.mode === "walk" ? 1 : 0, Math.round(l.durationMin)),
    fareIdr: Math.max(0, Math.round(l.fareIdr)),
  }));
  const durationMin = out.reduce((s, l) => s + l.durationMin, 0);
  const distanceKm = round1(out.reduce((s, l) => s + l.distanceKm, 0));
  const rawTotal = out.reduce((s, l) => s + l.fareIdr, 0);
  const target = round500(rawTotal);
  let diff = target - rawTotal;
  let guard = 0;
  while (diff !== 0 && guard <= out.length + 1) {
    let idx = 0;
    for (let i = 1; i < out.length; i++) if (out[i].fareIdr > out[idx].fareIdr) idx = i;
    if (out[idx].fareIdr === 0) break;
    out[idx].fareIdr = Math.max(0, out[idx].fareIdr + diff);
    diff = target - out.reduce((s, l) => s + l.fareIdr, 0);
    guard++;
  }
  const fareIdr = out.reduce((s, l) => s + l.fareIdr, 0);
  const finalLegs: RouteLeg[] = out.map((l, i) => ({
    id: `leg-${i + 1}`,
    mode: l.mode,
    provider: l.provider,
    from: l.from,
    to: l.to,
    durationMin: l.durationMin,
    distanceKm: l.distanceKm,
    fareIdr: l.fareIdr,
    note: l.note,
  }));
  return { legs: finalLegs, distanceKm, durationMin, fareIdr };
}

function dedupePath(points: LatLng[]): LatLng[] {
  const out: LatLng[] = [];
  for (const p of points) {
    const prev = out[out.length - 1];
    if (!prev || Math.abs(prev.lat - p.lat) > 1e-6 || Math.abs(prev.lng - p.lng) > 1e-6) {
      out.push({ lat: p.lat, lng: p.lng });
    }
  }
  return out;
}

function directPath(o: CommuterLocation, d: CommuterLocation): LatLng[] {
  const dLat = d.lat - o.lat;
  const dLng = d.lng - o.lng;
  return [
    { lat: o.lat, lng: o.lng },
    { lat: round6((o.lat + d.lat) / 2 - dLng * 0.12), lng: round6((o.lng + d.lng) / 2 + dLat * 0.12) },
    { lat: d.lat, lng: d.lng },
  ];
}

function corridorPath(o: CommuterLocation, d: CommuterLocation): LatLng[] {
  const dLat = d.lat - o.lat;
  const dLng = d.lng - o.lng;
  return [
    { lat: o.lat, lng: o.lng },
    { lat: round6(o.lat + dLat * 0.2 - dLng * 0.08), lng: round6(o.lng + dLng * 0.2 + dLat * 0.08) },
    { lat: round6(o.lat + dLat * 0.8 - dLng * 0.08), lng: round6(o.lng + dLng * 0.8 + dLat * 0.08) },
    { lat: d.lat, lng: d.lng },
  ];
}

interface OptionDraft {
  id: string;
  title: string;
  category: OptionCategory;
  accommodation: string;
  provider: string;
  providers: string[];
  summary: string;
  legs: LegDraft[];
  baselineDurationMin: number;
  macetStatus: MacetStatus;
  macetReason: string;
  fareLevel: FareLevel;
  fareReason: string;
  lowFactor?: number;
  path: LatLng[];
  handoff?: RouteHandoff;
}

function assemble(d: OptionDraft): RouteOption {
  const f = finalizeLegs(d.legs);
  const fare = f.fareIdr;
  const lo = Math.min(fare, round500(fare * (d.lowFactor ?? 0.93)));
  const hi = Math.max(fare, round500(fare * 1.1));
  const option: RouteOption = {
    id: d.id,
    title: d.title,
    category: d.category,
    accommodation: d.accommodation,
    provider: d.provider,
    providers: d.providers,
    summary: d.summary,
    legs: f.legs,
    distanceKm: f.distanceKm,
    durationMin: f.durationMin,
    baselineDurationMin: Math.max(1, Math.round(d.baselineDurationMin)),
    estimatedFareIdr: fare,
    fareRangeIdr: [lo, hi],
    macetStatus: d.macetStatus,
    macetReason: d.macetReason,
    fareAlert: d.fareLevel !== "normal",
    fareLevel: d.fareLevel,
    fareReason: d.fareReason,
    isOptimal: false,
    optimalScore: 0,
    tags: [],
    path: dedupePath(d.path),
  };
  if (d.handoff) {
    option.handoff = d.handoff;
    if (d.handoff.deepLinkUrl) option.deepLinkUrl = d.handoff.deepLinkUrl;
  }
  return option;
}

interface TaxiFare {
  flagFallIdr: number;
  perKmIdr: number;
  minFareIdr: number;
}

interface RideSpec {
  id: string;
  title: string;
  mode: "motorcycle" | "car";
  provider: string;
  /** Surge model; absent for metered taxis, which are priced by distance instead. */
  kind?: SurgeKind;
  accommodation: string;
  summary: string;
  taxi?: TaxiFare;
}
const RIDE_SPECS: RideSpec[] = [
  { id: "goride", title: "GoRide", mode: "motorcycle", provider: "Gojek", kind: "gojek-bike", accommodation: "Motorcycle ride-hailing", summary: "Door-to-door motorcycle ride via the toll-free city route." },
  { id: "grabbike", title: "GrabBike", mode: "motorcycle", provider: "Grab", kind: "grab-bike", accommodation: "Motorcycle ride-hailing", summary: "Door-to-door motorcycle ride with quick pickup near your origin." },
  { id: "gocar", title: "GoCar", mode: "car", provider: "Gojek", kind: "gojek-car", accommodation: "Car ride-hailing", summary: "Air-conditioned car door-to-door with an upfront fare." },
  { id: "grabcar", title: "GrabCar", mode: "car", provider: "Grab", kind: "grab-car", accommodation: "Car ride-hailing", summary: "Private car ride door-to-door, handy for passengers and luggage." },
  { id: "indrive", title: "inDrive", mode: "car", provider: "inDrive", kind: "indrive", accommodation: "Car ride-hailing", summary: "Negotiated-fare car ride that often undercuts other providers." },
  { id: "smdrives", title: "SMDrives", mode: "car", provider: "SMDrives", kind: "smdrives", accommodation: "Car ride-hailing", summary: "Local car ride-hailing with steady pricing through the day." },
  { id: "bluebird", title: "Blue Bird", mode: "car", provider: "Blue Bird", accommodation: "Regular taxi", summary: "Metered Blue Bird taxi door-to-door, booked in the MyBluebird app.", taxi: { flagFallIdr: 7500, perKmIdr: 4500, minFareIdr: 20000 } },
  { id: "silverbird", title: "Silver Bird", mode: "car", provider: "Silver Bird", accommodation: "Premium taxi", summary: "Executive Silver Bird taxi with a larger cabin, booked in the MyBluebird app.", taxi: { flagFallIdr: 13000, perKmIdr: 6800, minFareIdr: 35000 } },
  { id: "express-taxi", title: "Express Taxi", mode: "car", provider: "Express Taxi", accommodation: "Regular taxi", summary: "Metered Express Taxi, ordered by phone or WhatsApp.", taxi: { flagFallIdr: 7000, perKmIdr: 4200, minFareIdr: 18000 } },
  { id: "grabtaxi", title: "GrabTaxi", mode: "car", provider: "Grab", accommodation: "Taxi via app", summary: "Licensed taxi dispatched through the Grab app.", taxi: { flagFallIdr: 7500, perKmIdr: 4600, minFareIdr: 20000 } },
  { id: "greensm", title: "Green SM", mode: "car", provider: "Green SM", accommodation: "Electric taxi", summary: "Electric Green SM taxi; verified service in Jakarta, wider Jabodetabek coverage may vary.", taxi: { flagFallIdr: 8000, perKmIdr: 4800, minFareIdr: 22000 } },
];

function taxiFare(spec: TaxiFare, km: number): number {
  return round500(Math.max(spec.minFareIdr, spec.flagFallIdr + spec.perKmIdr * km));
}

function accessLeg(fromName: string, h: Hub, loc: CommuterLocation): { leg: LegDraft; leftoverKm: number } {
  const raw = haversineKm(loc, h);
  if (raw <= 1.3) {
    const dist = round1(clamp(raw, 0.1, 5));
    return {
      leg: { mode: "walk", provider: "Walk", from: fromName, to: h.name, durationMin: walkDur(dist), distanceKm: dist, fareIdr: 0, note: "Short walk to the station." },
      leftoverKm: Math.max(0, raw - dist),
    };
  }
  const dist = round1(Math.min(raw, 5));
  return {
    leg: { mode: "feeder", provider: "JakLingko", from: fromName, to: h.name, durationMin: Math.ceil((dist / 16) * 60) + 3, distanceKm: dist, fareIdr: 0, note: "JakLingko feeder to the station." },
    leftoverKm: Math.max(0, raw - dist),
  };
}

function planLeg(leg: PlannedLeg, from: string, to: string): LegDraft {
  return {
    mode: leg.mode,
    provider: leg.provider,
    from,
    to,
    durationMin: leg.durationMin,
    distanceKm: leg.distanceKm,
    fareIdr: leg.fareIdr,
    note: leg.note,
  };
}

function planLegs(
  plan: TransitPlan,
  origin: CommuterLocation,
  destination: CommuterLocation,
): LegDraft[] {
  return [
    planLeg(plan.accessLeg, origin.name, plan.board.name),
    planLeg(plan.transitLeg, plan.board.name, plan.alight.name),
    planLeg(plan.egressLeg, plan.alight.name, destination.name),
  ];
}

/** Schedule-free duration: the ride without the platform wait. */
function planBaseline(plan: TransitPlan): number {
  return (
    plan.accessLeg.durationMin +
    Math.max(1, plan.transitDurationMin - plan.waitMin) +
    plan.egressLeg.durationMin
  );
}

const calmestRank = (s: MacetStatus): number => (s === "low" ? 0 : s === "moderate" ? 1 : 2);

function transitTitle(plan: TransitPlan): string {
  switch (plan.network) {
    case "MRT":
      return `MRT ${plan.shortName}`;
    case "KRL":
      return "KRL " + plan.shortName;
    default:
      return `${plan.network} ${plan.shortName}`;
  }
}

function transitAccommodation(plan: TransitPlan): string {
  switch (plan.network) {
    case "KRL":
      return "Commuter rail";
    case "MRT":
      return "MRT subway";
    case "LRT":
      return "Light rail";
    case "TransJakarta":
      return "BRT bus";
    case "Transjabodetabek":
      return "Suburban bus";
    case "Royaltrans":
      return "Premium feeder bus";
    case "JakLingko":
      return "Feeder microtransit";
    default:
      return "Integration bus";
  }
}

function transitFareReason(plan: TransitPlan): string {
  switch (plan.network) {
    case "TransJakarta":
      return "TransJakarta charges a flat fare and is not surge-priced.";
    case "Transjabodetabek":
      return "Transjabodetabek charges a flat fare and is not surge-priced.";
    case "Royaltrans":
      return "Royaltrans charges a flat premium fare and is not surge-priced.";
    case "JakLingko":
      return "JakLingko microtransit is free of charge and is not surge-priced.";
    case "Bus Integrasi":
      return "Bus Integrasi charges a flat fare and is not surge-priced.";
    default:
      return `${plan.provider} fares follow the distance-based tariff and are not surge-priced.`;
  }
}

function alternativeTransitOption(
  plan: TransitPlan,
  origin: CommuterLocation,
  destination: CommuterLocation,
  period: CommutePeriod,
  peakWord: string,
  carMult: number,
): RouteOption {
  const rail = plan.mode !== "bus";
  const busStatus: MacetStatus =
    period === "off-peak" ? "low" : plan.network === "TransJakarta" ? "moderate" : carMult >= 1.4 ? "high" : "moderate";
  const status: MacetStatus = rail ? "low" : busStatus;
  const macetReason = rail
    ? "Rail avoids road congestion; only the first mile is affected."
    : period === "off-peak"
      ? "Off-peak roads around this route are moving normally."
      : `${peakWord} peak may slow the road portion of this ${plan.network} route.`;
  const unit = plan.mode === "bus" ? "halte" : "stasiun";
  return assemble({
    id: `transit-${plan.lineId}`,
    title: transitTitle(plan),
    category: "public-transit",
    accommodation: transitAccommodation(plan),
    provider: plan.provider,
    providers: [plan.provider],
    summary: `${plan.lineName} arah ${plan.headsign} · ${plan.stopCount} ${unit}.`,
    legs: planLegs(plan, origin, destination),
    baselineDurationMin: planBaseline(plan),
    macetStatus: status,
    macetReason,
    fareLevel: "normal",
    fareReason: transitFareReason(plan),
    path: plan.path,
  });
}

/**
 * Offline route engine. Kept synchronous and dependency-free so tests and the
 * deterministic fallback never touch the network.
 */
export function searchRoutes(input: RouteSearchRequest, now?: Date): RouteSearchResponse {
  return searchRoutesWithContext(input, now, {});
}

/**
 * Route engine driven by optional real data (road routes, GTFS transit plans,
 * resolved places). Anything missing falls back to the heuristic estimate.
 */
export function searchRoutesWithContext(
  input: RouteSearchRequest,
  now: Date | undefined,
  context: SearchContext,
): RouteSearchResponse {
  const safe: Record<string, unknown> = input !== null && typeof input === "object" ? (input as unknown as Record<string, unknown>) : {};
  const originId = readString(safe.originId, "originId");
  const destinationId = readString(safe.destinationId, "destinationId");
  const originQuery = readString(safe.originQuery, "originQuery");
  const destinationQuery = readString(safe.destinationQuery, "destinationQuery");
  const rawDeparture = readString(safe.departureTime, "departureTime");

  const origin = context.origin ?? resolvePlace(originId, originQuery, "origin");
  const destination = context.destination ?? resolvePlace(destinationId, destinationQuery, "destination");
  if (origin.id === destination.id || haversineKm(origin, destination) < 0.06) {
    throw new RouteSearchError(
      "SAME_LOCATION",
      "Origin and destination are the same place. Pick two different locations.",
      "destination",
    );
  }

  const dep = resolveDeparture(rawDeparture, now ?? new Date());
  const period = periodFor(dep.parts);
  const minuteOfDay = dep.parts.hour * 60 + dep.parts.minute;
  const departureLabel = `${pad(dep.parts.hour)}:${pad(dep.parts.minute)} WIB`;
  const departureIso = dep.instant.toISOString();

  const havKm = haversineKm(origin, destination);
  const road = context.road;
  const roadKm = road ? round1(Math.max(0.3, road.distanceKm)) : round1(Math.max(1.2, havKm * 1.28));
  const longTrip = roadKm >= 7;
  const cross = origin.region !== destination.region && roadKm >= 15;
  const carMult = carMultFor(period, roadKm, cross);
  const bikeMult = bikeMultFor(period, carMult);
  const seed = `${origin.id}>${destination.id}|${minuteOfDay}`;
  const peakWord = period === "pm-peak" ? "Evening" : "Morning";
  const corridor = origin.region === destination.region ? `${origin.region} cross-town` : `${origin.region} → ${destination.region}`;
  const options: RouteOption[] = [];
  const ridePath = road ? road.geometry : directPath(origin, destination);

  for (const spec of RIDE_SPECS) {
    const bike = spec.mode === "motorcycle";
    const mult = bike ? bikeMult : carMult;
    const travelMin = road
      ? road.durationMin * (bike ? 0.88 : 1)
      : (roadKm / (bike ? 27 : 22)) * 60;
    const freeFlow = travelMin + (bike ? RIDE_WAIT.bike : RIDE_WAIT.car);
    const baseMin = Math.round(freeFlow);
    const durationMin = Math.ceil(freeFlow * mult);
    const delay = Math.max(1, durationMin - baseMin);
    const surge = spec.kind ? surgeFor(spec.kind, period, seed) : 1;
    const level = fareLevelFor(surge);
    const fare = spec.taxi
      ? taxiFare(spec.taxi, roadKm)
      : round500(rideBaseFare(bike ? "bike" : "car", roadKm) * surge);
    const status = roadMacet(bike ? "bike" : "car", mult);
    const macetReason =
      period === "off-peak"
        ? bike
          ? "Off-peak roads are moving normally for motorbikes."
          : "Off-peak roads are moving normally."
        : `${peakWord} peak adds about ${delay} min on the ${corridor} corridor${bike ? "; motorbike filtering trims the worst of it." : "."}`;
    const handoff = rideHandoffFor(spec.id, {
      from: { name: origin.name, lat: origin.lat, lng: origin.lng },
      to: { name: destination.name, lat: destination.lat, lng: destination.lng },
      fareIdr: fare,
      departureIso,
      departureLabel,
    });
    options.push(
      assemble({
        id: spec.id,
        title: spec.title,
        category: "ride-hailing",
        accommodation: spec.accommodation,
        provider: spec.provider,
        providers: [spec.provider],
        summary: spec.summary,
        legs: [
          {
            mode: spec.mode,
            provider: spec.provider,
            from: origin.name,
            to: destination.name,
            durationMin,
            distanceKm: roadKm,
            fareIdr: fare,
            note: bike
              ? "Door-to-door ride on the fastest two-wheel route."
              : spec.taxi
                ? "Door-to-door metered taxi ride."
                : "Door-to-door car ride with air conditioning.",
          },
        ],
        baselineDurationMin: baseMin,
        macetStatus: status,
        macetReason,
        fareLevel: level,
        fareReason: spec.taxi
          ? "Metered taxi fare estimated from distance; taxis are not surge-priced."
          : rideFareReason(spec.provider, surge, level, period),
        lowFactor: spec.taxi ? 0.95 : spec.kind === "indrive" ? 0.88 : 0.93,
        path: ridePath,
        handoff,
      }),
    );
  }

  const extraPlans = context.transitPlans ?? [];
  const krlPlan = context.krl ?? extraPlans.find((plan) => plan.network === "KRL");
  const busPlan =
    context.transjakarta ?? extraPlans.find((plan) => plan.network === "TransJakarta");
  const [oh, dh] = pickHubs(origin, destination);
  const accO = accessLeg(origin.name, oh, origin);
  const accD = accessLeg(destination.name, dh, destination);
  const egress: LegDraft = {
    ...accD.leg,
    from: dh.name,
    to: destination.name,
    note: accD.leg.mode === "walk" ? "Short walk from the station." : "JakLingko feeder from the station.",
  };
  const railWait = period === "off-peak" ? 7 : 9;
  const makeRail = (km: number): LegDraft => {
    const d = round1(km);
    return {
      mode: "rail",
      provider: "KRL Commuter Line",
      from: oh.name,
      to: dh.name,
      durationMin: Math.ceil((d / 35) * 60) + railWait,
      distanceKm: d,
      fareIdr: krlFare(d),
      note: `Commuter rail with about ${railWait} min platform wait.`,
    };
  };
  const hubHav = haversineKm(oh, dh);
  const krlLeg = makeRail(Math.max(1, hubHav + accO.leftoverKm + accD.leftoverKm));

  options.push(
    krlPlan
      ? assemble({
          id: "krl",
          title: "KRL Commuter Line",
          category: "public-transit",
          accommodation: "Commuter rail",
          provider: "KRL Commuter Line",
          providers: ["KRL Commuter Line"],
          summary: `${krlPlan.lineName} arah ${krlPlan.headsign} · ${krlPlan.stopCount} stasiun.`,
          legs: planLegs(krlPlan, origin, destination),
          baselineDurationMin: planBaseline(krlPlan),
          macetStatus: "low",
          macetReason: "Rail avoids road congestion; only the first mile is affected.",
          fareLevel: "normal",
          fareReason: "KRL fares follow the distance-based tariff and are not surge-priced.",
          path: krlPlan.path,
        })
      : assemble({
          id: "krl",
          title: "KRL Commuter Line",
          category: "public-transit",
          accommodation: "Commuter rail",
          provider: "KRL Commuter Line",
          providers: ["KRL Commuter Line"],
          summary: "Commuter rail with a short walk at both ends.",
          legs: [accO.leg, krlLeg, egress],
          baselineDurationMin: accO.leg.durationMin + krlLeg.durationMin + egress.durationMin,
          macetStatus: "low",
          macetReason: "Rail avoids road congestion; only the first mile is affected.",
          fareLevel: "normal",
          fareReason: "KRL fares follow the distance-based tariff and are not surge-priced.",
          path: [origin, oh, dh, destination],
        }),
  );

  const tjWalkKm = round1(Math.min(0.4, roadKm * 0.12));
  const busKm = round1(Math.max(0.5, roadKm - 2 * tjWalkKm));
  const tjWalkMin = walkDur(tjWalkKm);
  const busWait = period === "off-peak" ? 6 : 8;
  const busMult = period === "off-peak" ? 1.03 : 1.18;
  const busFree = (busKm / 18) * 60 + busWait;
  const busDur = Math.ceil(busFree * busMult);
  const busDelay = Math.max(1, busDur - Math.round(busFree));
  const stopO = `Halte TransJakarta ${origin.area}`;
  const stopD = `Halte TransJakarta ${destination.area}`;
  const tjStatus: MacetStatus = period === "off-peak" ? "low" : carMult >= 1.4 ? "high" : "moderate";
  const tjReason =
    period === "off-peak"
      ? "BRT lanes are mostly segregated and off-peak roads are moving normally."
      : tjStatus === "high"
        ? `${peakWord} peak adds about ${busDelay} min even on the BRT corridor, with heavy roads around it.`
        : `${peakWord} peak adds about ${busDelay} min to the bus leg; dedicated lanes absorb most of the jam.`;
  options.push(
    busPlan
      ? assemble({
          id: "transjakarta",
          title: "TransJakarta",
          category: "public-transit",
          accommodation: "BRT bus",
          provider: "TransJakarta",
          providers: ["TransJakarta"],
          summary: `${busPlan.lineName} arah ${busPlan.headsign} · ${busPlan.stopCount} halte.`,
          legs: planLegs(busPlan, origin, destination),
          baselineDurationMin: planBaseline(busPlan),
          macetStatus: period === "off-peak" ? "low" : "moderate",
          macetReason:
            period === "off-peak"
              ? "BRT lanes are mostly segregated and off-peak roads are moving normally."
              : `${peakWord} peak slows the roads around the BRT corridor; dedicated lanes absorb most of the jam.`,
          fareLevel: "normal",
          fareReason: "TransJakarta charges a flat fare and is not surge-priced.",
          path: busPlan.path,
        })
      : assemble({
          id: "transjakarta",
          title: "TransJakarta",
          category: "public-transit",
          accommodation: "BRT bus",
          provider: "TransJakarta",
          providers: ["TransJakarta"],
          summary: "BRT bus along dedicated lanes with short walks at both ends.",
          legs: [
            { mode: "walk", provider: "Walk", from: origin.name, to: stopO, durationMin: tjWalkMin, distanceKm: tjWalkKm, fareIdr: 0, note: "Walk to the nearest corridor stop." },
            { mode: "bus", provider: "TransJakarta", from: stopO, to: stopD, durationMin: busDur, distanceKm: busKm, fareIdr: 3500, note: `BRT corridor with about ${busWait} min stop wait.` },
            { mode: "walk", provider: "Walk", from: stopD, to: destination.name, durationMin: tjWalkMin, distanceKm: tjWalkKm, fareIdr: 0, note: "Walk from the stop to your destination." },
          ],
          baselineDurationMin: tjWalkMin * 2 + Math.round(busFree),
          macetStatus: tjStatus,
          macetReason: tjReason,
          fareLevel: "normal",
          fareReason: "TransJakarta charges a flat fare and is not surge-priced.",
          path: corridorPath(origin, destination),
        }),
  );

  const coveredLineIds = new Set<string>();
  if (krlPlan) coveredLineIds.add(krlPlan.lineId);
  if (busPlan) coveredLineIds.add(busPlan.lineId);
  for (const plan of extraPlans) {
    if (coveredLineIds.has(plan.lineId)) continue;
    coveredLineIds.add(plan.lineId);
    options.push(
      alternativeTransitOption(plan, origin, destination, period, peakWord, carMult),
    );
  }

  if (longTrip) {
    const board = krlPlan
      ? { name: krlPlan.board.name, lat: krlPlan.board.lat, lng: krlPlan.board.lng }
      : oh;
    const alight = krlPlan
      ? { name: krlPlan.alight.name, lat: krlPlan.alight.lat, lng: krlPlan.alight.lng }
      : dh;
    const railAccess: LegDraft = krlPlan
      ? planLeg(krlPlan.accessLeg, origin.name, board.name)
      : accO.leg;
    const railTransit: LegDraft = krlPlan
      ? planLeg(krlPlan.transitLeg, board.name, alight.name)
      : krlLeg;
    const railEgress: LegDraft = krlPlan
      ? planLeg(krlPlan.egressLeg, alight.name, destination.name)
      : egress;
    const railPath = krlPlan ? krlPlan.path : [origin, oh, dh, destination];

    const lastMileRoad = context.lastMileRoad;
    const lastKm = lastMileRoad
      ? round1(Math.max(0.5, lastMileRoad.distanceKm))
      : round1(Math.max(1.2, haversineKm(alight, destination) * 1.28));
    const lastFree = (lastMileRoad ? lastMileRoad.durationMin * 0.88 : (lastKm / 27) * 60) + RIDE_WAIT.bike;
    const lastDur = Math.ceil(lastFree * bikeMult);
    const lastDelay = Math.max(1, lastDur - Math.round(lastFree));
    const lastSurge = surgeFor("gojek-bike", period, `${seed}|lastmile`);
    const lastLevel = fareLevelFor(lastSurge);
    const lastFare = round500(rideBaseFare("bike", lastKm) * lastSurge);
    // Hand off only the last-mile GoRide leg: station pickup, destination dropoff, leg fare.
    const lastMileTrip: HandoffTripContext = {
      from: { name: alight.name, lat: alight.lat, lng: alight.lng },
      to: { name: destination.name, lat: destination.lat, lng: destination.lng },
      fareIdr: lastFare,
      departureIso,
      departureLabel,
    };
    options.push(
      assemble({
        id: "krl-goride",
        title: "KRL + GoRide",
        category: "combined",
        accommodation: "Rail + first/last mile",
        provider: "KRL Commuter Line",
        providers: ["KRL Commuter Line", "Gojek"],
        summary: "Commuter rail for the long haul, finished with a GoRide bike.",
        legs: [
          railAccess,
          railTransit,
          { mode: "motorcycle", provider: "Gojek", from: alight.name, to: destination.name, durationMin: lastDur, distanceKm: lastKm, fareIdr: lastFare, note: "GoRide bike from the station to your destination." },
        ],
        baselineDurationMin: railAccess.durationMin + railTransit.durationMin + lastFree,
        macetStatus: period === "off-peak" ? "low" : "moderate",
        macetReason:
          period === "off-peak"
            ? "Rail carries the trip and the last-mile road is clear off-peak."
            : `Rail avoids the corridor jam; only the GoRide last mile faces ${peakWord.toLowerCase()} traffic (about ${lastDelay} min extra).`,
        fareLevel: lastLevel,
        fareReason: rideFareReason("Gojek", lastSurge, lastLevel, period),
        path: lastMileRoad ? [...railPath.slice(0, -1), ...lastMileRoad.geometry] : railPath,
        handoff: lastMileGoRideHandoff(lastMileTrip),
      }),
    );

    const accessRoad = context.accessRoad;
    const driveKm = accessRoad
      ? round1(Math.max(0.5, accessRoad.distanceKm))
      : round1(Math.max(1.2, haversineKm(origin, board) * 1.2));
    const driveMult = carMultFor(period, driveKm, origin.region !== oh.region && driveKm >= 15);
    const driveFree = (accessRoad ? accessRoad.durationMin : (driveKm / 22) * 60) + RIDE_WAIT.car;
    const driveDur = Math.ceil(driveFree * driveMult);
    const driveDelay = Math.max(1, driveDur - Math.round(driveFree));
    const driveFare = Math.round((5000 + 3200 * driveKm) / 100) * 100;
    const driveStatus = roadMacet("car", driveMult);
    const prReason =
      driveStatus === "high"
        ? `Driving to the park-and-ride faces heavy ${peakWord.toLowerCase()} traffic, but the rail leg is unaffected.`
        : driveStatus === "moderate"
          ? `${peakWord} peak adds about ${driveDelay} min to the short drive to park-and-ride; the train is unaffected.`
          : "Off-peak drive to the park-and-ride is smooth and the train is unaffected.";
    const prRail: LegDraft = krlPlan ? railTransit : makeRail(Math.max(1, hubHav + accD.leftoverKm));
    options.push(
      assemble({
        id: "park-ride-krl",
        title: "Park & Ride + KRL",
        category: "park-and-ride",
        accommodation: "Park & ride + commuter rail",
        provider: "Park & Ride",
        providers: ["Park & Ride", "KRL Commuter Line"],
        summary: "Drive to the station, park, then ride the commuter line into the city.",
        legs: [
          { mode: "car", provider: "Park & Ride", from: origin.name, to: `Park & Ride ${board.name}`, durationMin: driveDur, distanceKm: driveKm, fareIdr: driveFare, note: "Drive, park, and ride: parking plus fuel estimate." },
          prRail,
          railEgress,
        ],
        baselineDurationMin: driveFree + prRail.durationMin + railEgress.durationMin,
        macetStatus: driveStatus,
        macetReason: prReason,
        fareLevel: "normal",
        fareReason: "Park & Ride bundles parking with a fixed KRL fare and is not surge-priced.",
        lowFactor: 0.94,
        path: accessRoad
          ? [...accessRoad.geometry, ...(krlPlan ? krlPlan.transitPath : [oh, dh]), { lat: destination.lat, lng: destination.lng }]
          : railPath,
      }),
    );
  }

  const fares = options.map((o) => o.estimatedFareIdr);
  const durs = options.map((o) => o.durationMin);
  const minFare = Math.min(...fares);
  const maxFare = Math.max(...fares);
  const minDur = Math.min(...durs);
  const maxDur = Math.max(...durs);
  for (const o of options) {
    const costScore = maxFare === minFare ? 1 : (maxFare - o.estimatedFareIdr) / (maxFare - minFare);
    const timeScore = maxDur === minDur ? 1 : (maxDur - o.durationMin) / (maxDur - minDur);
    const macetRisk = o.macetStatus === "high" ? 1 : o.macetStatus === "moderate" ? 0.5 : 0;
    const fareRisk = o.fareLevel === "high" ? 1 : o.fareLevel === "elevated" ? 0.5 : 0;
    const raw = 100 * (0.42 * costScore + 0.38 * timeScore + 0.1 * (1 - macetRisk) + 0.1 * (1 - fareRisk));
    o.optimalScore = Math.round(clamp(raw, 0, 100) * 10) / 10;
  }

  const byFare = (a: RouteOption, b: RouteOption): number =>
    a.estimatedFareIdr - b.estimatedFareIdr || a.durationMin - b.durationMin || a.id.localeCompare(b.id);
  const byTime = (a: RouteOption, b: RouteOption): number =>
    a.durationMin - b.durationMin || a.estimatedFareIdr - b.estimatedFareIdr || a.id.localeCompare(b.id);
  const byCalm = (a: RouteOption, b: RouteOption): number =>
    calmestRank(a.macetStatus) - calmestRank(b.macetStatus) || byTime(a, b);

  const cheapest = [...options].sort(byFare)[0];
  const fastest = [...options].sort(byTime)[0];
  const calmest = [...options].sort(byCalm)[0];
  const sorted = [...options].sort(
    (a, b) => b.optimalScore - a.optimalScore || byFare(a, b),
  );
  const optimal = sorted[0];
  optimal.isOptimal = true;

  for (const o of sorted) {
    const tags: string[] = [];
    if (o.id === cheapest.id) tags.push("Cheapest");
    if (o.id === fastest.id) tags.push("Fastest");
    if (o.category === "park-and-ride") tags.push("Park & ride");
    else if (o.category === "ride-hailing") tags.push("Door-to-door");
    if (o.macetStatus === "low") tags.push("Low traffic");
    o.tags = tags.slice(0, 3);
  }

  const sortedDurs = [...durs].sort((a, b) => a - b);
  const mid = sortedDurs.length >> 1;
  const estimatedDurationMin =
    sortedDurs.length % 2 === 0 ? Math.round((sortedDurs[mid - 1] + sortedDurs[mid]) / 2) : sortedDurs[mid];

  const response: RouteSearchResponse = {
    origin,
    destination,
    metrics: {
      distanceKm: roadKm,
      baselineDurationMin: Math.round((roadKm / 22) * 60 + RIDE_WAIT.car),
      estimatedDurationMin,
      estimatedFareMinIdr: minFare,
      estimatedFareMaxIdr: maxFare,
      departureTime: dep.instant.toISOString(),
      departureLabel,
      period,
      congestionMultiplier: round2(carMult),
    },
    options: sorted,
    highlights: {
      optimalId: optimal.id,
      cheapestId: cheapest.id,
      fastestId: fastest.id,
      calmestId: calmest.id,
    },
    generatedAt: new Date().toISOString(),
    disclaimer: context.dataSources ? LIVE_DISCLAIMER : DISCLAIMER,
  };
  if (context.dataSources) response.dataSources = context.dataSources;
  return response;
}
