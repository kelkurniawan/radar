import type { LatLng, TravelMode } from "@/types/commute";
import snapshotJson from "@/lib/transit/schedule-snapshot.json";
import fleetJson from "@/lib/transit/schedule-fleet.json";

/**
 * Public-transport trip planning on top of the real GTFS Schedule snapshot
 * (Open-KRL, TransJakarta, ModaHub). Stops, line geometry, and timetables are
 * real feed data; travel times are schedule estimates, never live GPS.
 */

type RawMode = "krl" | "mrt" | "lrt" | "bus";

interface RawLine {
  id: string;
  shortName: string;
  name: string;
  mode: RawMode;
  network: string;
  color: string;
  path: [number, number][];
  stations: Array<{ name: string; lat: number; lng: number }>;
}

interface RawPattern {
  id: string;
  lineId: string;
  headsign: string;
  direction: string;
  loop: number;
  path: [number, number][];
  stops: [string, number, number, number][];
  profile: number[];
  trips?: [number, number, number][];
  freq?: [number, number, number, number, number][];
}

interface RawSnapshot {
  lines: RawLine[];
  patterns: RawPattern[];
}

interface Stop {
  name: string;
  lat: number;
  lng: number;
  frac: number;
}

interface CompiledPattern {
  raw: RawPattern;
  line: RawLine;
  stops: Stop[];
  typicalDurationSec: number;
}

const snapshot = snapshotJson as unknown as RawSnapshot;
const fleetSnapshot = fleetJson as unknown as RawSnapshot;

function typicalDuration(pattern: RawPattern): number {
  const durations: number[] = [];
  for (const trip of pattern.trips ?? []) durations.push(trip[2] - trip[1]);
  for (const rule of pattern.freq ?? []) durations.push(rule[4]);
  if (durations.length === 0) return 3600;
  const total = durations.reduce((sum, value) => sum + value, 0);
  return Math.max(300, total / durations.length);
}

function compilePatterns(source: RawSnapshot): CompiledPattern[] {
  const linesById = new Map(source.lines.map((line) => [line.id, line] as const));
  return source.patterns
    .map((raw) => {
      const line = linesById.get(raw.lineId);
      if (!line) return null;
      const stops: Stop[] = raw.stops.map(([name, lat, lng, frac]) => ({ name, lat, lng, frac }));
      if (stops.length < 2) return null;
      return { raw, line, stops, typicalDurationSec: typicalDuration(raw) };
    })
    .filter((pattern): pattern is CompiledPattern => pattern !== null);
}

const COMPILED_PATTERNS: CompiledPattern[] = compilePatterns(snapshot);

function reversePattern(pattern: CompiledPattern): CompiledPattern {
  const stops = [...pattern.stops].reverse().map((stop) => ({ ...stop, frac: 1 - stop.frac }));
  const raw: RawPattern = {
    ...pattern.raw,
    path: [...pattern.raw.path].reverse(),
    stops: stops.map((stop) => [stop.name, stop.lat, stop.lng, stop.frac]),
    headsign: pattern.stops[0]?.name ?? pattern.raw.headsign,
    direction: pattern.raw.direction === "inbound" ? "outbound" : "inbound",
  };
  return { raw, line: pattern.line, stops, typicalDurationSec: pattern.typicalDurationSec };
}

/**
 * The full GTFS fleet adds one opposite-direction pattern for every one-way
 * line that only publishes a single pattern, so both travel directions work.
 */
const COMPILED_FLEET_PATTERNS: CompiledPattern[] = (() => {
  const patterns = compilePatterns(fleetSnapshot);
  const patternCountByLine = new Map<string, number>();
  for (const pattern of patterns) {
    patternCountByLine.set(pattern.line.id, (patternCountByLine.get(pattern.line.id) ?? 0) + 1);
  }
  const withReverses: CompiledPattern[] = [];
  for (const pattern of patterns) {
    withReverses.push(pattern);
    if (patternCountByLine.get(pattern.line.id) === 1 && pattern.raw.loop === 0) {
      withReverses.push(reversePattern(pattern));
    }
  }
  return withReverses;
})();

const WALK_SPEED_KMH = 4.8;
const WALK_DETOUR = 1.25;
const FEEDER_SPEED_KMH = 16;
const FEEDER_DETOUR = 1.3;
const FEEDER_PENALTY_MIN = 4;
const WALK_MAX_KM = { rail: 1.5, bus: 1.2 } as const;
/** Single-line GTFS plans only make sense when both endpoints are near the line's corridor. */
const MAX_SINGLE_LINE_ACCESS_KM = 45;

