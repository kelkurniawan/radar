import type {
  MonitorAutoAlert,
  MonitorFeedStatus,
  MonitorReportType,
  MonitorSeverity,
} from "@/types/monitor";

/**
 * TomTom Traffic live road feed (Incidents v5 + Raster Flow Tiles v4).
 *
 * Uses the official TomTom API with a server-only free-tier key (TOMTOM_API_KEY,
 * no credit card required). No keyless or scraped traffic endpoint is contacted.
 */
const TOMTOM_CACHE_TTL_MS = 120_000;
const TOMTOM_ERROR_TTL_MS = 30_000;
const TOMTOM_FETCH_TIMEOUT_MS = 8_000;
const TOMTOM_MAX_RESPONSE_CHARS = 2_000_000;
const TOMTOM_MAX_ALERTS = 150;

const TOMTOM_INCIDENT_URL = "https://api.tomtom.com/traffic/services/5/incidentDetails";
const TOMTOM_FLOW_TILE_BASE = "https://api.tomtom.com/traffic/map/4/tile/flow";

export const TOMTOM_FLOW_TILE_STYLE = "relative0";
export const TOMTOM_MIN_ZOOM = 0;
export const TOMTOM_MAX_ZOOM = 22;
export const TOMTOM_FLOW_TILE_SIZE = 256;

export interface TomtomBbox {
  readonly north: number;
  readonly south: number;
  readonly east: number;
  readonly west: number;
}

/** Generous Jabodetabek bounding box, identical to the monitor feed filter. */
export const TOMTOM_BBOX: TomtomBbox = { north: -5.9, south: -7.0, east: 107.55, west: 106.25 };

/**
 * Incident Details rejects bboxes over 10,000 km². The full Jabodetabek box is
 * roughly 17,600 km², so it is queried as two adjacent halves (~8,800 km² each).
 */
export const TOMTOM_INCIDENT_BBOXES: readonly TomtomBbox[] = [
  { west: TOMTOM_BBOX.west, south: TOMTOM_BBOX.south, east: 106.9, north: TOMTOM_BBOX.north },
  { west: 106.9, south: TOMTOM_BBOX.south, east: TOMTOM_BBOX.east, north: TOMTOM_BBOX.north },
];

const INCIDENT_FIELDS =
  "{incidents{type,geometry{type,coordinates},properties{id,iconCategory,magnitudeOfDelay,events{description,code,iconCategory},startTime,endTime,from,to,length,delay,roadNumbers,timeValidity,probabilityOfOccurrence,numberOfReports,lastReportTime}}}";

export type TomtomFetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface TomtomTrafficOptions {
  now?: Date;
  fetchImpl?: TomtomFetch;
}

export function getTomtomApiKey(): string | null {
  const key = process.env.TOMTOM_API_KEY?.trim();
  return key ? key : null;
}

export function tomtomIncidentUrl(apiKey: string, bbox: TomtomBbox): string {
  const params = new URLSearchParams({
    key: apiKey,
    bbox: `${bbox.west},${bbox.south},${bbox.east},${bbox.north}`,
    fields: INCIDENT_FIELDS,
    language: "id-ID",
    timeValidityFilter: "present",
  });
  return `${TOMTOM_INCIDENT_URL}?${params.toString()}`;
}

export function isValidTomtomTile(z: number, x: number, y: number): boolean {
  if (![z, x, y].every(Number.isInteger)) return false;
  if (z < TOMTOM_MIN_ZOOM || z > TOMTOM_MAX_ZOOM) return false;
  const limit = 2 ** z;
  return x >= 0 && x < limit && y >= 0 && y < limit;
}

export function tomtomFlowTileUrl(z: number, x: number, y: number, apiKey: string): string {
  return `${TOMTOM_FLOW_TILE_BASE}/${TOMTOM_FLOW_TILE_STYLE}/${z}/${x}/${y}.png?key=${encodeURIComponent(apiKey)}&tileSize=${TOMTOM_FLOW_TILE_SIZE}`;
}

