import type { FeatureCollection, LineString } from "geojson";
import type { LatLng } from "@/types/commute";
import type { WazeJam, WazeTrafficResponse, WazeTrafficStatus } from "@/types/traffic";

/**
 * Soft, mobile-friendly public-transport monitor network for RADAR.
 *
 * Public-transport vehicle positions are estimated from real GTFS Schedule
 * timetables (KRL, MRT, LRT, TransJakarta, Transjabodetabek, JakLingko,
 * Royaltrans, Bus Integrasi) at the current Asia/Jakarta time. They are
 * schedule-based estimates, not live GPS feeds from operators. Road traffic
 * congestion is a separate heuristic estimate.
 */

export interface SoftLayerVisibility {
  traffic: boolean;
  bus: boolean;
  rail: boolean;
  vehicles: boolean;
}

export const DEFAULT_SOFT_LAYERS: SoftLayerVisibility = {
  traffic: true,
  bus: true,
  rail: true,
  vehicles: true,
};

export type SoftTransitMode = "krl" | "mrt" | "lrt" | "bus";
export type SoftVehicleKind = SoftTransitMode | "car" | "motorcycle";
export type SoftVehicleGroup = "rail" | "bus";
export type TrafficLevel = "low" | "medium" | "high";
export type VehicleDataSource = "schedule" | "live";

export const SCHEDULE_STATUS_LABEL = "Menurut jadwal";
export const SCHEDULE_SOURCE_LABEL = "Menurut jadwal · estimasi, bukan GPS resmi";
export const MAX_VEHICLES_PER_LINE = 2;

export interface TransitStation {
  name: string;
  lat: number;
  lng: number;
}

export interface SoftTransitLine {
  id: string;
  shortName: string;
  name: string;
  mode: SoftTransitMode;
  kind: SoftVehicleKind;
  group: "rail" | "bus";
  network: string;
  color: string;
  tint: string;
  ink: string;
  path: LatLng[];
  stations: TransitStation[];
}

export interface TrafficCorridor {
  id: string;
  name: string;
  road: string;
  path: LatLng[];
  /** Shifts the congestion score slightly so corridors do not all flip together. */
  bias: number;
}

export interface TrafficState {
  id: string;
  name: string;
  road: string;
  path: LatLng[];
  level: TrafficLevel;
  label: string;
  color: string;
  speedKmh: number;
}

export interface SoftVehicleSnapshot {
  id: string;
  lineId: string;
  patternId: string;
  shortName: string;
  lineName: string;
  network: string;
  mode: SoftVehicleKind;
  kind: SoftVehicleKind;
  group: SoftVehicleGroup;
  label: string;
  color: string;
  tint: string;
  ink: string;
  lat: number;
  lng: number;
  bearing: number;
  /** Trip progress from 0 to 1 along the vehicle's schedule. */
  progress: number;
  percent: number;
  direction: "outbound" | "inbound" | "loop";
  directionLabel: string;
  nextStop: string | null;
  etaMinutes: number | null;
  statusLabel: string;
  source: VehicleDataSource;
  sourceLabel: string;
  speedKmh: number;
  trafficLevel?: TrafficLevel;
}

/* -------------------------------------------------------------------------- */
/*  Palette                                                                   */
/* -------------------------------------------------------------------------- */

export const TRAFFIC_COLORS: Record<TrafficLevel, string> = {
  low: "#84CDB4",
  medium: "#F2BE55",
  high: "#EF7F63",
};

export const TRAFFIC_LABELS: Record<TrafficLevel, string> = {
  low: "Lancar",
  medium: "Padat",
  high: "Sangat padat",
};

export const TRAFFIC_SPEEDS: Record<TrafficLevel, number> = {
  low: 52,
  medium: 30,
  high: 15,
};

/* -------------------------------------------------------------------------- */
/*  Traffic corridors (estimated congestion, not sensor data)                 */
/* -------------------------------------------------------------------------- */

