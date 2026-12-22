import type {
  CommuterLocation,
  IndonesianAddress,
  RouteDataSources,
  RoutePlaceInput,
  RouteSearchRequest,
  RouteSearchResponse,
} from "@/types/commute";
import { findLocation } from "@/lib/engine/locations";
import {
  RouteSearchError,
  haversineKm,
  readSearchString,
  resolveDepartureTime,
  searchRoutesWithContext,
  type RoadMetrics,
  type SearchContext,
} from "@/lib/engine/search";
import { geocodeQuery, locationFromPlaceInput } from "@/lib/server/geocode";
import { fetchRoadRoute } from "@/lib/server/roadRouting";
import { planTransit, planTransitAlternatives } from "@/lib/transit/plan";

type Role = "origin" | "destination";

export interface LiveSearchOptions {
  now?: Date;
  fetchImpl?: typeof fetch;
}

interface ResolvedPlace {
  location: CommuterLocation;
  source: "curated" | "osm" | "tomtom";
}

function placeError(role: Role, kind: "MISSING" | "UNKNOWN"): RouteSearchError {
  const code = `${kind}_${role === "origin" ? "ORIGIN" : "DESTINATION"}`;
  const message =
    kind === "MISSING"
      ? `Choose a ${role} in Indonesia to plan your trip.`
      : `We couldn't find that ${role} in Indonesia. Try another area or landmark.`;
  return new RouteSearchError(code, message, role);
}

export function readAddress(value: unknown): IndonesianAddress | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const text = (key: string): string | undefined => {
    const item = raw[key];
    return typeof item === "string" && item.trim() ? item.trim().slice(0, 160) : undefined;
  };
  const source = text("source");
  const rtRwSource = text("rtRwSource");
  return {
    street: text("street"),
    houseNumber: text("houseNumber"),
    rt: text("rt"),
    rw: text("rw"),
    kelurahan: text("kelurahan"),
    kecamatan: text("kecamatan"),
    kabupaten: text("kabupaten"),
    provinsi: text("provinsi"),
    postcode: text("postcode"),
    approximate: raw.approximate === true,
    source:
      source === "nominatim" || source === "photon" || source === "tomtom" || source === "curated"
        ? source
        : "manual",
    rtRwSource: rtRwSource === "osm" || rtRwSource === "manual" ? rtRwSource : undefined,
  };
}

function readPlace(value: unknown, role: Role): RoutePlaceInput | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new RouteSearchError("INVALID_REQUEST", `Field "${role}Place" must be an object.`, role);
  }
  const raw = value as Record<string, unknown>;
  const name = readSearchString(raw.name, `${role}Place.name`);
  const lat = Number(raw.lat);
  const lng = Number(raw.lng);
  if (name === undefined || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new RouteSearchError(
      "INVALID_REQUEST",
      `Field "${role}Place" needs a name and finite lat/lng.`,
      role,
    );
  }
  return {
    id: readSearchString(raw.id, `${role}Place.id`),
    name,
    area: readSearchString(raw.area, `${role}Place.area`),
    region: readSearchString(raw.region, `${role}Place.region`),
    province: readSearchString(raw.province, `${role}Place.province`),
    category: readSearchString(raw.category, `${role}Place.category`),
    lat,
    lng,
    description: readSearchString(raw.description, `${role}Place.description`),
    address: readAddress(raw.address),
  };
}

/** Curated dataset first, then a client-picked place, then live OpenStreetMap geocoding. */
async function resolvePlaceLive(
  idRaw: string | undefined,
  queryRaw: string | undefined,
  place: RoutePlaceInput | undefined,
  role: Role,
  fetchImpl: typeof fetch,
): Promise<ResolvedPlace> {
  if (idRaw === undefined && queryRaw === undefined && place === undefined) {
    throw placeError(role, "MISSING");
  }

  const curated = (idRaw !== undefined ? findLocation(idRaw) : undefined) ??
    (queryRaw !== undefined ? findLocation(queryRaw) : undefined);
  if (curated) return { location: curated, source: "curated" };

  if (place) {
    const picked = locationFromPlaceInput(place);
    if (picked) return { location: picked, source: picked.source ?? "osm" };
  }

  if (queryRaw !== undefined) {
    const remote = await geocodeQuery(queryRaw, fetchImpl);
    if (remote) return { location: remote, source: remote.source ?? "osm" };
  }

  throw placeError(role, "UNKNOWN");
}