/* -------------------------------------------------------------------------- */
/*  Parsing                                                                   */
/* -------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function numberValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function inBbox(lat: number, lng: number): boolean {
  return (
    lat >= TOMTOM_BBOX.south &&
    lat <= TOMTOM_BBOX.north &&
    lng >= TOMTOM_BBOX.west &&
    lng <= TOMTOM_BBOX.east
  );
}

/** Returns [lng, lat] for a Point or the middle vertex of a LineString/MultiLineString. */
function extractMidpoint(coordinates: unknown): [number, number] | null {
  if (!Array.isArray(coordinates) || coordinates.length === 0) return null;
  if (typeof coordinates[0] === "number" && typeof coordinates[1] === "number") {
    const lng = coordinates[0];
    const lat = coordinates[1];
    return Number.isFinite(lat) && Number.isFinite(lng) ? [lng, lat] : null;
  }
  if (Array.isArray(coordinates[0])) {
    const middle = coordinates[Math.floor(coordinates.length / 2)];
    return extractMidpoint(middle);
  }
  return null;
}

const ICON_CATEGORY_TYPES: Record<number, MonitorReportType> = {
  1: "kecelakaan",
  6: "macet",
  7: "penutupan",
  8: "penutupan",
  9: "penutupan",
  11: "banjir",
};

function typeForIconCategory(category: number | null): MonitorReportType {
  if (category === null) return "lainnya";
  return ICON_CATEGORY_TYPES[category] ?? "lainnya";
}

/** TomTom magnitudeOfDelay: 0 unknown, 1 minor, 2 moderate, 3 major, 4 undefined (closures). */
function severityForMagnitude(magnitude: number | null): MonitorSeverity {
  if (magnitude === 3 || magnitude === 4) return "high";
  if (magnitude === 1) return "low";
  return "medium";
}

const TYPE_DESCRIPTION_LABEL: Record<MonitorReportType, string> = {
  macet: "kemacetan",
  banjir: "banjir",
  kecelakaan: "kecelakaan",
  penutupan: "penutupan atau pekerjaan jalan",
  "gangguan-transit": "gangguan transit",
  lainnya: "gangguan lalu lintas",
};

function firstIso(values: unknown[], fallback: Date): string {
  for (const value of values) {
    if (typeof value !== "string" || value.trim().length === 0) continue;
    const millis = Date.parse(value);
    if (Number.isFinite(millis)) return new Date(millis).toISOString();
  }
  return fallback.toISOString();
}

/** Splits "Padalarang [122]" into a readable name plus the route code. */
function splitRoadCode(raw: string): { name: string; code: string } {
  const value = raw.trim();
  const match = /^(.*?)\s*[[(]\s*([A-Za-z0-9][A-Za-z0-9.\-/ ]{0,11})\s*[\])]\s*$/.exec(value);
  if (!match) return { name: value, code: "" };
  const name = match[1].trim();
  return name ? { name, code: match[2].trim() } : { name: value, code: "" };
}

function roadCodeList(properties: Record<string, unknown>): string {
  const raw = Array.isArray(properties.roadNumbers)
    ? properties.roadNumbers.map((road) => stringValue(road))
    : [];
  const codes = [
    ...raw.map((road) => splitRoadCode(road).code || splitRoadCode(road).name),
    splitRoadCode(stringValue(properties.from)).code,
    splitRoadCode(stringValue(properties.to)).code,
  ]
    .map((code) => code.trim())
    .filter((code) => code.length > 0);
  return [...new Set(codes)].slice(0, 3).join(", ").slice(0, 60);
}

function eventDetailLabel(properties: Record<string, unknown>): string {
  const events = Array.isArray(properties.events) ? properties.events : [];
  for (const event of events) {
    if (!isRecord(event)) continue;
    const description = stringValue(event.description);
    if (description) return description.slice(0, 120);
  }
  return "";
}

/** Longest usable line from a TomTom LineString/MultiLineString geometry. */
function incidentPath(geometry: Record<string, unknown>): Array<[number, number]> {
  const type = stringValue(geometry.type);
  const raw =
    type === "LineString"
      ? [geometry.coordinates]
      : type === "MultiLineString" && Array.isArray(geometry.coordinates)
        ? geometry.coordinates
        : [];
  let best: Array<[number, number]> = [];
  for (const candidate of raw) {
    if (!Array.isArray(candidate)) continue;
    const line: Array<[number, number]> = [];
    for (const point of candidate) {
      if (!Array.isArray(point) || point.length < 2) continue;
      const lng = numberValue(point[0]);
      const lat = numberValue(point[1]);
      if (lng === null || lat === null) continue;
      line.push([lng, lat]);
      if (line.length >= 240) break;
    }
    if (line.length > best.length) best = line;
  }
  return best.length >= 2 ? best : [];
}

