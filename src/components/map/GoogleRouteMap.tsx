"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  APIProvider,
  APILoadingStatus,
  ColorScheme,
  ControlPosition,
  Map,
  Marker,
  Polyline,
  useApiLoadingStatus,
  useMap,
  type MapProps,
} from "@vis.gl/react-google-maps";
import { LoaderCircle } from "lucide-react";
import type { CommuterLocation, LatLng, RouteOption } from "@/types/commute";
import { FallbackMap } from "./FallbackMap";
import { MapLegend, MapModeBadge, RouteSummaryCard } from "./MapOverlays";
import {
  JABODETABEK_CENTER,
  JABODETABEK_DEFAULT_ZOOM,
  buildRoutePolyline,
  collectRouteLatLngs,
  computeBoundsLiteral,
} from "./mapGeometry";

/** If the Maps script neither loads nor errors within this window, degrade. */
const LOAD_TIMEOUT_MS = 15000;
const DEFAULT_CARD_HEIGHT = 116;
/** Free strip kept under the summary card so Google's logo/attribution stay visible. */
const CARD_BOTTOM_OFFSET = 44;
const FIT_PADDING_TOP = 76;
const FIT_PADDING_SIDE = 40;

type GmAuthWindow = Window & { gm_authFailure?: () => void };

