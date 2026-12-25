import type {
  CommuterLocation,
  RoutePlaceInput,
  RouteSearchRequest,
  RouteSearchResponse,
} from "@/types/commute";

export interface SharedRouteSearch {
  request: RouteSearchRequest;
  routeId?: string;
}

const MAX_PARAM_LENGTH = 160;

function isLiveLocation(location: CommuterLocation): boolean {
  return (
    location.source === "osm" || location.source === "tomtom" || location.id.startsWith("geo:")
  );
}

function parseCoordinatePair(value: string | null): { lat: number; lng: number } | null {
  if (!value) return null;
  const parts = value.split(",");
  if (parts.length !== 2) return null;
  const lat = Number(parts[0]);
  const lng = Number(parts[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

function bounded(value: string | undefined | null): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed || trimmed.length > MAX_PARAM_LENGTH) return undefined;
  return trimmed;
}

function setPlaceParams(
  params: URLSearchParams,
  key: "from" | "to",
  location: CommuterLocation,
): void {
  if (!isLiveLocation(location)) {
    params.set(key, location.id);
    return;
  }
  params.set(key, `${location.lat.toFixed(6)},${location.lng.toFixed(6)}`);
  const prefix = key === "from" ? "origin" : "destination";
  params.set(`${prefix}Name`, location.name);
  for (const field of ["id", "area", "region", "province", "category", "description"] as const) {
    const value = location[field];
    if (typeof value === "string" && value.trim().length > 0) {
      params.set(`${prefix}${field.charAt(0).toUpperCase()}${field.slice(1)}`, value.trim());
    }
  }
}

/** Builds the query string for a shareable /routes URL that reopens this search. */
export function buildRouteShareParams(
  result: Pick<RouteSearchResponse, "origin" | "destination" | "metrics">,
  routeId?: string | null,
): URLSearchParams {
  const params = new URLSearchParams();
  setPlaceParams(params, "from", result.origin);
  setPlaceParams(params, "to", result.destination);
  if (result.metrics.departureTime) params.set("time", result.metrics.departureTime);
  if (routeId) params.set("route", routeId);
  return params;
}

export function buildRouteSharePath(
  result: Pick<RouteSearchResponse, "origin" | "destination" | "metrics">,
  routeId?: string | null,
): string {
  return `/routes?${buildRouteShareParams(result, routeId).toString()}`;
}

function placeFromParams(
  params: URLSearchParams,
  key: "from" | "to",
  prefix: "origin" | "destination",
): RoutePlaceInput | null {
  const coordinates = parseCoordinatePair(params.get(key));
  if (!coordinates) return null;
  const name = bounded(params.get(`${prefix}Name`));
  if (!name) return null;
  return {
    id: bounded(params.get(`${prefix}Id`)),
    name,
    area: bounded(params.get(`${prefix}Area`)),
    region: bounded(params.get(`${prefix}Region`)),
    province: bounded(params.get(`${prefix}Province`)),
    category: bounded(params.get(`${prefix}Category`)),
    description: bounded(params.get(`${prefix}Description`)),
    lat: coordinates.lat,
    lng: coordinates.lng,
  };
}

/** Parses shared /routes params; returns null when the URL is not a shared search. */
export function routeSearchFromParams(params: URLSearchParams): SharedRouteSearch | null {
  const from = bounded(params.get("from"));
  const to = bounded(params.get("to"));
  if (!from || !to) return null;

  const request: RouteSearchRequest = {};

  if (parseCoordinatePair(from)) {
    const place = placeFromParams(params, "from", "origin");
    if (!place) return null;
    request.originPlace = place;
  } else {
    request.originId = from;
  }

  if (parseCoordinatePair(to)) {
    const place = placeFromParams(params, "to", "destination");
    if (!place) return null;
    request.destinationPlace = place;
  } else {
    request.destinationId = to;
  }

  const time = bounded(params.get("time"));
  if (time) request.departureTime = time;

  const routeId = bounded(params.get("route"));
  return routeId ? { request, routeId } : { request };
}