export const TRAFFIC_CORRIDORS: readonly TrafficCorridor[] = [
  {
    id: "road-sudirman-thamrin",
    name: "Sudirman–Thamrin",
    road: "Jl. Jend. Sudirman – Jl. M.H. Thamrin",
    path: [
      { lat: -6.225, lng: 106.802 },
      { lat: -6.217, lng: 106.808 },
      { lat: -6.206, lng: 106.817 },
      { lat: -6.197, lng: 106.823 },
      { lat: -6.187, lng: 106.824 },
      { lat: -6.176, lng: 106.827 },
      { lat: -6.166, lng: 106.82 },
    ],
    bias: 0.12,
  },
  {
    id: "road-gatot-subroto",
    name: "Gatot Subroto",
    road: "Jl. Gatot Subroto",
    path: [
      { lat: -6.219, lng: 106.813 },
      { lat: -6.229, lng: 106.823 },
      { lat: -6.238, lng: 106.838 },
      { lat: -6.244, lng: 106.855 },
      { lat: -6.246, lng: 106.868 },
    ],
    bias: 0.08,
  },
  {
    id: "road-jagorawi",
    name: "Tol Jagorawi",
    road: "Jl. Tol Jagorawi",
    path: [
      { lat: -6.246, lng: 106.868 },
      { lat: -6.285, lng: 106.865 },
      { lat: -6.335, lng: 106.875 },
      { lat: -6.392, lng: 106.888 },
      { lat: -6.462, lng: 106.885 },
      { lat: -6.545, lng: 106.86 },
    ],
    bias: 0.02,
  },
  {
    id: "road-cikampek",
    name: "Tol Jakarta–Cikampek",
    road: "Jl. Tol Jakarta–Cikampek",
    path: [
      { lat: -6.246, lng: 106.868 },
      { lat: -6.258, lng: 106.905 },
      { lat: -6.262, lng: 106.945 },
      { lat: -6.25, lng: 106.985 },
      { lat: -6.242, lng: 107.03 },
      { lat: -6.255, lng: 107.095 },
      { lat: -6.26, lng: 107.145 },
    ],
    bias: 0.14,
  },
  {
    id: "road-jakarta-tangerang",
    name: "Tol Jakarta–Tangerang",
    road: "Jl. Tol Jakarta–Tangerang",
    path: [
      { lat: -6.178, lng: 106.79 },
      { lat: -6.198, lng: 106.755 },
      { lat: -6.215, lng: 106.715 },
      { lat: -6.205, lng: 106.675 },
      { lat: -6.185, lng: 106.64 },
    ],
    bias: 0.06,
  },
  {
    id: "road-daan-mogot",
    name: "Daan Mogot",
    road: "Jl. Daan Mogot",
    path: [
      { lat: -6.168, lng: 106.79 },
      { lat: -6.172, lng: 106.765 },
      { lat: -6.174, lng: 106.74 },
      { lat: -6.173, lng: 106.71 },
      { lat: -6.168, lng: 106.685 },
      { lat: -6.176, lng: 106.645 },
    ],
    bias: -0.04,
  },
  {
    id: "road-raya-bogor",
    name: "Raya Bogor",
    road: "Jl. Raya Bogor (Jakarta–Cibubur)",
    path: [
      { lat: -6.308, lng: 106.88 },
      { lat: -6.325, lng: 106.873 },
      { lat: -6.355, lng: 106.885 },
      { lat: -6.383, lng: 106.902 },
      { lat: -6.405, lng: 106.923 },
    ],
    bias: 0.03,
  },
  {
    id: "road-margonda",
    name: "Margonda",
    road: "Jl. Margonda Raya, Depok",
    path: [
      { lat: -6.36, lng: 106.83 },
      { lat: -6.375, lng: 106.827 },
      { lat: -6.392, lng: 106.824 },
      { lat: -6.408, lng: 106.82 },
    ],
    bias: 0.02,
  },
];

/* -------------------------------------------------------------------------- */
/*  Jakarta clock + traffic estimate                                          */
/* -------------------------------------------------------------------------- */

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

interface JakartaClock {
  hour: number;
  minute: number;
  weekday: number;
}

function jakartaClock(nowMs: number): JakartaClock {
  const shifted = new Date(nowMs + 7 * 3600 * 1000);
  const utcDay = shifted.getUTCDay();
  return {
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    weekday: utcDay === 0 ? 7 : utcDay,
  };
}

function congestionScore(corridor: TrafficCorridor, clock: JakartaClock): number {
  const minutes = clock.hour * 60 + clock.minute;
  const weekday = clock.weekday <= 5;
  let base: number;
  if (weekday) {
    if (minutes >= 390 && minutes <= 540) base = 1;
    else if (minutes >= 990 && minutes <= 1170) base = 0.94;
    else if (minutes >= 540 && minutes < 990) base = 0.48;
    else if (minutes >= 1170 && minutes <= 1290) base = 0.56;
    else base = 0.14;
  } else if (minutes >= 660 && minutes <= 1080) {
    base = 0.52;
  } else if (minutes >= 1080 && minutes <= 1260) {
    base = 0.38;
  } else {
    base = 0.16;
  }
  const wobble = Math.sin((minutes + (hashString(corridor.id) % 37)) / 19) * 0.07;
  return Math.min(1, Math.max(0, base + corridor.bias + wobble));
}