interface FitPaddingLiteral {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Build a teardrop pin as an inline SVG data URL (works without a Map ID). */
function buildPinDataUrl(fill: string): string {
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="44" height="54" viewBox="0 0 44 54">',
    '<defs><filter id="s" x="-40%" y="-30%" width="180%" height="170%">',
    '<feDropShadow dx="0" dy="2.4" stdDeviation="2.2" flood-color="#12211B" flood-opacity="0.34"/>',
    "</filter></defs>",
    '<path filter="url(#s)" d="M22 54C19.2 48.4 6.5 38 6.5 23.5a15.5 15.5 0 0 1 31 0C37.5 38 24.8 48.4 22 54Z" ',
    `fill="${fill}" stroke="#FFFDF9" stroke-width="3.6" stroke-linejoin="round"/>`,
    '<circle cx="22" cy="23.5" r="5.3" fill="#FFFDF9"/>',
    "</svg>",
  ].join("");
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

// Pure string constants — evaluated identically on server and client.
const ORIGIN_PIN_ICON = buildPinDataUrl("#153F35");
const DESTINATION_PIN_ICON = buildPinDataUrl("#F26B3A");

/** Soft, warm map styling that matches the RuteKita palette. */
const GOOGLE_MAP_STYLES: NonNullable<MapProps["styles"]> = [
  { elementType: "geometry", stylers: [{ color: "#F1EBDD" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#5F6E67" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#F6F2EA" }] },
  { elementType: "labels.icon", stylers: [{ visibility: "off" }] },
  { featureType: "administrative", elementType: "geometry.stroke", stylers: [{ color: "#D3C9B5" }] },
  { featureType: "administrative.land_parcel", stylers: [{ visibility: "off" }] },
  { featureType: "administrative.locality", elementType: "labels.text.fill", stylers: [{ color: "#3F544C" }] },
  { featureType: "administrative.neighborhood", elementType: "labels.text.fill", stylers: [{ color: "#6C7A73" }] },
  { featureType: "landscape.natural", elementType: "geometry", stylers: [{ color: "#EFE9DA" }] },
  { featureType: "landscape.man_made", elementType: "geometry", stylers: [{ color: "#EDE6D7" }] },
  { featureType: "poi", elementType: "geometry", stylers: [{ color: "#E4E7D5" }] },
  { featureType: "poi.business", stylers: [{ visibility: "off" }] },
  { featureType: "poi.attraction", elementType: "labels", stylers: [{ visibility: "off" }] },
  { featureType: "poi.place_of_worship", elementType: "labels", stylers: [{ visibility: "off" }] },
  { featureType: "poi.school", elementType: "labels", stylers: [{ visibility: "off" }] },
  { featureType: "poi.park", elementType: "labels.text.fill", stylers: [{ color: "#5C7355" }] },
  { featureType: "road", elementType: "geometry.fill", stylers: [{ color: "#FFFDF8" }] },
  { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#E0D6C2" }] },
  { featureType: "road.local", elementType: "labels", stylers: [{ visibility: "off" }] },
  { featureType: "road.arterial", elementType: "labels.text.fill", stylers: [{ color: "#7A857E" }] },
  { featureType: "road.highway", elementType: "geometry.fill", stylers: [{ color: "#F6E2C2" }] },
  { featureType: "road.highway", elementType: "geometry.stroke", stylers: [{ color: "#E3C596" }] },
  { featureType: "road.highway", elementType: "labels.text.fill", stylers: [{ color: "#8A6A3C" }] },
  { featureType: "transit", elementType: "geometry", stylers: [{ color: "#E2DBC9" }] },
  { featureType: "transit.station", elementType: "labels.text.fill", stylers: [{ color: "#153F35" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#CFE3DF" }] },
  { featureType: "water", elementType: "labels.text.fill", stylers: [{ color: "#4E7A73" }] },
];

export interface GoogleRouteMapProps {
  apiKey: string;
  origin: CommuterLocation;
  destination: CommuterLocation;
  route: RouteOption | null;
}

/**
 * Live Google Maps view. Degrades to the schematic FallbackMap whenever the
 * API fails to load, rejects the key (gm_authFailure / AUTH_FAILURE) or times
 * out — it never throws into the page.
 */
export function GoogleRouteMap({ apiKey, origin, destination, route }: GoogleRouteMapProps) {
  const [unavailable, setUnavailable] = useState(false);
  const handleUnavailable = useCallback(() => setUnavailable(true), []);
  const handleProviderError = useCallback((error: unknown) => {
    if (process.env.NODE_ENV !== "production") {
      console.warn("[MapPanel] Google Maps failed to load; using the schematic fallback.", error);
    }
    setUnavailable(true);
  }, []);

  // Measure the summary card so fitBounds keeps the route clear of it.
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardHeight, setCardHeight] = useState(DEFAULT_CARD_HEIGHT);
  useEffect(() => {
    const element = cardRef.current;
    if (!element) return;
    const measure = () => {
      const next = element.offsetHeight;
      if (next > 0) setCardHeight(next);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const originLat = origin.lat;
  const originLng = origin.lng;
  const destinationLat = destination.lat;
  const destinationLng = destination.lng;
  const routePath = route?.path;

  const points = useMemo(
    () =>
      collectRouteLatLngs(
        { lat: originLat, lng: originLng },
        { lat: destinationLat, lng: destinationLng },
        routePath ? { path: routePath } : null,
      ),
    [originLat, originLng, destinationLat, destinationLng, routePath],
  );

  const polylinePath = useMemo(
    () =>
      buildRoutePolyline(
        { lat: originLat, lng: originLng },
        { lat: destinationLat, lng: destinationLng },
        routePath ? { path: routePath } : null,
      ),
    [originLat, originLng, destinationLat, destinationLng, routePath],
  );

  const fitPadding = useMemo<FitPaddingLiteral>(
    () => ({
      top: FIT_PADDING_TOP,
      right: FIT_PADDING_SIDE,
      left: FIT_PADDING_SIDE,
      bottom: Math.max(FIT_PADDING_TOP + 64, cardHeight + CARD_BOTTOM_OFFSET + 20),
    }),
    [cardHeight],
  );

  if (unavailable) {
    return <FallbackMap origin={origin} destination={destination} route={route} mode="unavailable" />;
  }

  return (
    <div
      data-testid="google-map"
      className="absolute inset-0 overflow-hidden bg-[#F1EBDD] font-sans text-[#12211B]"
    >
      <APIProvider apiKey={apiKey} region="ID" language="en" onError={handleProviderError}>
        <GoogleMapCanvas
          origin={origin}
          destination={destination}
          points={points}
          polylinePath={polylinePath}
          padding={fitPadding}
          onUnavailable={handleUnavailable}
        />
      </APIProvider>

      <div className="pointer-events-none absolute inset-0 z-10">
        <div className="absolute left-3 top-3 sm:left-4 sm:top-4">
          <MapModeBadge variant="google" />
        </div>
        <div className="absolute right-3 top-3 hidden sm:right-4 sm:top-4 sm:block">
          <MapLegend />
        </div>
        <div className="absolute inset-x-3 bottom-11 sm:inset-x-4 sm:bottom-12">
          <div ref={cardRef} className="pointer-events-auto">
            <RouteSummaryCard origin={origin} destination={destination} route={route} />
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Inner canvas (runs inside APIProvider so it can read the loading status)  */
/* -------------------------------------------------------------------------- */

interface GoogleMapCanvasProps {
  origin: CommuterLocation;
  destination: CommuterLocation;
  points: LatLng[];
  polylinePath: LatLng[] | null;
  padding: FitPaddingLiteral;
  onUnavailable: () => void;
}

function validPosition(lat: number, lng: number): LatLng | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

function GoogleMapCanvas({
  origin,
  destination,
  points,
  polylinePath,
  padding,
  onUnavailable,
}: GoogleMapCanvasProps) {
  const status = useApiLoadingStatus();
  const failed = status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE;

  // Provider-reported failures (script blocked, bad key detected by the API).
  useEffect(() => {
    if (failed) onUnavailable();
  }, [failed, onUnavailable]);

  // Google calls window.gm_authFailure when the API key is rejected. Chain any
  // existing handler and degrade to the schematic map instead of showing the
  // broken dark "This page didn't load Google Maps correctly" overlay.
  useEffect(() => {
    const target = window as GmAuthWindow;
    const previous = target.gm_authFailure;
    const handler = () => {
      previous?.();
      onUnavailable();
    };
    target.gm_authFailure = handler;
    return () => {
      if (target.gm_authFailure === handler) target.gm_authFailure = previous;
    };
  }, [onUnavailable]);

  // Hung network: never leave the user on an endless skeleton.
  useEffect(() => {
    if (status === APILoadingStatus.LOADED) return;
    const timer = window.setTimeout(onUnavailable, LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [status, onUnavailable]);

  if (status !== APILoadingStatus.LOADED) {
    return <MapLoadingSkeleton />;
  }

  const originPosition = validPosition(origin.lat, origin.lng);
  const destinationPosition = validPosition(destination.lat, destination.lng);

  return (
    <Map
      className="relative h-full w-full"
      defaultCenter={JABODETABEK_CENTER}
      defaultZoom={JABODETABEK_DEFAULT_ZOOM}
      colorScheme={ColorScheme.LIGHT}
      gestureHandling="cooperative"
      zoomControl
      zoomControlOptions={{ position: ControlPosition.RIGHT_CENTER }}
      streetViewControl={false}
      mapTypeControl={false}
      fullscreenControl={false}
      rotateControl={false}
      scaleControl={false}
      clickableIcons={false}
      keyboardShortcuts={false}
      styles={GOOGLE_MAP_STYLES}
    >
      <GoogleRouteFitter points={points} padding={padding} />

      {polylinePath ? (
        <>
          <Polyline
            path={polylinePath}
            strokeColor="#FFFDF9"
            strokeOpacity={0.95}
            strokeWeight={9}
            zIndex={5}
          />
          <Polyline
            path={polylinePath}
            strokeColor="#F26B3A"
            strokeOpacity={1}
            strokeWeight={5}
            zIndex={6}
          />
        </>
      ) : null}

      {originPosition ? (
        <Marker
          position={originPosition}
          title={`Origin: ${origin.name}`}
          icon={ORIGIN_PIN_ICON}
          zIndex={10}
          clickable={false}
        />
      ) : null}

      {destinationPosition ? (
        <Marker
          position={destinationPosition}
          title={`Destination: ${destination.name}`}
          icon={DESTINATION_PIN_ICON}
          zIndex={20}
          clickable={false}
        />
      ) : null}
    </Map>
  );
}

/**
 * Fits the map to origin + destination + route path whenever any of them
 * changes, leaving room for the top badge and the bottom summary card.
 */
function GoogleRouteFitter({ points, padding }: { points: LatLng[]; padding: FitPaddingLiteral }) {
  const map = useMap();

  useEffect(() => {
    if (!map) return;
    const bounds = computeBoundsLiteral(points);
    let frame = 0;
    // Wait one frame so the map has its final pixel size before fitting.
    frame = window.requestAnimationFrame(() => {
      try {
        map.fitBounds(bounds, padding);
      } catch {
        map.setCenter(JABODETABEK_CENTER);
        map.setZoom(JABODETABEK_DEFAULT_ZOOM);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [map, points, padding]);

  return null;
}

/* -------------------------------------------------------------------------- */
/*  Loading skeleton                                                          */
/* -------------------------------------------------------------------------- */

function MapLoadingSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="absolute inset-0 overflow-hidden bg-[#F1EBDD]"
    >
      <div aria-hidden="true" className="absolute inset-0">
        <div className="absolute inset-x-0 top-0 h-[30%] bg-gradient-to-b from-[#C4DCD7] via-[#CFE3DF] to-[#DFECE8]" />
        <div className="absolute left-[8%] top-[42%] h-28 w-44 -rotate-6 rounded-[48%] bg-[#E8E1D1] motion-safe:animate-pulse" />
        <div className="absolute right-[6%] top-[50%] h-24 w-36 rotate-3 rounded-[46%] bg-[#E8E1D1] motion-safe:animate-pulse [animation-delay:300ms]" />
        <div className="absolute left-[26%] top-[62%] h-20 w-44 rotate-2 rounded-[50%] bg-[#E4DDCC] motion-safe:animate-pulse [animation-delay:600ms]" />
        <svg
          className="absolute inset-0 h-full w-full"
          viewBox="0 0 400 300"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            d="M 74 196 C 132 150, 228 168, 318 108"
            fill="none"
            stroke="#F26B3A"
            strokeOpacity="0.45"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray="2 13"
            className="motion-safe:animate-pulse"
          />
        </svg>
      </div>

      <div className="absolute inset-0 flex items-center justify-center pb-24">
        <span className="inline-flex items-center gap-2 rounded-full border border-[#E4DDD1]/80 bg-[#FFFDF9]/[0.94] px-3.5 py-2 text-[11.5px] font-semibold tracking-[-0.01em] text-[#12211B] shadow-[0_12px_30px_-16px_rgba(18,33,27,0.55)] backdrop-blur-md">
          <LoaderCircle
            className="h-3.5 w-3.5 text-[#F26B3A] motion-safe:animate-spin"
            aria-hidden="true"
          />
          Loading Google Maps…
        </span>
      </div>
    </div>
  );
}
