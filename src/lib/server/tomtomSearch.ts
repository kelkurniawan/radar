import { getTomtomApiKey } from "@/lib/server/tomtomTraffic";
import type { IndonesianAddress, LocationCategory } from "@/types/commute";
import { addressFromTomtom } from "@/lib/address/indonesian";

/**
 * TomTom Search API (v2) geocoder. Uses the server-only TOMTOM_API_KEY and is
 * country-locked to Indonesia with a soft Jabodetabek position bias. When the
 * key is missing, rate-limited, or not entitled to the Search API, callers fall
 * back to the keyless OpenStreetMap geocoders.
 */

const TOMTOM_SEARCH_URL = "https://api.tomtom.com/search/2/search/";
const REQUEST_TIMEOUT_MS = 3500;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const DISABLED_TTL_MS = 30 * 60 * 1000;
const CACHE_MAX = 300;
/** Soft bias toward Jakarta so Jabodetabek places rank first without hiding the rest of Indonesia. */
const BIAS_LAT = "-6.3";
const BIAS_LON = "106.85";

export interface TomtomSearchResult {
  id: string;
  name: string;
  area: string;
  province?: string;
  category: LocationCategory;
  lat: number;
  lng: number;
  aliases: string[];
  description: string;
  address?: IndonesianAddress;
}

export interface TomtomSearch {
  results: TomtomSearchResult[];
  /** True when TomTom could not answer (missing key, HTTP error, timeout). */
  degraded: boolean;
  /** True specifically when the configured key is not allowed to use Search. */
  unavailable: boolean;
}

interface TomtomAddress {
  streetName?: string;
  streetNumber?: string;
  municipalitySubdivision?: string;
  municipality?: string;
  countrySecondarySubdivision?: string;
  countrySubdivision?: string;
  postalCode?: string;
  freeformAddress?: string;
  countryCode?: string;
  country?: string;
}

interface TomtomPoi {
  name?: string;
  categories?: string[];
  classifications?: Array<{ code?: string; names?: Array<{ name?: string }> }>;
}

interface TomtomRawResult {
  type?: string;
  id?: string;
  entityType?: string;
  position?: { lat?: number; lon?: number };
  address?: TomtomAddress;
  poi?: TomtomPoi;
}

interface TomtomPayload {
  results?: TomtomRawResult[];
}

interface CacheEntry {
  at: number;
  results: TomtomSearchResult[];
}

interface TomtomSearchState {
  cache: Map<string, CacheEntry>;
  disabledUntil: number;
}

const globalState = globalThis as typeof globalThis & {
  __radarTomtomSearch?: TomtomSearchState;
};

function state(): TomtomSearchState {
  if (!globalState.__radarTomtomSearch) {
    globalState.__radarTomtomSearch = { cache: new Map(), disabledUntil: 0 };
  }
  return globalState.__radarTomtomSearch;
}

