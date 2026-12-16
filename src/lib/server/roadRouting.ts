import type { LatLng } from "@/types/commute";

/**
 * Real road routing from OpenStreetMap data. Primary provider is the public
 * OSRM demo server (driving profile); the FOSSGIS Valhalla instance is the
 * fallback. Both are keyless and fair-use, so every call is cached and
 * time-boxed, and callers must handle `null` by degrading to a heuristic.
 */

export interface RoadRoute {
  distanceKm: number;
  /** Free-flow driving time reported by the router, in minutes. */
  durationMin: number;
  geometry: LatLng[];
  source: "osrm" | "valhalla";
}

const OSRM_URL = "https://router.project-osrm.org/route/v1/driving/";
const VALHALLA_URL = "https://valhalla1.openstreetmap.de/route";
const USER_AGENT = "RuteKita/1.0 (open-source commuter demo; local use)";
const REQUEST_TIMEOUT_MS = 6000;
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const CACHE_MAX = 400;
/** ~25 m; keeps the response small while the shape stays recognisably the real road. */
const SIMPLIFY_TOLERANCE = 0.00022;

interface CacheEntry {
  at: number;
  route: RoadRoute;
}

const globalCache = globalThis as typeof globalThis & {
  __rutekitaRoadCache?: Map<string, CacheEntry>;
};

function cache(): Map<string, CacheEntry> {
  if (!globalCache.__rutekitaRoadCache) {
    globalCache.__rutekitaRoadCache = new Map();
  }
  return globalCache.__rutekitaRoadCache;
}

const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

function cacheKey(from: LatLng, to: LatLng): string {
  return `${from.lat.toFixed(4)},${from.lng.toFixed(4)}>${to.lat.toFixed(4)},${to.lng.toFixed(4)}`;
}

function perpendicularDistance(point: LatLng, a: LatLng, b: LatLng): number {
  const dx = b.lng - a.lng;
  const dy = b.lat - a.lat;
  if (dx === 0 && dy === 0) return Math.hypot(point.lng - a.lng, point.lat - a.lat);
  const t = ((point.lng - a.lng) * dx + (point.lat - a.lat) * dy) / (dx * dx + dy * dy);
  const clamped = Math.min(1, Math.max(0, t));
  return Math.hypot(point.lng - (a.lng + clamped * dx), point.lat - (a.lat + clamped * dy));
}

/** Douglas–Peucker simplification; endpoints are always preserved. */
export function simplifyPath(points: LatLng[], tolerance = SIMPLIFY_TOLERANCE): LatLng[] {
  if (points.length <= 2) return points;
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop() as [number, number];
    let maxDistance = 0;
    let index = -1;
    for (let i = start + 1; i < end; i += 1) {
      const distance = perpendicularDistance(points[i], points[start], points[end]);
      if (distance > maxDistance) {
        maxDistance = distance;
        index = i;
      }
    }
    if (index >= 0 && maxDistance > tolerance) {
      keep[index] = true;
      stack.push([start, index], [index, end]);
    }
  }
  return points.filter((_, index) => keep[index]);
}

function normalizeGeometry(points: LatLng[], from: LatLng, to: LatLng): LatLng[] {
  const valid = points.filter(
    (point) => Number.isFinite(point.lat) && Number.isFinite(point.lng),
  );
  if (valid.length < 2) return [];
  const simplified = simplifyPath(valid).map((point) => ({
    lat: round6(point.lat),
    lng: round6(point.lng),
  }));
  simplified[0] = { lat: round6(from.lat), lng: round6(from.lng) };
  simplified[simplified.length - 1] = { lat: round6(to.lat), lng: round6(to.lng) };
  return simplified;
}

