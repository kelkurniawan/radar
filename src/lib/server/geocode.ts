import {
  INDONESIA_BOUNDS,
  JABODETABEK_BOUNDS,
  addressFromNominatim,
  addressFromPhoton,
  hasAddressParts,
  normalizeStreetPrefix,
  parseIndonesianQuery,
} from "@/lib/address/indonesian";
import { searchNominatim, type NominatimResult } from "@/lib/server/nominatim";
import { searchTomtom, type TomtomSearchResult } from "@/lib/server/tomtomSearch";
import type {
  CommuterLocation,
  IndonesianAddress,
  LocationCategory,
  Region,
} from "@/types/commute";

/**
 * Live place lookup backed by TomTom Search (when TOMTOM_API_KEY has Search
 * access) and OpenStreetMap through the public Photon and Nominatim geocoders
 * (keyless, fair-use). Results cover all of Indonesia with a Jabodetabek bias,
 * are cached in memory, and degrade to the keyless sources when needed.
 */

export { JABODETABEK_BOUNDS, INDONESIA_BOUNDS };

const PHOTON_URL = "https://photon.komoot.io/api/";
const USER_AGENT = "RADAR/1.0 (open-source commuter demo; local use)";
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX = 400;
const REQUEST_TIMEOUT_MS = 4500;
/** Two hits closer than this with the same name are the same place. */
const DEDUPE_KM = 0.12;
/** A non-matching hit is kept only when it is this close to the best match (e.g. a landmark next door). */
const NEARBY_RELATED_KM = 25;

interface PhotonProperties {
  osm_id?: number | string;
  osm_type?: string;
  osm_key?: string;
  osm_value?: string;
  type?: string;
  name?: string;
  street?: string;
  housenumber?: string;
  locality?: string;
  district?: string;
  city?: string;
  county?: string;
  state?: string;
  postcode?: string;
  countrycode?: string;
}

interface PhotonFeature {
  geometry?: { coordinates?: unknown };
  properties?: PhotonProperties;
}

interface PhotonResponse {
  features?: PhotonFeature[];
}

interface CacheEntry {
  at: number;
  results: CommuterLocation[];
}

const globalCache = globalThis as typeof globalThis & {
  __radarGeocodeCache?: Map<string, CacheEntry>;
};

function cache(): Map<string, CacheEntry> {
  if (!globalCache.__radarGeocodeCache) {
    globalCache.__radarGeocodeCache = new Map();
  }
  return globalCache.__radarGeocodeCache;
}

export function normalizePlaceText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function inIndonesia(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= INDONESIA_BOUNDS.minLat &&
    lat <= INDONESIA_BOUNDS.maxLat &&
    lng >= INDONESIA_BOUNDS.minLng &&
    lng <= INDONESIA_BOUNDS.maxLng
  );
}

export function inJabodetabek(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= JABODETABEK_BOUNDS.minLat &&
    lat <= JABODETABEK_BOUNDS.maxLat &&
    lng >= JABODETABEK_BOUNDS.minLng &&
    lng <= JABODETABEK_BOUNDS.maxLng
  );
}

/** Rough administrative region for a coordinate; display only, routing uses coordinates. */
export function regionFromCoords(lat: number, lng: number): Region {
  if (lat < -6.43) return "Bogor";
  if (lng < 106.74) return "Tangerang";
  if (lng > 106.95) return lat < -6.4 ? "Bogor" : "Bekasi";
  if (lat < -6.33) return lng > 106.87 ? "Bogor" : "Depok";
  if (lat < -6.2 && lng < 106.8) return "Tangerang";
  return "Jakarta";
}

const VALID_CATEGORIES = new Set<LocationCategory>([
  "residential",
  "business",
  "transit",
  "campus",
  "landmark",
  "airport",
  "mall",
]);

export function isLocationCategory(value: unknown): value is LocationCategory {
  return typeof value === "string" && VALID_CATEGORIES.has(value as LocationCategory);
}

