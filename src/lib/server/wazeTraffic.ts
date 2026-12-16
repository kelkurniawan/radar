import type { WazeJam, WazeTrafficResponse } from "@/types/traffic";

/**
 * Waze for Cities jam lines for our own map.
 *
 * Only the official partner feed configured through WAZE_FEED_URL is read; no
 * keyless or reverse-engineered Waze endpoint is ever contacted. Values below
 * mirror src/lib/server/monitor.ts, which keeps its own private copies.
 */
const WAZE_CACHE_TTL_MS = 120_000;
const WAZE_ERROR_TTL_MS = 30_000;
const WAZE_FETCH_TIMEOUT_MS = 8_000;
const WAZE_MAX_RESPONSE_CHARS = 2_000_000;
const MAX_JAMS = 150;
const MAX_POINTS_PER_LINE = 200;

/** Generous Jabodetabek bounding box, identical to the monitor feed filter. */
const JABODETABEK_BBOX = { north: -5.9, south: -7.0, east: 107.55, west: 106.25 } as const;

export type WazeFetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface WazeTrafficOptions {
  now?: Date;
  fetchImpl?: WazeFetch;
}

interface CacheEntry {
  fetchedAtMs: number;
  ok: boolean;
  jams: WazeJam[];
  lastFetchedAt: string | null;
  message: string;
}

const globalTraffic = globalThis as typeof globalThis & {
  __rutekitaWazeTrafficCache?: Map<string, CacheEntry>;
};

function cache(): Map<string, CacheEntry> {
  if (!globalTraffic.__rutekitaWazeTrafficCache) {
    globalTraffic.__rutekitaWazeTrafficCache = new Map();
  }
  return globalTraffic.__rutekitaWazeTrafficCache;
}

export function resetWazeTrafficCacheForTests(): void {
  globalTraffic.__rutekitaWazeTrafficCache = new Map();
}

/* -------------------------------------------------------------------------- */
/*  Parsing                                                                   */
/* -------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stringProp(properties: Record<string, unknown>, key: string): string {
  const value = properties[key];
  return typeof value === "string" ? value.trim() : "";
}

function numberProp(properties: Record<string, unknown>, key: string): number | null {
  const value = properties[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function textOrNull(properties: Record<string, unknown>, key: string): string | null {
  const value = stringProp(properties, key);
  return value.length > 0 ? value : null;
}

function inJabodetabek(lat: number, lng: number): boolean {
  return (
    lat >= JABODETABEK_BBOX.south &&
    lat <= JABODETABEK_BBOX.north &&
    lng >= JABODETABEK_BBOX.west &&
    lng <= JABODETABEK_BBOX.east
  );
}

/** Accepts `{x, y}` records (raw Waze) and `[lng, lat]` pairs (GeoJSON). */
function pointPair(value: unknown): [number, number] | null {
  if (Array.isArray(value) && typeof value[0] === "number" && typeof value[1] === "number") {
    const lng = value[0];
    const lat = value[1];
    return Number.isFinite(lat) && Number.isFinite(lng) ? [lng, lat] : null;
  }
  if (isRecord(value)) {
    const lng = numberProp(value, "x") ?? numberProp(value, "lng") ?? numberProp(value, "lon");
    const lat = numberProp(value, "y") ?? numberProp(value, "lat");
    if (lng === null || lat === null) return null;
    return [lng, lat];
  }
  return null;
}

/** Longest polyline in a LineString / MultiLineString / raw `line` array. */
function lineFrom(value: unknown): [number, number][] {
  if (!Array.isArray(value)) return [];
  const parts: [number, number][][] = [];
  let flat: [number, number][] = [];
  for (const item of value) {
    const pair = pointPair(item);
    if (pair) {
      flat.push(pair);
      continue;
    }
    const nested = lineFrom(item);
    if (nested.length > 0) parts.push(nested);
  }
  if (flat.length > 0) parts.push(flat);
  return parts.reduce<[number, number][]>((best, part) => (part.length > best.length ? part : best), []);
}

function normalizeLevel(value: number | null): number {
  if (value === null || !Number.isFinite(value)) return 1;
  const rounded = Math.round(value);
  if (rounded <= 1) return 1;
  return Math.min(5, rounded);
}

function decimate(line: [number, number][], maxPoints: number): [number, number][] {
  if (line.length <= maxPoints) return line;
  const step = (line.length - 1) / (maxPoints - 1);
  const result: [number, number][] = [];
  for (let index = 0; index < maxPoints; index += 1) {
    result.push(line[Math.round(index * step)]);
  }
  return result;
}

interface RawJam {
  properties: Record<string, unknown>;
  line: unknown;
}