function toRoadMetrics(route: Awaited<ReturnType<typeof fetchRoadRoute>>): RoadMetrics | undefined {
  if (!route) return undefined;
  return {
    distanceKm: route.distanceKm,
    durationMin: route.durationMin,
    geometry: route.geometry,
    source: route.source,
  };
}

/**
 * Route search backed by real data: OpenStreetMap geocoding and road routing,
 * plus GTFS schedule-based public transport plans. Every remote call is
 * optional — when a service is unreachable the engine degrades to the offline
 * heuristic instead of failing the search.
 */
export async function searchRoutesLive(
  input: RouteSearchRequest,
  options: LiveSearchOptions = {},
): Promise<RouteSearchResponse> {
  const now = options.now ?? new Date();
  const fetchImpl = options.fetchImpl ?? fetch;
  const safe: Record<string, unknown> =
    input !== null && typeof input === "object" ? (input as unknown as Record<string, unknown>) : {};

  const originId = readSearchString(safe.originId, "originId");
  const destinationId = readSearchString(safe.destinationId, "destinationId");
  const originQuery = readSearchString(safe.originQuery, "originQuery");
  const destinationQuery = readSearchString(safe.destinationQuery, "destinationQuery");
  const originPlace = readPlace(safe.originPlace, "origin");
  const destinationPlace = readPlace(safe.destinationPlace, "destination");
  const departure = resolveDepartureTime(
    readSearchString(safe.departureTime, "departureTime"),
    now,
  );

  const [origin, destination] = await Promise.all([
    resolvePlaceLive(originId, originQuery, originPlace, "origin", fetchImpl),
    resolvePlaceLive(destinationId, destinationQuery, destinationPlace, "destination", fetchImpl),
  ]);

  const transitPlans = planTransitAlternatives(origin.location, destination.location, {
    departure: departure.instant,
  });
  const krl =
    transitPlans.find((plan) => plan.network === "KRL") ??
    planTransit(origin.location, destination.location, {
      departure: departure.instant,
      modes: ["krl"],
    });
  const transjakarta =
    transitPlans.find((plan) => plan.network === "TransJakarta") ??
    planTransit(origin.location, destination.location, {
      departure: departure.instant,
      networks: ["TransJakarta"],
    });

  const road = toRoadMetrics(
    await fetchRoadRoute(origin.location, destination.location, fetchImpl),
  );

  const context: SearchContext = {
    origin: origin.location,
    destination: destination.location,
    road,
    krl: krl ?? undefined,
    transjakarta: transjakarta ?? undefined,
    transitPlans,
  };

  // The combined options only exist for longer trips; fetch their road legs only then.
  const roadKm = road?.distanceKm ?? haversineKm(origin.location, destination.location) * 1.28;
  if (krl && roadKm >= 7) {
    const [accessRoad, lastMileRoad] = await Promise.all([
      fetchRoadRoute(
        origin.location,
        { lat: krl.board.lat, lng: krl.board.lng },
        fetchImpl,
      ),
      fetchRoadRoute(
        { lat: krl.alight.lat, lng: krl.alight.lng },
        destination.location,
        fetchImpl,
      ),
    ]);
    context.accessRoad = toRoadMetrics(accessRoad);
    context.lastMileRoad = toRoadMetrics(lastMileRoad);
  }

  const liveGeocoding =
    origin.source === "tomtom" || destination.source === "tomtom"
      ? "tomtom"
      : origin.source === "osm" || destination.source === "osm"
        ? "osm"
        : "curated";
  const dataSources: RouteDataSources = {
    geocoding: liveGeocoding,
    routing: road ? road.source : "heuristic",
    transit: krl || transjakarta || transitPlans.length > 0 ? "gtfs" : "heuristic",
    live: road !== undefined,
  };
  context.dataSources = dataSources;

  return searchRoutesWithContext(input, now, context);
}