export function resetTomtomSearchStateForTests(): void {
  globalState.__radarTomtomSearch = undefined;
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

export function tomtomSearchUrl(apiKey: string, query: string, limit: number): string {
  const url = new URL(`${TOMTOM_SEARCH_URL}${encodeURIComponent(query)}.json`);
  url.searchParams.set("key", apiKey);
  url.searchParams.set("typeahead", "true");
  url.searchParams.set("countrySet", "ID");
  url.searchParams.set("language", "id-ID");
  url.searchParams.set("limit", String(Math.min(10, Math.max(1, Math.round(limit)))));
  url.searchParams.set("lat", BIAS_LAT);
  url.searchParams.set("lon", BIAS_LON);
  return url.toString();
}

function categoryFor(raw: TomtomRawResult, name: string): LocationCategory {
  const type = text(raw.type).toLowerCase();
  const entity = text(raw.entityType).toLowerCase();
  const categories = (raw.poi?.categories ?? []).map((item) => item.toLowerCase());
  const classifications = (raw.poi?.classifications ?? [])
    .flatMap((item) => [text(item.code), ...(item.names ?? []).map((entry) => text(entry.name))])
    .map((item) => item.toLowerCase());
  const tokens = [...categories, ...classifications];
  const label = name.toLowerCase();

  if (
    type === "street" ||
    entity === "street" ||
    type === "geography" ||
    entity === "municipality" ||
    entity === "countrysubdivision" ||
    entity === "countrysecondarysubdivision" ||
    entity === "postalcodearea"
  ) {
    return "landmark";
  }
  if (tokens.some((item) => item.includes("airport") || item.includes("aerodrome"))) return "airport";
  if (tokens.some((item) => item.includes("station") || item.includes("bus stop") || item.includes("transit"))) {
    return "transit";
  }
  if (tokens.some((item) => item.includes("shopping") || item.includes("mall"))) return "mall";
  if (tokens.some((item) => item.includes("university") || item.includes("college") || item.includes("school"))) {
    return "campus";
  }
  if (tokens.some((item) => item.includes("office") || item.includes("business") || item.includes("company"))) {
    return "business";
  }
  if (/bandara|airport|terminal/.test(label)) return "airport";
  if (/stasiun|halte|terminal|station/.test(label)) return "transit";
  if (/\bmall\b|plaza|\bmal\b/.test(label)) return "mall";
  if (/universitas|kampus|sekolah|institut|politeknik/.test(label)) return "campus";
  if (type === "point address" || type === "address" || type === "poi") return "landmark";
  return "landmark";
}

function firstFreeformPart(freeform: string): string {
  return freeform.split(",")[0]?.trim() ?? "";
}

export function mapTomtomResult(
  raw: TomtomRawResult,
  typedHouseNumber?: string,
): TomtomSearchResult | null {
  const lat = Number(raw.position?.lat);
  const lng = Number(raw.position?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const address = raw.address ?? {};
  if (address.countryCode && address.countryCode.toUpperCase() !== "ID") return null;

  const streetName = text(address.streetName);
  const streetNumber = text(address.streetNumber);
  const freeform = text(address.freeformAddress);
  const municipality = text(address.municipality);
  const subdivision = text(address.municipalitySubdivision);
  const secondary = text(address.countrySecondarySubdivision);

  const name =
    text(raw.poi?.name) ||
    (streetName ? (streetNumber ? `${streetName} ${streetNumber}` : streetName) : "") ||
    municipality ||
    subdivision ||
    firstFreeformPart(freeform);
  if (!name) return null;

  const area = municipality || secondary || subdivision || firstFreeformPart(freeform) || "Indonesia";
  const province = text(address.countrySubdivision) || undefined;
  const aliases = [streetName, subdivision, municipality, secondary].filter(
    (part, index, all) => part.length > 0 && part !== name && all.indexOf(part) === index,
  );
  const mappedAddress = addressFromTomtom(address, typedHouseNumber);
  const hasAddress = Boolean(
    mappedAddress.street ||
      mappedAddress.houseNumber ||
      mappedAddress.kelurahan ||
      mappedAddress.kabupaten ||
      mappedAddress.provinsi ||
      mappedAddress.postcode ||
      mappedAddress.approximate,
  );

  const rawId = text(raw.id) || `${lat.toFixed(5)},${lng.toFixed(5)}`;
  return {
    id: `geo:tt${rawId}`,
    name,
    area,
    ...(province ? { province } : {}),
    category: categoryFor(raw, name),
    lat: Math.round(lat * 1e6) / 1e6,
    lng: Math.round(lng * 1e6) / 1e6,
    aliases,
    description: freeform || [streetName, municipality, province].filter(Boolean).join(", "),
    ...(hasAddress ? { address: mappedAddress } : {}),
  };
}

export async function searchTomtom(
  query: string,
  limit: number,
  fetchImpl: typeof fetch = fetch,
  typedHouseNumber?: string,
): Promise<TomtomSearch> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return { results: [], degraded: false, unavailable: false };

  const apiKey = getTomtomApiKey();
  if (!apiKey) return { results: [], degraded: false, unavailable: false };

  const store = state();
  if (store.disabledUntil > Date.now()) {
    return { results: [], degraded: true, unavailable: true };
  }

  const key = `${trimmed.toLowerCase()}|${limit}`;
  const cached = store.cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return { results: cached.results, degraded: false, unavailable: false };
  }

  try {
    const response = await fetchImpl(tomtomSearchUrl(apiKey, trimmed, limit), {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
    if (response.status === 401 || response.status === 403) {
      store.disabledUntil = Date.now() + DISABLED_TTL_MS;
      return { results: [], degraded: true, unavailable: true };
    }
    if (!response.ok) return { results: [], degraded: true, unavailable: false };

    const payload = (await response.json()) as TomtomPayload;
    const items = Array.isArray(payload.results) ? payload.results : [];
    const results = items
      .map((item) => mapTomtomResult(item, typedHouseNumber))
      .filter((item): item is TomtomSearchResult => item !== null)
      .slice(0, limit);

    if (store.cache.size >= CACHE_MAX) {
      const oldest = store.cache.keys().next();
      if (!oldest.done) store.cache.delete(oldest.value);
    }
    store.cache.set(key, { at: Date.now(), results });
    return { results, degraded: false, unavailable: false };
  } catch {
    return { results: [], degraded: true, unavailable: false };
  }
}