export function trafficLevelAt(corridor: TrafficCorridor, nowMs: number): TrafficLevel {
  const score = congestionScore(corridor, jakartaClock(nowMs));
  if (score >= 0.72) return "high";
  if (score >= 0.42) return "medium";
  return "low";
}

export function getTrafficStates(nowMs: number): TrafficState[] {
  const clock = jakartaClock(nowMs);
  return TRAFFIC_CORRIDORS.map((corridor) => {
    const score = congestionScore(corridor, clock);
    const level: TrafficLevel = score >= 0.72 ? "high" : score >= 0.42 ? "medium" : "low";
    return {
      id: corridor.id,
      name: corridor.name,
      road: corridor.road,
      path: corridor.path,
      level,
      label: TRAFFIC_LABELS[level],
      color: TRAFFIC_COLORS[level],
      speedKmh: TRAFFIC_SPEEDS[level],
    };
  });
}

/* -------------------------------------------------------------------------- */
/*  Waze for Cities jam lines (partner feed, only when configured)            */
/* -------------------------------------------------------------------------- */

/** Waze jam level 1–5; level 0 is drawn with the level 1 colour. */
export const WAZE_JAM_COLORS = ["#F6C445", "#F59E2B", "#F26B3A", "#E0312D", "#A3151A"] as const;

export const WAZE_SOURCE_LABEL = "Kemacetan Waze · feed Waze for Cities";
export const WAZE_STALE_LABEL = "Kemacetan Waze · data terakhir, gagal memperbarui";
export const WAZE_CHECKING_LABEL = "Kemacetan Waze · memeriksa feed";
export const WAZE_NOT_ACTIVE_LABEL = "Kemacetan Waze belum aktif";
export const WAZE_ERROR_LABEL = "Kemacetan Waze gagal dimuat";
export const ESTIMATE_SOURCE_LABEL = "Estimasi kemacetan RADAR · bukan sensor";
/** TomTom relative0 flow palette, green (free flow) to red (closed/congested). */
export const TOMTOM_FLOW_COLORS = ["#2EAB30", "#F1BF40", "#F18237", "#E70704", "#C1272D"] as const;
export const TOMTOM_SOURCE_LABEL = "Arus lalu lintas live";

const WAZE_STATUSES: readonly WazeTrafficStatus[] = ["not-configured", "active", "error"];

export function wazeJamLevel(level: number): number {
  if (!Number.isFinite(level)) return 1;
  return Math.min(WAZE_JAM_COLORS.length, Math.max(1, Math.round(level)));
}

export function wazeJamColor(level: number): string {
  return WAZE_JAM_COLORS[wazeJamLevel(level) - 1];
}

export interface WazeJamProperties {
  id: string;
  color: string;
  level: number;
  street: string | null;
  city: string | null;
  delaySec: number | null;
  speedKmh: number | null;
}

export type WazeJamCollection = FeatureCollection<LineString, WazeJamProperties>;

function jamLine(line: unknown): [number, number][] {
  if (!Array.isArray(line)) return [];
  const points: [number, number][] = [];
  for (const point of line) {
    if (!Array.isArray(point) || point.length < 2) continue;
    const [lng, lat] = point;
    if (typeof lng !== "number" || typeof lat !== "number") continue;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    points.push([lng, lat]);
  }
  return points;
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

export function wazeJamCollection(jams: readonly WazeJam[]): WazeJamCollection {
  const features: WazeJamCollection["features"] = [];
  jams.forEach((jam, index) => {
    const coordinates = jamLine(jam?.line);
    if (coordinates.length < 2) return;
    const level = wazeJamLevel(typeof jam.level === "number" ? jam.level : Number.NaN);
    features.push({
      type: "Feature",
      properties: {
        id: textOrNull(jam.id) ?? `waze-jam-${index}`,
        color: WAZE_JAM_COLORS[level - 1],
        level,
        street: textOrNull(jam.street),
        city: textOrNull(jam.city),
        delaySec: finiteOrNull(jam.delaySec),
        speedKmh: finiteOrNull(jam.speedKmh),
      },
      geometry: { type: "LineString", coordinates },
    });
  });
  return { type: "FeatureCollection", features };
}

/**
 * Normalises the `/api/traffic/waze` payload. Returns null when the body does not
 * match the contract, and never keeps jam lines for a feed that is not active.
 */
export function parseWazeTrafficResponse(payload: unknown): WazeTrafficResponse | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const raw = payload as Partial<WazeTrafficResponse>;
  const declared = WAZE_STATUSES.includes(raw.status as WazeTrafficStatus)
    ? (raw.status as WazeTrafficStatus)
    : null;
  if (!declared) return null;

  const configured = raw.configured === true;
  const status: WazeTrafficStatus = declared === "active" && !configured ? "not-configured" : declared;
  const jams: WazeJam[] = [];
  if (status === "active" && Array.isArray(raw.jams)) {
    raw.jams.forEach((jam, index) => {
      if (!jam || typeof jam !== "object") return;
      const line = jamLine((jam as WazeJam).line);
      if (line.length < 2) return;
      jams.push({
        id: textOrNull((jam as WazeJam).id) ?? `waze-jam-${index}`,
        level: finiteOrNull((jam as WazeJam).level) ?? 0,
        street: textOrNull((jam as WazeJam).street),
        city: textOrNull((jam as WazeJam).city),
        delaySec: finiteOrNull((jam as WazeJam).delaySec),
        speedKmh: finiteOrNull((jam as WazeJam).speedKmh),
        line,
      });
    });
  }

  return {
    status,
    configured,
    fetchedAt: textOrNull(raw.fetchedAt),
    message: typeof raw.message === "string" ? raw.message : "",
    jams,
  };
}