function categoryFor(properties: PhotonProperties, name: string): LocationCategory {
  const key = (properties.osm_key ?? "").toLowerCase();
  const value = (properties.osm_value ?? "").toLowerCase();
  const label = name.toLowerCase();

  if (
    key === "railway" ||
    key === "public_transport" ||
    ["station", "halt", "bus_stop", "stop_position", "platform", "tram_stop"].includes(value)
  ) {
    return "transit";
  }
  if (key === "aeroway" || value === "aerodrome" || /bandara|airport|terminal/.test(label)) {
    return "airport";
  }
  if (value === "mall" || /\bmall\b|plaza|mal /.test(label)) return "mall";
  if (
    ["university", "college", "school", "kindergarten"].includes(value) ||
    /universitas|kampus|sekolah|institut|politeknik/.test(label)
  ) {
    return "campus";
  }
  if (key === "office" || ["commercial", "business", "industrial", "retail"].includes(value)) {
    return "business";
  }
  if (["suburb", "neighbourhood", "quarter", "residential", "village", "town", "city"].includes(value)) {
    return "residential";
  }
  return "landmark";
}

const round6 = (value: number): number => Math.round(value * 1e6) / 1e6;

function toLocation(feature: PhotonFeature, typedHouseNumber?: string): CommuterLocation | null {
  const coordinates = feature.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  const lng = Number(coordinates[0]);
  const lat = Number(coordinates[1]);
  if (!inIndonesia(lat, lng)) return null;

  const properties = feature.properties ?? {};
  if (
    typeof properties.countrycode === "string" &&
    properties.countrycode.trim().toUpperCase() !== "ID"
  ) {
    return null;
  }
  const name = (properties.name ?? properties.street ?? "").trim();
  if (!name) return null;

  const area =
    [properties.city, properties.county, properties.locality, properties.district].find(
      (part): part is string => typeof part === "string" && part.trim().length > 0,
    )?.trim() ?? "Indonesia";

  const osmType = (properties.osm_type ?? "n").slice(0, 1).toLowerCase();
  const osmId = properties.osm_id ?? `${lat.toFixed(5)},${lng.toFixed(5)}`;
  const aliases = [properties.street, properties.district, properties.city]
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .map((part) => part.trim());
  const address = addressFromPhoton(properties, typedHouseNumber);
  const province = properties.state?.trim() || undefined;

  return {
    id: `geo:${osmType}${osmId}`,
    name,
    area,
    ...(province ? { province } : {}),
    region: regionFromCoords(lat, lng),
    category: categoryFor(properties, name),
    lat: round6(lat),
    lng: round6(lng),
    aliases,
    description: [properties.street, properties.district, properties.city, properties.state]
      .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
      .join(", "),
    source: "osm",
    address: hasAddressParts(address) ? address : undefined,
  };
}

function fromTomtom(result: TomtomSearchResult): CommuterLocation {
  return {
    id: result.id,
    name: result.name,
    area: result.area,
    ...(result.province ? { province: result.province } : {}),
    region: regionFromCoords(result.lat, result.lng),
    category: result.category,
    lat: result.lat,
    lng: result.lng,
    aliases: result.aliases,
    description: result.description,
    source: "tomtom",
    address: result.address,
  };
}

function fromNominatim(result: NominatimResult, typedHouseNumber?: string): CommuterLocation | null {
  if (!inIndonesia(result.lat, result.lng)) return null;

  const address = addressFromNominatim(result.address, typedHouseNumber);
  const aliases = [address.street, address.kelurahan, address.kecamatan, ...result.altNames].filter(
    (part): part is string => Boolean(part),
  );
  const province = address.provinsi;

  return {
    id: `geo:${result.osmType.slice(0, 1).toLowerCase()}${result.osmId}`,
    name: result.name,
    area: address.kecamatan ?? address.kabupaten ?? "Indonesia",
    ...(province ? { province } : {}),
    region: regionFromCoords(result.lat, result.lng),
    category:
      result.type === "house"
        ? "residential"
        : categoryFor({ osm_key: result.category, osm_value: result.type }, result.name),
    lat: round6(result.lat),
    lng: round6(result.lng),
    aliases,
    description: result.displayName,
    source: "osm",
    address: hasAddressParts(address) ? address : undefined,
  };
}

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = (deg: number): number => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(s)));
}

function dedupe(results: CommuterLocation[]): CommuterLocation[] {
  const out: CommuterLocation[] = [];
  for (const candidate of results) {
    const name = normalizePlaceText(candidate.name);
    const duplicate = out.some(
      (existing) =>
        haversineKm(existing, candidate) < DEDUPE_KM &&
        (existing.id === candidate.id || normalizePlaceText(existing.name) === name),
    );
    if (!duplicate) out.push(candidate);
  }
  return out;
}