function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (deg: number): number => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(s)));
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

function nearestStopIndex(stops: Stop[], point: LatLng, exclude = -1): number {
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < stops.length; index += 1) {
    if (index === exclude) continue;
    const distance = haversineKm(point, stops[index]);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  }
  return best;
}

function modeFor(line: RawLine): TravelMode {
  switch (line.mode) {
    case "krl":
      return "rail";
    case "mrt":
      return "mrt";
    case "lrt":
      return "lrt";
    default:
      return "bus";
  }
}

export function providerLabelFor(line: RawLine): string {
  return line.network === "KRL" ? "KRL Commuter Line" : line.network;
}

/** Distance-based public transport tariffs (IDR), rounded to the nearest Rp500. */
export function fareForLine(line: RawLine, distanceKm: number): number {
  const round500 = (value: number): number => Math.round(value / 500) * 500;
  switch (line.network) {
    case "KRL":
      return Math.min(7000, Math.max(3000, round500(3000 + Math.ceil(Math.max(0, distanceKm - 25) / 10) * 1000)));
    case "MRT":
      return round500(Math.min(14000, 3000 + Math.ceil(Math.max(0, distanceKm - 1) / 3) * 1000));
    case "LRT":
      return line.name.toLowerCase().includes("jabodebek")
        ? round500(Math.min(10000, 5000 + Math.ceil(Math.max(0, distanceKm - 1)) * 700))
        : 5000;
    case "TransJakarta":
    case "Bus Integrasi":
      return 3500;
    case "Transjabodetabek":
      return 5000;
    case "Royaltrans":
      return 15000;
    case "JakLingko":
      return 0;
    default:
      return 3500;
  }
}

function accessLeg(
  fromName: string,
  toName: string,
  straightKm: number,
  kind: "rail" | "bus",
): { mode: TravelMode; provider: string; durationMin: number; distanceKm: number; note: string } {
  if (straightKm <= WALK_MAX_KM[kind]) {
    const distanceKm = round1(Math.max(0.1, straightKm * WALK_DETOUR));
    return {
      mode: "walk",
      provider: "Jalan kaki",
      durationMin: Math.max(2, Math.ceil((distanceKm / WALK_SPEED_KMH) * 60)),
      distanceKm,
      note: `Jalan kaki ±${distanceKm} km.`,
    };
  }
  const distanceKm = round1(straightKm * FEEDER_DETOUR);
  return {
    mode: "feeder",
    provider: "Angkot / feeder",
    durationMin: Math.ceil((distanceKm / FEEDER_SPEED_KMH) * 60) + FEEDER_PENALTY_MIN,
    distanceKm,
    note: "Feeder/angkot ke halte atau stasiun; tarif feeder belum dihitung.",
  };
}