export interface TrafficLegendRow {
  key: "tomtom" | "incident" | "estimate";
  label: string;
  colors: readonly string[];
  live: boolean;
}

export interface WazeLegendInput {
  response: WazeTrafficResponse | null;
  /** The last refresh failed; a previously fetched feed is kept but must not read as live. */
  failed: boolean;
  /** True when live TomTom flow tiles are drawn and the heuristic corridors are hidden. */
  tomtomActive?: boolean;
}

export function wazeLegendLabel({ response, failed }: WazeLegendInput): string {
  if (!response) return failed ? WAZE_ERROR_LABEL : WAZE_CHECKING_LABEL;
  if (response.status === "not-configured") return WAZE_NOT_ACTIVE_LABEL;
  if (response.status === "error") return WAZE_ERROR_LABEL;
  return failed ? WAZE_STALE_LABEL : WAZE_SOURCE_LABEL;
}

/** Rows for the live legend. Only feeds that are actually drawn get a row. */
export function trafficLegendRows({ tomtomActive = false }: { tomtomActive?: boolean }): TrafficLegendRow[] {
  const rows: TrafficLegendRow[] = [];
  if (tomtomActive) {
    rows.push({
      key: "tomtom",
      label: TOMTOM_SOURCE_LABEL,
      colors: TOMTOM_FLOW_COLORS,
      live: true,
    });
    rows.push({
      key: "incident",
      label: "Ruas macet terdampak",
      colors: ["#D92B1F", "#F26B3A", "#E0A21B"],
      live: true,
    });
  } else {
    rows.push({
      key: "estimate",
      label: ESTIMATE_SOURCE_LABEL,
      colors: [TRAFFIC_COLORS.low, TRAFFIC_COLORS.medium, TRAFFIC_COLORS.high],
      live: false,
    });
  }
  return rows;
}

/* -------------------------------------------------------------------------- */
/*  GTFS schedule snapshot                                                    */
/* -------------------------------------------------------------------------- */

type PointTuple = [number, number];
type StopTuple = [string, number, number, number];
type TripTuple = [number, number, number];
type FrequencyTuple = [number, number, number, number, number];

export interface RawSnapshotLine {
  id: string;
  shortName: string;
  name: string;
  mode: SoftTransitMode;
  network: string;
  color: string;
  tint: string;
  ink: string;
  path: PointTuple[];
  stations: [string, number, number][];
}

export interface RawSnapshotPattern {
  id: string;
  lineId: string;
  headsign: string;
  direction: "outbound" | "inbound" | "loop";
  loop: 0 | 1;
  path: PointTuple[];
  stops: StopTuple[];
  profile: number[];
  trips?: TripTuple[];
  freq?: FrequencyTuple[];
}

export interface RawScheduleSnapshot {
  version: number;
  generatedAt: string;
  note: string;
  sources: Array<{ id: string; name: string; url: string; license: string; note: string }>;
  lines: RawSnapshotLine[];
  patterns: RawSnapshotPattern[];
}

function toLatLng([lat, lng]: PointTuple): LatLng {
  return { lat, lng };
}

function toTransitLine(line: RawSnapshotLine): SoftTransitLine {
  return {
    id: line.id,
    shortName: line.shortName,
    name: line.name,
    mode: line.mode,
    kind: line.mode,
    group: line.mode === "bus" ? "bus" : "rail",
    network: line.network,
    color: line.color,
    tint: line.tint,
    ink: line.ink,
    path: line.path.map(toLatLng),
    stations: line.stations.map(([name, lat, lng]) => ({ name, lat, lng })),
  };
}