async function fetchOsrm(from: LatLng, to: LatLng, fetchImpl: typeof fetch): Promise<RoadRoute | null> {
  const url = `${OSRM_URL}${from.lng.toFixed(6)},${from.lat.toFixed(6)};${to.lng.toFixed(6)},${to.lat.toFixed(6)}?overview=full&geometries=geojson&steps=false`;
  const response = await fetchImpl(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!response.ok) return null;
  const payload = (await response.json()) as {
    code?: string;
    routes?: Array<{
      distance?: number;
      duration?: number;
      geometry?: { coordinates?: unknown };
    }>;
  };
  if (payload.code !== "Ok" || !Array.isArray(payload.routes) || payload.routes.length === 0) {
    return null;
  }
  const route = payload.routes[0];
  const distance = Number(route.distance);
  const duration = Number(route.duration);
  const coordinates = route.geometry?.coordinates;
  if (!Number.isFinite(distance) || !Number.isFinite(duration) || !Array.isArray(coordinates)) {
    return null;
  }
  const geometry = normalizeGeometry(
    coordinates.map((pair) => {
      const item = pair as unknown[];
      return { lat: Number(item[1]), lng: Number(item[0]) };
    }),
    from,
    to,
  );
  if (geometry.length < 2) return null;
  return {
    distanceKm: Math.round((distance / 1000) * 100) / 100,
    durationMin: Math.max(1, Math.round(duration / 60)),
    geometry,
    source: "osrm",
  };
}

/** Decodes Valhalla's polyline6 shape into lat/lng pairs. */
export function decodePolyline6(encoded: string): LatLng[] {
  const points: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte = 0;
    do {
      byte = encoded.charCodeAt(index) - 63;
      index += 1;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index) - 63;
      index += 1;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    points.push({ lat: lat / 1e6, lng: lng / 1e6 });
  }
  return points;
}

async function fetchValhalla(from: LatLng, to: LatLng, fetchImpl: typeof fetch): Promise<RoadRoute | null> {
  const response = await fetchImpl(VALHALLA_URL, {
    method: "POST",
    headers: {
      "User-Agent": USER_AGENT,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      locations: [
        { lat: from.lat, lon: from.lng },
        { lat: to.lat, lon: to.lng },
      ],
      costing: "auto",
      directions_options: { units: "kilometers" },
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!response.ok) return null;
  const payload = (await response.json()) as {
    trip?: {
      summary?: { length?: number; time?: number };
      legs?: Array<{ shape?: string }>;
    };
  };
  const length = Number(payload.trip?.summary?.length);
  const time = Number(payload.trip?.summary?.time);
  const shape = payload.trip?.legs?.[0]?.shape;
  if (!Number.isFinite(length) || !Number.isFinite(time) || typeof shape !== "string") {
    return null;
  }
  const geometry = normalizeGeometry(decodePolyline6(shape), from, to);
  if (geometry.length < 2) return null;
  return {
    distanceKm: Math.round(length * 100) / 100,
    durationMin: Math.max(1, Math.round(time / 60)),
    geometry,
    source: "valhalla",
  };
}

/**
 * Real driving route between two points, or `null` when no routing service
 * answered in time (callers then fall back to the offline estimate).
 */
export async function fetchRoadRoute(
  from: LatLng,
  to: LatLng,
  fetchImpl: typeof fetch = fetch,
): Promise<RoadRoute | null> {
  if (!Number.isFinite(from.lat) || !Number.isFinite(from.lng)) return null;
  if (!Number.isFinite(to.lat) || !Number.isFinite(to.lng)) return null;

  const key = cacheKey(from, to);
  const cached = cache().get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.route;

  let route: RoadRoute | null = null;
  try {
    route = await fetchOsrm(from, to, fetchImpl);
  } catch {
    route = null;
  }
  if (!route) {
    try {
      route = await fetchValhalla(from, to, fetchImpl);
    } catch {
      route = null;
    }
  }
  if (!route) return null;

  const store = cache();
  if (store.size >= CACHE_MAX) {
    const oldest = store.keys().next();
    if (!oldest.done) store.delete(oldest.value);
  }
  store.set(key, { at: Date.now(), route });
  return route;
}