function clockLabel(seconds: number): string {
  const normalized = ((Math.round(seconds) % 86400) + 86400) % 86400;
  const hours = Math.floor(normalized / 3600);
  const minutes = Math.floor((normalized % 3600) / 60);
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

interface ScheduleResult {
  scheduled: boolean;
  waitMin: number;
  rideMin: number;
  note: string;
}

/** Next scheduled departure from the boarding stop, using the WIB timetable. */
function solveSchedule(
  pattern: CompiledPattern,
  boardFrac: number,
  alightFrac: number,
  departure: Date,
): ScheduleResult {
  const shifted = new Date(departure.getTime() + 7 * 3600 * 1000);
  const dayIndex = (shifted.getUTCDay() + 6) % 7;
  const daySeconds =
    shifted.getUTCHours() * 3600 +
    shifted.getUTCMinutes() * 60 +
    shifted.getUTCSeconds() +
    shifted.getUTCMilliseconds() / 1000;

  const contexts = [
    { bit: 1 << dayIndex, time: daySeconds },
    { bit: 1 << ((dayIndex + 6) % 7), time: daySeconds + 86400 },
  ];

  let best: { wait: number; ride: number; board: number } | null = null;

  for (const context of contexts) {
    for (const [mask, startSec, endSec] of pattern.raw.trips ?? []) {
      if (!(mask & context.bit)) continue;
      const duration = endSec - startSec;
      if (duration <= 0) continue;
      const board = startSec + boardFrac * duration;
      const arrive = startSec + alightFrac * duration;
      if (board < context.time - 90 || arrive <= board) continue;
      const candidate = { wait: Math.max(0, board - context.time), ride: arrive - board, board };
      if (!best || candidate.wait < best.wait || (candidate.wait === best.wait && candidate.ride < best.ride)) {
        best = candidate;
      }
    }

    for (const [mask, ruleStart, ruleEnd, headwaySec, durationSec] of pattern.raw.freq ?? []) {
      if (!(mask & context.bit) || headwaySec <= 0 || durationSec <= 0) continue;
      const offset = boardFrac * durationSec;
      const k = Math.max(0, Math.ceil((context.time - offset - ruleStart) / headwaySec));
      const start = ruleStart + k * headwaySec;
      if (start > ruleEnd) continue;
      const board = start + offset;
      const arrive = start + alightFrac * durationSec;
      if (arrive <= board) continue;
      const candidate = { wait: Math.max(0, board - context.time), ride: arrive - board, board };
      if (!best || candidate.wait < best.wait || (candidate.wait === best.wait && candidate.ride < best.ride)) {
        best = candidate;
      }
    }
  }

  if (best) {
    const waitMin = Math.round(best.wait / 60);
    return {
      scheduled: true,
      waitMin,
      rideMin: Math.max(1, Math.round(best.ride / 60)),
      note: `Jadwal GTFS: naik ${clockLabel(best.board)} WIB, tunggu ±${waitMin} mnt · estimasi jadwal, bukan GPS resmi.`,
    };
  }

  const rideSec = Math.max(60, (alightFrac - boardFrac) * pattern.typicalDurationSec);
  const waitMin = pattern.line.mode === "bus" ? 6 : 8;
  return {
    scheduled: false,
    waitMin,
    rideMin: Math.max(1, Math.round(rideSec / 60)),
    note: "Di luar jam layanan pada feed GTFS · durasi memakai rata-rata jadwal.",
  };
}

function slicePatternPath(
  pattern: CompiledPattern,
  boardIndex: number,
  alightIndex: number,
): LatLng[] {
  const stops = pattern.stops;
  const board = stops[boardIndex];
  const alight = stops[alightIndex];
  const path = pattern.raw.path.map(([lat, lng]) => ({ lat, lng }));
  let points: LatLng[] = [];

  if (path.length === stops.length) {
    points = path.slice(boardIndex, alightIndex + 1);
  } else if (path.length >= 2) {
    const from = Math.floor(board.frac * (path.length - 1));
    const to = Math.ceil(alight.frac * (path.length - 1));
    points = path.slice(Math.min(from, to), Math.max(from, to) + 1);
  }

  const geometry = [{ lat: board.lat, lng: board.lng }, ...points, { lat: alight.lat, lng: alight.lng }];
  const deduped: LatLng[] = [];
  for (const point of geometry) {
    const previous = deduped[deduped.length - 1];
    if (previous && Math.abs(previous.lat - point.lat) < 1e-6 && Math.abs(previous.lng - point.lng) < 1e-6) {
      continue;
    }
    deduped.push({ lat: Math.round(point.lat * 1e6) / 1e6, lng: Math.round(point.lng * 1e6) / 1e6 });
  }
  return deduped;
}

export interface PlannedLeg {
  mode: TravelMode;
  provider: string;
  from: string;
  to: string;
  durationMin: number;
  distanceKm: number;
  fareIdr: number;
  note?: string;
}

export interface TransitPlan {
  lineId: string;
  lineName: string;
  shortName: string;
  network: string;
  provider: string;
  headsign: string;
  mode: TravelMode;
  board: { name: string; lat: number; lng: number };
  alight: { name: string; lat: number; lng: number };
  transitDistanceKm: number;
  transitDurationMin: number;
  waitMin: number;
  fareIdr: number;
  scheduled: boolean;
  scheduleNote: string;
  stopCount: number;
  /** Geometry between the boarding and alighting stops, in travel order. */
  transitPath: LatLng[];
  /** Origin → boarding stop → line geometry → alighting stop → destination. */
  path: LatLng[];
  accessLeg: PlannedLeg;
  transitLeg: PlannedLeg;
  egressLeg: PlannedLeg;
  totalDurationMin: number;
  totalDistanceKm: number;
}

export interface PlanOptions {
  /** Departure instant; the timetable is evaluated in Asia/Jakarta time. */
  departure: Date;
  modes?: RawMode[];
  networks?: string[];
  lineIds?: string[];
}

function buildPlan(
  pattern: CompiledPattern,
  from: LatLng,
  to: LatLng,
  boardIndex: number,
  alightIndex: number,
  departure: Date,
): TransitPlan {
  const stops = pattern.stops;
  const board = stops[boardIndex];
  const alight = stops[alightIndex];
  const kind = pattern.line.mode === "bus" ? "bus" : "rail";

  let transitDistanceKm = 0;
  for (let index = boardIndex; index < alightIndex; index += 1) {
    transitDistanceKm += haversineKm(stops[index], stops[index + 1]);
  }
  transitDistanceKm = round1(Math.max(0.3, transitDistanceKm));

  const schedule = solveSchedule(pattern, board.frac, alight.frac, departure);
  const provider = providerLabelFor(pattern.line);
  const fareIdr = fareForLine(pattern.line, transitDistanceKm);
  const transitDurationMin = schedule.rideMin + schedule.waitMin;
  const stopCount = alightIndex - boardIndex;

  const access = accessLeg("Titik asal", board.name, haversineKm(from, board), kind);
  const egress = accessLeg(alight.name, "Tujuan", haversineKm(alight, to), kind);
  const transitPath = slicePatternPath(pattern, boardIndex, alightIndex);

  const accessLegPlan: PlannedLeg = {
    mode: access.mode,
    provider: access.provider,
    from: "Titik asal",
    to: board.name,
    durationMin: access.durationMin,
    distanceKm: access.distanceKm,
    fareIdr: 0,
    note: access.note,
  };
  const egressLegPlan: PlannedLeg = {
    mode: egress.mode,
    provider: egress.provider,
    from: alight.name,
    to: "Tujuan",
    durationMin: egress.durationMin,
    distanceKm: egress.distanceKm,
    fareIdr: 0,
    note: egress.note,
  };
  const transitLegPlan: PlannedLeg = {
    mode: modeFor(pattern.line),
    provider,
    from: board.name,
    to: alight.name,
    durationMin: transitDurationMin,
    distanceKm: transitDistanceKm,
    fareIdr,
    note: `${pattern.line.name} arah ${pattern.raw.headsign} · ${stopCount} perhentian · ${schedule.note}`,
  };

  const path: LatLng[] = [
    { lat: from.lat, lng: from.lng },
    ...transitPath,
    { lat: to.lat, lng: to.lng },
  ];

  return {
    lineId: pattern.line.id,
    lineName: pattern.line.name,
    shortName: pattern.line.shortName,
    network: pattern.line.network,
    provider,
    headsign: pattern.raw.headsign,
    mode: modeFor(pattern.line),
    board: { name: board.name, lat: board.lat, lng: board.lng },
    alight: { name: alight.name, lat: alight.lat, lng: alight.lng },
    transitDistanceKm,
    transitDurationMin,
    waitMin: schedule.waitMin,
    fareIdr,
    scheduled: schedule.scheduled,
    scheduleNote: schedule.note,
    stopCount,
    transitPath,
    path,
    accessLeg: accessLegPlan,
    transitLeg: transitLegPlan,
    egressLeg: egressLegPlan,
    totalDurationMin: access.durationMin + transitDurationMin + egress.durationMin,
    totalDistanceKm: round1(access.distanceKm + transitDistanceKm + egress.distanceKm),
  };
}

function matchesFilter(line: RawLine, options: PlanOptions): boolean {
  if (options.modes && !options.modes.includes(line.mode)) return false;
  if (options.networks && !options.networks.includes(line.network)) return false;
  if (options.lineIds && !options.lineIds.includes(line.id)) return false;
  return true;
}

/**
 * Best single-line public transport itinerary for a coordinate pair. The line,
 * stops, geometry, and timetable come from the GTFS snapshot; access and
 * egress are walking/feeder estimates to the nearest real stops.
 */
export function planTransit(from: LatLng, to: LatLng, options: PlanOptions): TransitPlan | null {
  let best: TransitPlan | null = null;

  for (const pattern of COMPILED_PATTERNS) {
    if (!matchesFilter(pattern.line, options)) continue;

    const boardIndex = nearestStopIndex(pattern.stops, from);
    if (boardIndex < 0) continue;
    if (haversineKm(from, pattern.stops[boardIndex]) > MAX_SINGLE_LINE_ACCESS_KM) continue;
    let alightIndex = nearestStopIndex(pattern.stops, to);
    if (alightIndex === boardIndex) alightIndex = nearestStopIndex(pattern.stops, to, boardIndex);
    if (alightIndex < 0 || alightIndex === boardIndex) continue;
    if (alightIndex < boardIndex) continue;
    if (haversineKm(to, pattern.stops[alightIndex]) > MAX_SINGLE_LINE_ACCESS_KM) continue;

    const plan = buildPlan(pattern, from, to, boardIndex, alightIndex, options.departure);
    if (
      !best ||
      plan.totalDurationMin < best.totalDurationMin ||
      (plan.totalDurationMin === best.totalDurationMin && plan.totalDistanceKm < best.totalDistanceKm)
    ) {
      best = plan;
    }
  }

  return best;
}

export interface PlanAlternativesOptions extends PlanOptions {
  /** Cap how many lines each operator/network contributes to the list. */
  maxPerNetwork?: number;
}

const ALTERNATIVE_ACCESS_KM = { rail: 4.5, bus: 3.5 } as const;
const DEFAULT_MAX_PER_NETWORK = 6;

/**
 * Alternative single-line itineraries covering every Jabodetabek operator in
 * the full fleet snapshot. One best plan is kept per line, sorted by total
 * travel time, with a small per-operator cap so the list stays readable.
 */
export function planTransitAlternatives(
  from: LatLng,
  to: LatLng,
  options: PlanAlternativesOptions,
): TransitPlan[] {
  const directKm = haversineKm(from, to);
  const bestByLine = new Map<string, TransitPlan>();

  for (const pattern of COMPILED_FLEET_PATTERNS) {
    if (!matchesFilter(pattern.line, options)) continue;
    const maxAccess = ALTERNATIVE_ACCESS_KM[pattern.line.mode === "bus" ? "bus" : "rail"];

    let boardIndex = -1;
    let boardKm = Number.POSITIVE_INFINITY;
    for (let index = 0; index < pattern.stops.length; index += 1) {
      const distance = haversineKm(from, pattern.stops[index]);
      if (distance < boardKm) {
        boardKm = distance;
        boardIndex = index;
      }
    }
    if (boardIndex < 0 || boardKm > maxAccess) continue;

    let alightIndex = -1;
    let alightKm = Number.POSITIVE_INFINITY;
    for (let index = boardIndex + 1; index < pattern.stops.length; index += 1) {
      const distance = haversineKm(pattern.stops[index], to);
      if (distance < alightKm) {
        alightKm = distance;
        alightIndex = index;
      }
    }
    if (alightIndex < 0 || alightKm > maxAccess) continue;

    let transitKm = 0;
    for (let index = boardIndex; index < alightIndex; index += 1) {
      transitKm += haversineKm(pattern.stops[index], pattern.stops[index + 1]);
    }
    if (transitKm > directKm * 3 + 8) continue;

    const plan = buildPlan(pattern, from, to, boardIndex, alightIndex, options.departure);
    const current = bestByLine.get(plan.lineId);
    if (
      !current ||
      plan.totalDurationMin < current.totalDurationMin ||
      (plan.totalDurationMin === current.totalDurationMin &&
        plan.totalDistanceKm < current.totalDistanceKm)
    ) {
      bestByLine.set(plan.lineId, plan);
    }
  }

  const ranked = [...bestByLine.values()].sort(
    (a, b) =>
      a.totalDurationMin - b.totalDurationMin ||
      a.totalDistanceKm - b.totalDistanceKm ||
      a.lineId.localeCompare(b.lineId),
  );
  const cap = options.maxPerNetwork ?? DEFAULT_MAX_PER_NETWORK;
  const counts = new Map<string, number>();
  const result: TransitPlan[] = [];
  for (const plan of ranked) {
    const used = counts.get(plan.network) ?? 0;
    if (used >= cap) continue;
    counts.set(plan.network, used + 1);
    result.push(plan);
  }
  return result;
}

export const TRANSIT_PLAN_SOURCES = [
  "Open-KRL GTFS (CC-BY-4.0)",
  "TransJakarta GTFS",
  "ModaHub/PetakPeta GTFS (tidak resmi)",
];