function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

interface PatternStop {
  name: string;
  frac: number;
}

interface PatternRuntime {
  raw: RawSnapshotPattern;
  line: SoftTransitLine;
  index: number;
  path: LatLng[];
  cumulativeKm: number[];
  totalKm: number;
  stops: PatternStop[];
  profile: number[];
  firstFrac: number;
  lastFrac: number;
  tripKm: number;
}

function cumulativeDistancesKm(path: LatLng[]): { cumulative: number[]; total: number } {
  const cumulative = [0];
  for (let i = 1; i < path.length; i += 1) {
    cumulative.push(cumulative[i - 1] + haversineKm(path[i - 1], path[i]));
  }
  return { cumulative, total: cumulative[cumulative.length - 1] ?? 0 };
}

function compilePattern(
  raw: RawSnapshotPattern,
  index: number,
  lineById: Map<string, SoftTransitLine>,
): PatternRuntime | null {
  const line = lineById.get(raw.lineId);
  if (!line || raw.stops.length < 2 || raw.path.length < 2) return null;
  const path = raw.path.map(toLatLng);
  const { cumulative, total } = cumulativeDistancesKm(path);
  const totalKm = Math.max(total, 0.0001);
  const stops = raw.stops.map(([name, , , frac]) => ({ name, frac }));
  const firstFrac = stops[0].frac;
  const lastFrac = stops[stops.length - 1].frac;
  const profile = raw.profile.length === stops.length ? raw.profile : stops.map((stop, stopIndex) => (stopIndex === 0 ? 0 : stopIndex / (stops.length - 1)));
  return {
    raw,
    line,
    index,
    path,
    cumulativeKm: cumulative,
    totalKm,
    stops,
    profile,
    firstFrac,
    lastFrac,
    tripKm: Math.max(0.0001, Math.abs(lastFrac - firstFrac) * totalKm),
  };
}

function compilePatterns(
  patterns: RawSnapshotPattern[],
  lineById: Map<string, SoftTransitLine>,
): PatternRuntime[] {
  return patterns
    .map((raw, index) => compilePattern(raw, index, lineById))
    .filter((pattern): pattern is PatternRuntime => pattern !== null);
}

function pointAlongPattern(
  pattern: PatternRuntime,
  fraction: number,
): { lat: number; lng: number; bearing: number } {
  const path = pattern.path;
  if (path.length === 0) return { lat: 0, lng: 0, bearing: 0 };
  if (path.length === 1) return { lat: path[0].lat, lng: path[0].lng, bearing: 0 };
  const target = Math.max(0, Math.min(1, fraction)) * pattern.totalKm;
  let low = 0;
  let high = pattern.cumulativeKm.length - 1;
  while (low < high - 1) {
    const mid = (low + high) >> 1;
    if (pattern.cumulativeKm[mid] <= target) low = mid;
    else high = mid;
  }
  const segmentStart = pattern.cumulativeKm[low];
  const segmentEnd = pattern.cumulativeKm[low + 1] ?? segmentStart;
  const ratio = segmentEnd > segmentStart ? (target - segmentStart) / (segmentEnd - segmentStart) : 0;
  const a = path[low];
  const b = path[low + 1] ?? path[low];
  const lat = a.lat + (b.lat - a.lat) * ratio;
  const lng = a.lng + (b.lng - a.lng) * ratio;
  const bearing =
    (Math.atan2(
      (b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180),
      b.lat - a.lat,
    ) *
      180) /
      Math.PI;
  return { lat, lng, bearing: (bearing + 360) % 360 };
}

interface VehicleCandidate {
  id: string;
  pattern: PatternRuntime;
  startSec: number;
  endSec: number;
  dayOffset: number;
}

