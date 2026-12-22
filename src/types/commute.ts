export type Region = "Jakarta" | "Bogor" | "Depok" | "Tangerang" | "Bekasi";

export type LocationCategory =
  | "residential"
  | "business"
  | "transit"
  | "campus"
  | "landmark"
  | "airport"
  | "mall";

/** Structured Indonesian address: jalan, RT/RW, kelurahan, kecamatan, kabupaten/kota, provinsi, kode pos. */
export interface IndonesianAddress {
  street?: string;
  houseNumber?: string;
  rt?: string;
  rw?: string;
  kelurahan?: string;
  kecamatan?: string;
  /** Kabupaten / kota, e.g. "Jakarta Selatan" or "Kab. Bogor". */
  kabupaten?: string;
  provinsi?: string;
  postcode?: string;
  /** True when only the street was matched, not the exact house number that was typed. */
  approximate?: boolean;
  /** Which geocoder produced the structured fields. */
  source: "nominatim" | "photon" | "tomtom" | "curated" | "manual";
  /** RT/RW typed by the user instead of read from OpenStreetMap. */
  rtRwSource?: "osm" | "manual";
}

export interface CommuterLocation {
  id: string;
  name: string;
  area: string;
  region: Region;
  category: LocationCategory;
  lat: number;
  lng: number;
  aliases: string[];
  description: string;
  /** Province name for live geocoded places outside the five Jabodetabek buckets. */
  province?: string;
  /** "curated" = RADAR dataset, "osm" = live OpenStreetMap geocoding, "tomtom" = TomTom Search. */
  source?: "curated" | "osm" | "tomtom";
  /** Present for live geocoded places and for curated places the user annotated. */
  address?: IndonesianAddress;
}

/** A location sent by the client (e.g. a live geocoded result) instead of a curated id. */
export interface RoutePlaceInput {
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
}

export interface QuickSample {
  id: string;
  label: string;
  detail: string;
  originId: string;
  destinationId: string;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export type TravelMode =
  | "walk"
  | "motorcycle"
  | "car"
  | "rail"
  | "mrt"
  | "lrt"
  | "bus"
  | "feeder";

export type OptionCategory =
  | "ride-hailing"
  | "public-transit"
  | "combined"
  | "park-and-ride";

export interface RouteLeg {
  id: string;
  mode: TravelMode;
  provider: string;
  from: string;
  to: string;
  durationMin: number;
  distanceKm: number;
  fareIdr: number;
  note?: string;
}

export type MacetStatus = "low" | "moderate" | "high";
export type FareLevel = "normal" | "elevated" | "high";
export type CommutePeriod = "off-peak" | "am-peak" | "pm-peak";

export type HandoffProvider =
  | "gojek"
  | "grab"
  | "indrive"
  | "smdrives"
  | "bluebird"
  | "silverbird"
  | "express"
  | "greensm";
/** "direct" = the whole trip is the ride; "last-mile" = only the leg from the station to the destination. */
export type HandoffScope = "direct" | "last-mile";

export interface HandoffPlace {
  name: string;
  lat: number;
  lng: number;
}

/** Verified app-store listings, used when the provider has no documented app scheme. */
export interface HandoffStoreUrls {
  android?: string;
  ios?: string;
}

/** Trip context for handing a ride-hailing booking over to the provider's app. */
export interface RouteHandoff {
  provider: HandoffProvider;
  /** Provider / app display name, e.g. "Gojek". */
  providerName: string;
  appName: string;
  /** Service label, e.g. "GoRide", "GoCar", "GrabBike". */
  service: string;
  scope: HandoffScope;
  /** Action label, e.g. "Pesan GoCar via Gojek" or "Lanjutkan GoRide via Gojek". */
  ctaLabel: string;
  from: HandoffPlace;
  to: HandoffPlace;
  /** Estimated fare for the handed-off ride only (never the whole combined trip). */
  fareIdr: number;
  departureIso: string;
  departureLabel: string;
  /** Best-effort app scheme link; opens the app when installed. Absent when no scheme is documented. */
  deepLinkUrl?: string;
  /** Verified store listings, the app link for providers without a scheme. */
  storeUrls?: HandoffStoreUrls;
  webFallbackUrl?: string;
  /** Honest booking instruction for providers with no verified app link. */
  bookingNote?: string;
  /** Short instruction shown next to the action. */
  note: string;
  /** Plain-text summary copied as the manual fallback. */
  copyText: string;
}

export interface RouteOption {
  id: string;
  title: string;
  category: OptionCategory;
  /** The kind of ride/transit accommodation, e.g. "Motorcycle ride", "Rail + first/last mile". */
  accommodation: string;
  /** Primary provider shown on the card. */
  provider: string;
  providers: string[];
  summary: string;
  legs: RouteLeg[];
  distanceKm: number;
  durationMin: number;
  baselineDurationMin: number;
  estimatedFareIdr: number;
  fareRangeIdr: [number, number];
  macetStatus: MacetStatus;
  macetReason: string;
  fareAlert: boolean;
  fareLevel: FareLevel;
  fareReason: string;
  isOptimal: boolean;
  /** 0–100, higher is better. Weighted blend of cost, duration, and risk. */
  optimalScore: number;
  tags: string[];
  /** Ordered geometry for the map, starting at origin and ending at destination. */
  path: LatLng[];
  deepLinkUrl?: string;
  /** Present only for options that hand off to a ride-hailing app. */
  handoff?: RouteHandoff;
}

export interface RouteHighlights {
  optimalId: string;
  cheapestId: string;
  fastestId: string;
  calmestId: string;
}

export interface SearchMetrics {
  distanceKm: number;
  baselineDurationMin: number;
  estimatedDurationMin: number;
  estimatedFareMinIdr: number;
  estimatedFareMaxIdr: number;
  /** ISO timestamp of the resolved departure time. */
  departureTime: string;
  /** Human-readable WIB label, e.g. "17:30 WIB". */
  departureLabel: string;
  period: CommutePeriod;
  congestionMultiplier: number;
}

export interface RouteDataSources {
  geocoding: "curated" | "osm" | "tomtom";
  routing: "osrm" | "valhalla" | "heuristic";
  transit: "gtfs" | "heuristic";
  /** True when at least the road route came from a live routing service. */
  live: boolean;
}

export interface RouteSearchResponse {
  origin: CommuterLocation;
  destination: CommuterLocation;
  metrics: SearchMetrics;
  options: RouteOption[];
  highlights: RouteHighlights;
  generatedAt: string;
  disclaimer: string;
  /** Where the numbers came from; omitted by the offline heuristic engine. */
  dataSources?: RouteDataSources;
}

export interface RouteSearchRequest {
  originId?: string;
  destinationId?: string;
  originQuery?: string;
  destinationQuery?: string;
  /** Coordinates of a live-geocoded place, used when no curated id matches. */
  originPlace?: RoutePlaceInput;
  destinationPlace?: RoutePlaceInput;
  /** ISO datetime or 24-hour "HH:mm" in Asia/Jakarta. Defaults to now. */
  departureTime?: string;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    field?: "origin" | "destination" | "departureTime" | "request";
  };
}
