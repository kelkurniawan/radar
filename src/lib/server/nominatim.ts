import { INDONESIA_BOUNDS, type NominatimAddressFields } from "@/lib/address/indonesian";

/**
 * Fallback live place source: the public Nominatim geocoder (keyless, fair-use).
 * Its usage policy allows at most one request per second and requires an
 * identifying User-Agent, so outbound calls are serialized in-process, cached,
 * time-boxed, and never allowed to throw. Queries are country-locked to
 * Indonesia and soft-biased toward the archipelago, with Jabodetabek kept
 * prominent through the shared parse/merge ranking.
 */

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const USER_AGENT = "RADAR/1.0 (open-source commuter demo; local use)";
const MIN_INTERVAL_MS = 1100;
const REQUEST_TIMEOUT_MS = 5000;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX = 400;

export interface NominatimResult {
  lat: number;
  lng: number;
  osmType: string;
  osmId: number | string;
  name: string;
  displayName: string;
  /** OSM key, e.g. "highway" or "shop". */
  category: string;
  /** OSM value, e.g. "residential" or "mall". */
  type: string;
  address: NominatimAddressFields;
  /** Other OSM names for the same object, which is how a street can answer to a typed name. */
  altNames: string[];
}

export interface NominatimSearch {
  results: NominatimResult[];
  /** True when Nominatim could not be reached. */
  degraded: boolean;
}

interface NominatimPayloadItem {
  lat?: string;
  lon?: string;
  osm_type?: string;
  osm_id?: number | string;
  name?: string;
  display_name?: string;
  category?: string;
  type?: string;
  address?: NominatimAddressFields;
  namedetails?: Record<string, string>;
}

interface CacheEntry {
  at: number;
  results: NominatimResult[];
}

interface ThrottledState {
  cache: Map<string, CacheEntry>;
  queue: Promise<void>;
  lastRequestAt: number;
}

const globalState = globalThis as typeof globalThis & {
  __radarNominatim?: ThrottledState;
};

function state(): ThrottledState {
  if (!globalState.__radarNominatim) {
    globalState.__radarNominatim = {
      cache: new Map(),
      queue: Promise.resolve(),
      lastRequestAt: 0,
    };
  }
  return globalState.__radarNominatim;
}

/** Runs one request at a time, never closer than the policy interval to the previous one. */
function throttle<T>(task: () => Promise<T>): Promise<T> {
  const store = state();
  const run = store.queue.then(async () => {
    const wait = store.lastRequestAt + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    store.lastRequestAt = Date.now();
    return task();
  });
  store.queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** OSM stores several names in one semicolon-separated tag. */
function altNamesOf(details: Record<string, string> | undefined): string[] {
  if (!details) return [];
  return ["alt_name", "old_name", "loc_name"]
    .flatMap((key) => (details[key] ?? "").split(";"))
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
}

function toResult(item: NominatimPayloadItem): NominatimResult | null {
  const lat = Number(item.lat);
  const lng = Number(item.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const address = item.address ?? {};
  const road = address.road?.trim();
  const houseNumber = address.house_number?.trim();
  const name =
    (item.name ?? "").trim() ||
    (road ? (houseNumber ? `${road} No. ${houseNumber}` : road) : "") ||
    (item.display_name ?? "").split(",")[0].trim();
  if (!name) return null;

  return {
    lat,
    lng,
    osmType: item.osm_type ?? "node",
    osmId: item.osm_id ?? `${lat.toFixed(5)},${lng.toFixed(5)}`,
    name,
    displayName: item.display_name ?? "",
    category: item.category ?? "",
    type: item.type ?? "",
    address,
    altNames: altNamesOf(item.namedetails).filter((altName) => altName !== name),
  };
}

export async function searchNominatim(
  query: string,
  limit: number,
  fetchImpl: typeof fetch = fetch,
): Promise<NominatimSearch> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return { results: [], degraded: false };

  const store = state();
  const key = `${trimmed.toLowerCase()}|${limit}`;
  const cached = store.cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return { results: cached.results, degraded: false };
  }

  const url = new URL(NOMINATIM_URL);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("namedetails", "1");
  url.searchParams.set("countrycodes", "id");
  url.searchParams.set("limit", String(Math.min(15, Math.max(3, limit * 2))));
  url.searchParams.set("q", trimmed);
  url.searchParams.set(
    "viewbox",
    [
      INDONESIA_BOUNDS.minLng,
      INDONESIA_BOUNDS.maxLat,
      INDONESIA_BOUNDS.maxLng,
      INDONESIA_BOUNDS.minLat,
    ].join(","),
  );
  url.searchParams.set("bounded", "0");

  try {
    const response = await throttle(() =>
      fetchImpl(url, {
        headers: {
          "User-Agent": USER_AGENT,
          "Accept-Language": "id",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        cache: "no-store",
      }),
    );
    if (!response.ok) return { results: [], degraded: true };

    const payload: unknown = await response.json();
    const items = Array.isArray(payload) ? (payload as NominatimPayloadItem[]) : [];
    const results = items
      .map(toResult)
      .filter((result): result is NominatimResult => result !== null);

    if (store.cache.size >= CACHE_MAX) {
      const oldest = store.cache.keys().next();
      if (!oldest.done) store.cache.delete(oldest.value);
    }
    store.cache.set(key, { at: Date.now(), results });
    return { results, degraded: false };
  } catch {
    return { results: [], degraded: true };
  }
}