function readJamSection(payload: unknown): RawJam[] {
  if (!isRecord(payload)) throw new Error("Payload feed Waze bukan objek.");
  const section = payload.jams;
  if (section === undefined || section === null) {
    throw new Error("Feed Waze tidak memiliki bagian jams.");
  }

  if (Array.isArray(section)) {
    return section.filter(isRecord).map((jam) => ({ properties: jam, line: jam.line }));
  }

  if (isRecord(section) && Array.isArray(section.features)) {
    const jams: RawJam[] = [];
    for (const feature of section.features) {
      if (!isRecord(feature) || !isRecord(feature.geometry)) continue;
      const geometry = feature.geometry;
      if (geometry.type !== "LineString" && geometry.type !== "MultiLineString") continue;
      jams.push({
        properties: isRecord(feature.properties) ? feature.properties : {},
        line: geometry.coordinates,
      });
    }
    return jams;
  }

  throw new Error("Bagian jams pada feed Waze tidak dikenali.");
}

/**
 * Parses either a raw Waze feed (`jams: [{ uuid, level, line: [{ x, y }] }]`) or
 * a GeoJSON feed (`jams: { type: "FeatureCollection", features: [...] }`).
 * Throws when the payload is not shaped like a Waze feed.
 */
export function parseWazeJams(payload: unknown): WazeJam[] {
  const raw = readJamSection(payload);
  const jams: WazeJam[] = [];
  const seen = new Set<string>();

  raw.forEach((entry, index) => {
    const line = lineFrom(entry.line);
    if (line.length < 2) return;
    if (!line.some(([lng, lat]) => inJabodetabek(lat, lng))) return;

    const rawId = stringProp(entry.properties, "uuid") || stringProp(entry.properties, "id") || `index-${index}`;
    const id = `waze-jam-${rawId.slice(0, 80)}`;
    if (seen.has(id)) return;
    seen.add(id);

    jams.push({
      id,
      level: normalizeLevel(numberProp(entry.properties, "level")),
      street: textOrNull(entry.properties, "street"),
      city: textOrNull(entry.properties, "city"),
      delaySec: numberProp(entry.properties, "delay"),
      speedKmh: numberProp(entry.properties, "speed"),
      line: decimate(line, MAX_POINTS_PER_LINE),
    });
  });

  // Keep the worst jams when the feed is huge, then order ascending so the
  // worst level is drawn last (on top) by the map.
  return jams
    .slice()
    .sort((a, b) => b.level - a.level)
    .slice(0, MAX_JAMS)
    .sort((a, b) => a.level - b.level || a.id.localeCompare(b.id));
}

/* -------------------------------------------------------------------------- */
/*  Fetching + caching                                                        */
/* -------------------------------------------------------------------------- */

function notConfigured(): WazeTrafficResponse {
  return {
    status: "not-configured",
    configured: false,
    fetchedAt: null,
    message: "Feed Waze for Cities belum dikonfigurasi. Set WAZE_FEED_URL untuk menampilkan kemacetan Waze di peta.",
    jams: [],
  };
}

function toResponse(entry: CacheEntry): WazeTrafficResponse {
  return {
    status: entry.ok ? "active" : "error",
    configured: true,
    fetchedAt: entry.lastFetchedAt,
    message: entry.message,
    jams: entry.jams,
  };
}

/** Reads the configured partner feed. Never throws; failures surface as status "error". */
export async function getWazeTraffic(options: WazeTrafficOptions = {}): Promise<WazeTrafficResponse> {
  const now = options.now ?? new Date();
  const url = process.env.WAZE_FEED_URL?.trim();
  if (!url) return notConfigured();

  const token = process.env.WAZE_FEED_TOKEN?.trim();
  const key = `${url}|${token ? "auth" : "anon"}`;
  const store = cache();
  const nowMs = now.getTime();
  const cached = store.get(key);

  if (cached && nowMs >= cached.fetchedAtMs) {
    const ttl = cached.ok ? WAZE_CACHE_TTL_MS : WAZE_ERROR_TTL_MS;
    if (nowMs - cached.fetchedAtMs < ttl) return toResponse(cached);
  }

  const fetchImpl = options.fetchImpl ?? ((input: string, init?: RequestInit) => fetch(input, init));

  try {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetchImpl(url, {
      headers,
      signal: AbortSignal.timeout(WAZE_FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    if (text.length > WAZE_MAX_RESPONSE_CHARS) throw new Error("Feed response too large.");
    const jams = parseWazeJams(JSON.parse(text));
    const entry: CacheEntry = {
      fetchedAtMs: nowMs,
      ok: true,
      jams,
      lastFetchedAt: now.toISOString(),
      message: `Feed Waze for Cities aktif — ${jams.length} ruas kemacetan di Jabodetabek.`,
    };
    store.set(key, entry);
    return toResponse(entry);
  } catch {
    const previous = cached?.jams ?? [];
    const lastFetchedAt = cached?.lastFetchedAt ?? null;
    const stale = previous.length > 0 || lastFetchedAt !== null;
    const entry: CacheEntry = {
      fetchedAtMs: nowMs,
      ok: false,
      jams: previous,
      lastFetchedAt,
      message: stale
        ? "Gagal memperbarui feed Waze; menampilkan data terakhir yang tersedia."
        : "Feed Waze for Cities gagal dimuat. Periksa WAZE_FEED_URL/token lalu coba lagi nanti.",
    };
    store.set(key, entry);
    return toResponse(entry);
  }
}