/** True when every query token appears in the place label; keeps free-text lookups honest. */
export function matchesQuery(location: CommuterLocation, query: string): boolean {
  const parsed = parseIndonesianQuery(query);
  const tokens = normalizePlaceText(parsed.street)
    .split(" ")
    .filter((token) => token.length >= 2);
  if (tokens.length === 0) return false;
  // "Jalan" is a generic prefix, so it must not disqualify a place whose OSM name omits it.
  const specific = tokens.filter((token) => token !== "jalan");
  const required = specific.length > 0 ? specific : tokens;

  const address = location.address;
  const haystack = normalizePlaceText(
    normalizeStreetPrefix(
      [
        location.name,
        location.area,
        location.description,
        ...location.aliases,
        address?.street,
        address?.houseNumber,
        address?.rt,
        address?.rw,
        address?.kelurahan,
        address?.kecamatan,
        address?.kabupaten,
        address?.provinsi,
        address?.postcode,
      ]
        .filter(Boolean)
        .join(" "),
    ),
  );
  if (!required.every((token) => haystack.includes(token))) return false;
  if (!parsed.houseNumber || address?.houseNumber === undefined) return true;

  // A typed house number only has to match when the place actually carries one.
  return normalizePlaceText(
    [location.name, location.description, address.street, address.houseNumber]
      .filter(Boolean)
      .join(" "),
  ).includes(normalizePlaceText(parsed.houseNumber));
}

/** 5 = named exactly like the typed street, 4 = an OSM alternative name is that street, 3 = another street carrying it, 2 = any name carrying it, 1 = alias or address only. */
function relevance(location: CommuterLocation, street: string): number {
  const wanted = normalizePlaceText(street);
  const name = normalizePlaceText(location.name);
  if (name === wanted) return 5;
  if (location.aliases.some((alias) => normalizePlaceText(alias) === wanted)) return 4;

  const tokens = wanted.split(" ").filter((token) => token.length >= 2 && token !== "jalan");
  if (tokens.length > 0 && tokens.every((token) => name.includes(token))) {
    return name.startsWith("jalan") ? 3 : 2;
  }
  return matchesQuery(location, street) ? 1 : 0;
}

export interface RemotePlaceSearch {
  results: CommuterLocation[];
  /** True when the geocoder could not be reached and no live result is available. */
  degraded: boolean;
}

async function searchPhoton(
  queries: string[],
  limit: number,
  typedHouseNumber: string | undefined,
  fetchImpl: typeof fetch,
): Promise<RemotePlaceSearch> {
  const responses = await Promise.all(
    queries.map(async (query): Promise<RemotePlaceSearch> => {
      const url = new URL(PHOTON_URL);
      url.searchParams.set("q", query);
      url.searchParams.set("limit", String(Math.min(15, Math.max(3, limit * 2))));
      url.searchParams.set("lat", "-6.3");
      url.searchParams.set("lon", "106.85");
      url.searchParams.set(
        "bbox",
        [
          INDONESIA_BOUNDS.minLng,
          INDONESIA_BOUNDS.minLat,
          INDONESIA_BOUNDS.maxLng,
          INDONESIA_BOUNDS.maxLat,
        ].join(","),
      );

      try {
        const response = await fetchImpl(url, {
          headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          cache: "no-store",
        });
        if (!response.ok) return { results: [], degraded: true };
        const payload = (await response.json()) as PhotonResponse;
        const features = Array.isArray(payload.features) ? payload.features : [];
        return {
          results: features
            .map((feature) => toLocation(feature, typedHouseNumber))
            .filter((location): location is CommuterLocation => location !== null),
          degraded: false,
        };
      } catch {
        return { results: [], degraded: true };
      }
    }),
  );

  return {
    results: responses.flatMap((response) => response.results),
    degraded: responses.every((response) => response.degraded),
  };
}