function buildVehicleSnapshot(candidate: VehicleCandidate, daySeconds: number): SoftVehicleSnapshot {
  const { pattern, startSec, endSec, dayOffset } = candidate;
  const nowForTrip = daySeconds + (dayOffset < 0 ? 86400 : 0);
  const duration = Math.max(1, endSec - startSec);
  const progress = Math.max(0, Math.min(1, (nowForTrip - startSec) / duration));
  const { stops, profile, firstFrac, lastFrac, raw, line } = pattern;
  const lastIndex = stops.length - 1;
  const isLoop = Boolean(raw.loop);

  let pathFraction: number;
  let nextIndex = -1;
  if (progress <= 0) {
    pathFraction = firstFrac;
    nextIndex = stops.length > 1 ? 1 : -1;
  } else if (progress >= 1) {
    pathFraction = lastFrac;
  } else {
    let index = 0;
    while (index < lastIndex - 1 && profile[index + 1] <= progress) index += 1;
    const t0 = profile[index];
    const t1 = profile[index + 1] ?? 1;
    const local = t1 > t0 ? (progress - t0) / (t1 - t0) : 0;
    const f0 = stops[index].frac;
    const f1 = stops[index + 1]?.frac ?? f0;
    pathFraction = f0 + local * (f1 - f0);
    nextIndex = index + 1;
  }

  const position = pointAlongPattern(pattern, pathFraction);
  const firstStop = stops[0].name;
  const lastStop = stops[lastIndex].name;
  let directionLabel: string;
  if (isLoop) directionLabel = `Loop ${firstStop}`;
  else directionLabel = `${firstStop} → ${lastStop}`;

  let nextStop: string | null = null;
  let etaMinutes: number | null = null;
  if (progress < 1 && nextIndex >= 0 && nextIndex <= lastIndex) {
    nextStop = stops[nextIndex]?.name ?? null;
    if (nextStop) {
      const remainingFraction = Math.max(0, (profile[nextIndex] ?? 1) - progress);
      etaMinutes = remainingFraction > 0 ? Math.max(1, Math.round((remainingFraction * duration) / 60)) : 0;
    }
  }

  const speedKmh = Math.max(1, Math.round(pattern.tripKm / (duration / 3600)));

  return {
    id: candidate.id,
    lineId: line.id,
    patternId: raw.id,
    shortName: line.shortName,
    lineName: line.name,
    network: line.network,
    mode: line.mode,
    kind: line.kind,
    group: line.group,
    label: `${line.network} ${line.shortName} · ${directionLabel}`,
    color: line.color,
    tint: line.tint,
    ink: line.ink,
    lat: position.lat,
    lng: position.lng,
    bearing: position.bearing,
    progress,
    percent: Math.max(0, Math.min(100, Math.round(progress * 100))),
    direction: raw.direction,
    directionLabel,
    nextStop,
    etaMinutes,
    statusLabel: SCHEDULE_STATUS_LABEL,
    source: "schedule",
    sourceLabel: SCHEDULE_SOURCE_LABEL,
    speedKmh,
  };
}

function sampleEvenly<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  const sampled: T[] = [];
  const seen = new Set<number>();
  for (let index = 0; index < max; index += 1) {
    let pick = Math.floor(((index + 0.5) * items.length) / max);
    if (pick >= items.length) pick = items.length - 1;
    while (seen.has(pick) && pick > 0) pick -= 1;
    if (seen.has(pick)) continue;
    seen.add(pick);
    sampled.push(items[pick]);
  }
  return sampled;
}

interface HoursContext {
  bit: number;
  time: number;
  dayOffset: number;
}

function hoursContexts(nowMs: number): { contexts: HoursContext[]; daySeconds: number } {
  const shifted = new Date(nowMs + 7 * 3600 * 1000);
  const dayIndex = (shifted.getUTCDay() + 6) % 7;
  const daySeconds =
    shifted.getUTCHours() * 3600 +
    shifted.getUTCMinutes() * 60 +
    shifted.getUTCSeconds() +
    shifted.getUTCMilliseconds() / 1000;
  return {
    contexts: [
      { bit: 1 << dayIndex, time: daySeconds, dayOffset: 0 },
      { bit: 1 << ((dayIndex + 6) % 7), time: daySeconds + 86400, dayOffset: -1 },
    ],
    daySeconds,
  };
}