function streetLabel(properties: Record<string, unknown>): string {
  const from = splitRoadCode(stringValue(properties.from)).name;
  const to = splitRoadCode(stringValue(properties.to)).name;
  const roads = roadCodeList(properties);
  let label = from || to ? (from && to && from !== to ? `${from} → ${to}` : from || to) : roads;
  if (label.length === 0) label = "Jalan di Jabodetabek";
  return label.slice(0, 140);
}

/**
 * Parses a TomTom Incident Details v5 response into monitor alerts.
 * Throws when the payload is not shaped like an incident response so the caller
 * can surface an honest error status.
 */
export function parseTomtomIncidents(payload: unknown, now: Date = new Date()): MonitorAutoAlert[] {
  if (!isRecord(payload)) throw new Error("TomTom payload is not an object.");
  if (!Array.isArray(payload.incidents)) throw new Error("TomTom payload has no incidents array.");

  const byId = new Map<string, MonitorAutoAlert>();

  payload.incidents.forEach((feature, index) => {
    if (!isRecord(feature)) return;
    const geometry = isRecord(feature.geometry) ? feature.geometry : null;
    if (!geometry) return;
    const geometryType = stringValue(geometry.type);
    if (geometryType !== "Point" && geometryType !== "LineString" && geometryType !== "MultiLineString") {
      return;
    }
    const point = extractMidpoint(geometry.coordinates);
    if (!point) return;
    const [lng, lat] = point;
    if (!inBbox(lat, lng)) return;

    const properties = isRecord(feature.properties) ? feature.properties : {};
    const iconCategory = numberValue(properties.iconCategory);
    const type = typeForIconCategory(iconCategory);
    const magnitude = numberValue(properties.magnitudeOfDelay);
    const street = streetLabel(properties);
    const rawId = stringValue(properties.id) || `index-${index}`;
    const id = `tomtom-${rawId.slice(0, 80)}`;
    if (byId.has(id)) return;

    const delaySec = numberValue(properties.delay);
    const delayMinutes = delaySec !== null && delaySec >= 60 ? Math.round(delaySec / 60) : null;
    const delayNote =
      type === "macet" && delayMinutes !== null
        ? ` Estimasi tundaan ${delayMinutes} menit.`
        : "";
    const lengthMeters = numberValue(properties.length);
    const lengthKm =
      lengthMeters !== null && lengthMeters > 0 ? Math.round(lengthMeters / 100) / 10 : null;
    const fromRoad = splitRoadCode(stringValue(properties.from)).name;
    const toRoad = splitRoadCode(stringValue(properties.to)).name;
    const roadNumbers = roadCodeList(properties);
    const eventDetail = eventDetailLabel(properties);
    const path = incidentPath(geometry);

    byId.set(id, {
      id,
      source: "tomtom",
      type,
      severity: severityForMagnitude(magnitude),
      lat,
      lng,
      city: "",
      street,
      description: `Data lalu lintas mencatat ${TYPE_DESCRIPTION_LABEL[type]}: ${street}.${delayNote}`,
      sourceLabel: "TomTom Traffic",
      occurredAt: firstIso([properties.lastReportTime, properties.startTime], now),
      ...(fromRoad ? { roadFrom: fromRoad } : {}),
      ...(toRoad ? { roadTo: toRoad } : {}),
      ...(roadNumbers ? { roadNumbers } : {}),
      ...(eventDetail ? { eventDetail } : {}),
      ...(delayMinutes !== null ? { delayMinutes } : {}),
      ...(lengthKm !== null ? { lengthKm } : {}),
      ...(path.length > 0 ? { path } : {}),
    });
  });

  return [...byId.values()]
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id))
    .slice(0, TOMTOM_MAX_ALERTS);
}

/* -------------------------------------------------------------------------- */
/*  Fetching + caching                                                        */
/* -------------------------------------------------------------------------- */