export async function searchPlacesRemote(
  query: string,
  limit = 8,
  fetchImpl: typeof fetch = fetch,
): Promise<RemotePlaceSearch> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return { results: [], degraded: false };

  const key = `${normalizePlaceText(trimmed)}|${limit}`;
  const cached = cache().get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return { results: cached.results, degraded: false };
  }

  const parsed = parseIndonesianQuery(trimmed);
  const [tomtom, photon] = await Promise.all([
    searchTomtom(parsed.nominatimQuery, limit, fetchImpl, parsed.houseNumber),
    searchPhoton(parsed.variants, limit, parsed.houseNumber, fetchImpl),
  ]);

  const rank = (locations: CommuterLocation[]): CommuterLocation[] => {
    const scored = locations
      .map((location) => ({ location, score: relevance(location, parsed.street) }))
      .sort((a, b) => b.score - a.score);
    const topRelevant = scored.find((entry) => entry.score > 0);
    if (!topRelevant) return [];
    // Keep places that actually match the typed text first; a zero-score hit is only
    // kept as a nearby related suggestion when it sits next to the best match.
    return scored
      .filter(
        (entry) =>
          entry.score > 0 ||
          haversineKm(entry.location, topRelevant.location) <= NEARBY_RELATED_KM,
      )
      .map((entry) => entry.location);
  };

  let merged = rank(dedupe([...tomtom.results.map(fromTomtom), ...photon.results]));
  const hasExactHouse =
    parsed.houseNumber !== undefined &&
    merged.some(
      (location) =>
        location.address?.houseNumber !== undefined &&
        normalizePlaceText(location.address.houseNumber) === normalizePlaceText(parsed.houseNumber ?? "") &&
        !location.address.approximate,
    );
  // Nominatim is throttled to ~1 request/second, so it is only asked when the fast
  // sources found nothing useful or could not confirm a typed house number.
  const needsNominatim = merged.length === 0 || (parsed.houseNumber !== undefined && !hasExactHouse);

  let nominatimDegraded = false;
  if (needsNominatim) {
    const nominatim = await searchNominatim(parsed.nominatimQuery, limit, fetchImpl);
    nominatimDegraded = nominatim.degraded;
    const fromOsm = nominatim.results
      .map((result) => fromNominatim(result, parsed.houseNumber))
      .filter((location): location is CommuterLocation => location !== null);
    merged = rank(dedupe([...fromOsm, ...merged]));
  }

  const results = merged.slice(0, limit);
  const degraded = needsNominatim
    ? photon.degraded && nominatimDegraded
    : photon.degraded && tomtom.degraded;

  if (!degraded) {
    const store = cache();
    if (store.size >= CACHE_MAX) {
      const oldest = store.keys().next();
      if (!oldest.done) store.delete(oldest.value);
    }
    store.set(key, { at: Date.now(), results });
  }

  return { results, degraded };
}

/** First live result that actually matches the typed text, or undefined. */
export async function geocodeQuery(
  query: string,
  fetchImpl: typeof fetch = fetch,
): Promise<CommuterLocation | undefined> {
  const { results } = await searchPlacesRemote(query, 8, fetchImpl);
  return results.find((location) => matchesQuery(location, query));
}

/** Build a location from client-supplied coordinates (a picked geocoder result). */
export function locationFromPlaceInput(
  place: {
    id?: string;
    name: string;
    area?: string;
    region?: string;
    province?: string;
    category?: string;
    lat: number;
    lng: number;
    description?: string;
    address?: IndonesianAddress;
  },
): CommuterLocation | null {
  if (!inIndonesia(place.lat, place.lng)) return null;
  const name = place.name.trim();
  if (!name) return null;
  const region = place.region;
  const validRegion: Region =
    region === "Jakarta" || region === "Bogor" || region === "Depok" || region === "Tangerang" || region === "Bekasi"
      ? region
      : regionFromCoords(place.lat, place.lng);
  const source = place.id?.startsWith("geo:tt") ? "tomtom" : "osm";
  return {
    id: place.id && place.id.startsWith("geo:") ? place.id : `geo:${place.lat.toFixed(5)},${place.lng.toFixed(5)}`,
    name,
    area: place.area?.trim() || "Indonesia",
    ...(place.province?.trim() ? { province: place.province.trim() } : {}),
    region: validRegion,
    category: isLocationCategory(place.category) ? place.category : "landmark",
    lat: place.lat,
    lng: place.lng,
    aliases: [],
    description: place.description?.trim() ?? "",
    source,
    address: place.address,
  };
}