/** Collects every scheduled trip active right now, grouped by line. */
function collectCandidates(
  patterns: readonly PatternRuntime[],
  nowMs: number,
): { groups: Map<string, Map<string, VehicleCandidate>>; daySeconds: number } {
  const { contexts, daySeconds } = hoursContexts(nowMs);
  const groups = new Map<string, Map<string, VehicleCandidate>>();

  const addCandidate = (candidate: VehicleCandidate) => {
    const lineId = candidate.pattern.line.id;
    let lineMap = groups.get(lineId);
    if (!lineMap) {
      lineMap = new Map();
      groups.set(lineId, lineMap);
    }
    if (!lineMap.has(candidate.id)) lineMap.set(candidate.id, candidate);
  };

  for (const pattern of patterns) {
    const { raw } = pattern;
    for (const context of contexts) {
      if (raw.trips) {
        for (const [mask, startSec, endSec] of raw.trips) {
          if (!(mask & context.bit)) continue;
          if (context.time < startSec || context.time >= endSec) continue;
          addCandidate({
            id: `${pattern.line.id}:${raw.id}:${context.dayOffset}:${Math.round(startSec)}`,
            pattern,
            startSec,
            endSec,
            dayOffset: context.dayOffset,
          });
        }
      }
      if (raw.freq) {
        for (const [mask, ruleStart, ruleEnd, headwaySec, durationSec] of raw.freq) {
          if (!(mask & context.bit)) continue;
          if (headwaySec <= 0 || durationSec <= 0) continue;
          if (context.time < ruleStart) continue;
          const maxK = Math.floor((ruleEnd - ruleStart) / headwaySec);
          const kLow = Math.max(0, Math.ceil((context.time - durationSec - ruleStart) / headwaySec));
          const kHigh = Math.min(maxK, Math.floor((context.time - ruleStart) / headwaySec));
          for (let k = kLow; k <= kHigh; k += 1) {
            const departure = ruleStart + k * headwaySec;
            if (context.time < departure || context.time >= departure + durationSec) continue;
            addCandidate({
              id: `${pattern.line.id}:${raw.id}:${context.dayOffset}:${Math.round(departure)}`,
              pattern,
              startSec: departure,
              endSec: departure + durationSec,
              dayOffset: context.dayOffset,
            });
          }
        }
      }
    }
  }

  return { groups, daySeconds };
}

function orderedCandidates(lineMap: Map<string, VehicleCandidate>): VehicleCandidate[] {
  return [...lineMap.values()].sort(
    (a, b) =>
      a.pattern.index - b.pattern.index ||
      a.startSec - b.startSec ||
      a.dayOffset - b.dayOffset,
  );
}

/** Earliest scheduled departure for a line that has no active vehicle right now. */
function nextDepartureIso(
  patterns: readonly RawSnapshotPattern[],
  lineId: string,
  nowMs: number,
): string | null {
  const nowSec = Math.floor(nowMs / 1000) + 7 * 3600;
  const todayStart = Math.floor(nowSec / 86400) * 86400;
  let best: number | null = null;

  for (let offset = 0; offset <= 2; offset += 1) {
    const dayStart = todayStart + offset * 86400;
    const dayIndex = (new Date(dayStart * 1000).getUTCDay() + 6) % 7;
    const bit = 1 << dayIndex;
    for (const pattern of patterns) {
      if (pattern.lineId !== lineId) continue;
      for (const [mask, startSec] of pattern.trips ?? []) {
        if (!(mask & bit)) continue;
        const at = dayStart + startSec;
        if (at > nowSec && (best === null || at < best)) best = at;
      }
      for (const [mask, ruleStart, ruleEnd, headwaySec] of pattern.freq ?? []) {
        if (!(mask & bit) || headwaySec <= 0) continue;
        const from = Math.max(ruleStart, nowSec - dayStart + 1);
        const k = Math.max(0, Math.ceil((from - ruleStart) / headwaySec));
        const at = ruleStart + k * headwaySec;
        if (at > ruleEnd) continue;
        const absolute = dayStart + at;
        if (best === null || absolute < best) best = absolute;
      }
    }
  }

  return best === null ? null : new Date((best - 7 * 3600) * 1000).toISOString();
}

export interface VehiclePlanner {
  lines: readonly SoftTransitLine[];
  /** Active public-transport vehicles at the given instant, derived from GTFS trips/frequencies. */
  vehiclesAt: (nowMs: number) => SoftVehicleSnapshot[];
}

/**
 * Compiles a schedule snapshot once, then answers vehicle queries for any instant.
 * Used only on the server; the browser receives compact lines and vehicles from the API.
 */
export function createVehiclePlanner(
  snapshotLike: Pick<RawScheduleSnapshot, "lines" | "patterns">,
): VehiclePlanner {
  const lines = snapshotLike.lines.map(toTransitLine);
  const lineById = new Map(lines.map((line) => [line.id, line] as const));
  const patterns = compilePatterns(snapshotLike.patterns, lineById);

  return {
    lines,
    vehiclesAt(nowMs) {
      const { groups, daySeconds } = collectCandidates(patterns, nowMs);
      const snapshots: SoftVehicleSnapshot[] = [];
      for (const line of lines) {
        const lineMap = groups.get(line.id);
        if (!lineMap || lineMap.size === 0) continue;
        for (const candidate of sampleEvenly(
          orderedCandidates(lineMap),
          MAX_VEHICLES_PER_LINE,
        )) {
          snapshots.push(buildVehicleSnapshot(candidate, daySeconds));
        }
      }
      return snapshots;
    },
  };
}

export type SoftTransitLineMeta = Omit<SoftTransitLine, "path" | "stations">;