interface TomtomCacheEntry {
  fetchedAtMs: number;
  ok: boolean;
  alerts: MonitorAutoAlert[];
  lastFetchedAt: string | null;
  message: string;
}

const globalTraffic = globalThis as typeof globalThis & {
  __radarTomtomTrafficCache?: TomtomCacheEntry;
};

export function resetTomtomTrafficCacheForTests(): void {
  globalTraffic.__radarTomtomTrafficCache = undefined;
}

function notConfigured(): MonitorFeedStatus {
  return {
    status: "not-configured",
    configured: false,
    lastFetchedAt: null,
    count: 0,
    message:
      "Feed lalu lintas TomTom belum dikonfigurasi. Set TOMTOM_API_KEY (paket gratis tanpa kartu kredit) untuk insiden dan arus lalu lintas langsung.",
  };
}

function statusFromEntry(entry: TomtomCacheEntry): MonitorFeedStatus {
  return {
    status: entry.ok ? "active" : "error",
    configured: true,
    lastFetchedAt: entry.lastFetchedAt,
    count: entry.alerts.length,
    message: entry.message,
  };
}

export interface TomtomTrafficResult {
  alerts: MonitorAutoAlert[];
  status: MonitorFeedStatus;
}

/** Fetches and caches TomTom incident alerts. Never throws; errors surface in status. */
export async function getTomtomTraffic(options: TomtomTrafficOptions = {}): Promise<TomtomTrafficResult> {
  const now = options.now ?? new Date();
  const apiKey = getTomtomApiKey();
  if (!apiKey) return { alerts: [], status: notConfigured() };

  const nowMs = now.getTime();
  const cached = globalTraffic.__radarTomtomTrafficCache;
  if (cached && nowMs >= cached.fetchedAtMs) {
    const ttl = cached.ok ? TOMTOM_CACHE_TTL_MS : TOMTOM_ERROR_TTL_MS;
    if (nowMs - cached.fetchedAtMs < ttl) {
      return { alerts: cached.alerts, status: statusFromEntry(cached) };
    }
  }

  const fetchImpl = options.fetchImpl ?? ((input: string, init?: RequestInit) => fetch(input, init));

  try {
    const signal = AbortSignal.timeout(TOMTOM_FETCH_TIMEOUT_MS);
    const incidentBatches = await Promise.all(
      TOMTOM_INCIDENT_BBOXES.map(async (bbox) => {
        const response = await fetchImpl(tomtomIncidentUrl(apiKey, bbox), {
          headers: { Accept: "application/json" },
          signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const text = await response.text();
        if (text.length > TOMTOM_MAX_RESPONSE_CHARS) throw new Error("Feed response too large.");
        const parsed: unknown = JSON.parse(text);
        if (!isRecord(parsed) || !Array.isArray(parsed.incidents)) {
          throw new Error("TomTom payload has no incidents array.");
        }
        return parsed.incidents;
      }),
    );
    const alerts = parseTomtomIncidents({ incidents: incidentBatches.flat() }, now);
    const entry: TomtomCacheEntry = {
      fetchedAtMs: nowMs,
      ok: true,
      alerts,
      lastFetchedAt: now.toISOString(),
      message: `Feed TomTom aktif — ${alerts.length} insiden jalan di Jabodetabek.`,
    };
    globalTraffic.__radarTomtomTrafficCache = entry;
    return { alerts, status: statusFromEntry(entry) };
  } catch {
    const previousAlerts = cached?.alerts ?? [];
    const lastFetchedAt = cached?.lastFetchedAt ?? null;
    const stale = previousAlerts.length > 0 || lastFetchedAt !== null;
    const entry: TomtomCacheEntry = {
      fetchedAtMs: nowMs,
      ok: false,
      alerts: previousAlerts,
      lastFetchedAt,
      message: stale
        ? "Gagal memperbarui feed TomTom; menampilkan data terakhir yang tersedia."
        : "Feed TomTom gagal dimuat. Periksa TOMTOM_API_KEY lalu coba lagi nanti.",
    };
    globalTraffic.__radarTomtomTrafficCache = entry;
    return { alerts: previousAlerts, status: statusFromEntry(entry) };
  }
}