export interface FleetLineSummary extends SoftTransitLineMeta {
  stationCount: number;
}

/** Only the fields the Armada list renders, so the response stays small. */
export interface FleetVehicleSummary {
  id: string;
  label: string;
  kind: SoftVehicleKind;
  group: SoftVehicleGroup;
  color: string;
  tint: string;
  directionLabel: string;
  percent: number;
  nextStop: string | null;
  etaMinutes: number | null;
  speedKmh: number;
}

/** One line of the complete fleet, including how many vehicles run right now. */
export interface FleetLineState {
  line: FleetLineSummary;
  vehicleCount: number;
  /** A few representative vehicles; the list never renders thousands of rows. */
  vehicles: FleetVehicleSummary[];
  nextDepartureAt: string | null;
}

function toFleetLineSummary(line: SoftTransitLine): FleetLineSummary {
  return {
    id: line.id,
    shortName: line.shortName,
    name: line.name,
    mode: line.mode,
    kind: line.kind,
    group: line.group,
    network: line.network,
    color: line.color,
    tint: line.tint,
    ink: line.ink,
    stationCount: line.stations.length,
  };
}

function toFleetVehicleSummary(vehicle: SoftVehicleSnapshot): FleetVehicleSummary {
  return {
    id: vehicle.id,
    label: vehicle.label,
    kind: vehicle.kind,
    group: vehicle.group,
    color: vehicle.color,
    tint: vehicle.tint,
    directionLabel: vehicle.directionLabel,
    percent: vehicle.percent,
    nextStop: vehicle.nextStop,
    etaMinutes: vehicle.etaMinutes,
    speedKmh: vehicle.speedKmh,
  };
}

/**
 * Computes the complete scheduled fleet for every line in a snapshot. Used by the
 * Armada tab from the larger fleet snapshot loaded on demand. Line geometry is
 * omitted here and fetched only for the line the user selects.
 */
export function getFleetStates(
  snapshotLike: Pick<RawScheduleSnapshot, "lines" | "patterns">,
  nowMs: number,
  samplePerLine = 3,
): FleetLineState[] {
  const lines = snapshotLike.lines.map(toTransitLine);
  const lineById = new Map(lines.map((line) => [line.id, line] as const));
  const patterns = compilePatterns(snapshotLike.patterns, lineById);
  const { groups, daySeconds } = collectCandidates(patterns, nowMs);

  return lines.map((line) => {
    const lineMap = groups.get(line.id);
    const ordered = lineMap ? orderedCandidates(lineMap) : [];
    return {
      line: toFleetLineSummary(line),
      vehicleCount: ordered.length,
      vehicles: sampleEvenly(ordered, samplePerLine).map((candidate) =>
        toFleetVehicleSummary(buildVehicleSnapshot(candidate, daySeconds)),
      ),
      nextDepartureAt:
        ordered.length === 0
          ? nextDepartureIso(snapshotLike.patterns, line.id, nowMs)
          : null,
    };
  });
}

/** Full geometry and stops for one line, used when highlighting it on the map. */
export function getFleetLineDetail(
  snapshotLike: Pick<RawScheduleSnapshot, "lines">,
  lineId: string,
): SoftTransitLine | null {
  const raw = snapshotLike.lines.find((line) => line.id === lineId);
  return raw ? toTransitLine(raw) : null;
}

export function vehicleVisibleFor(
  vehicle: Pick<SoftVehicleSnapshot, "group">,
  layers: SoftLayerVisibility,
): boolean {
  if (!layers.vehicles) return false;
  return vehicle.group === "bus" ? layers.bus : layers.rail;
}

export function labelKind(kind: SoftVehicleKind): string {
  switch (kind) {
    case "krl":
      return "KRL";
    case "mrt":
      return "MRT";
    case "lrt":
      return "LRT";
    case "bus":
      return "Bus";
    case "motorcycle":
      return "Motor";
    case "car":
    default:
      return "Mobil";
  }
}

export function modeLabel(mode: SoftVehicleKind): string {
  switch (mode) {
    case "krl":
      return "KRL";
    case "mrt":
      return "MRT";
    case "lrt":
      return "LRT";
    case "bus":
      return "Bus";
    case "motorcycle":
      return "Motor";
    case "car":
    default:
      return "Mobil";
  }
}

export interface SoftmapNetworkMeta {
  generatedAt: string;
  note: string;
  sourceCount: number;
}

/** Compact schedule payload served to the map; patterns and trips stay on the server. */
export interface SoftmapNetworkPayload {
  at: string;
  lines: SoftTransitLine[];
  vehicles: SoftVehicleSnapshot[];
  meta: SoftmapNetworkMeta;
}
