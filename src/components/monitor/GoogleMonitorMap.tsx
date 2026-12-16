"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  APIProvider,
  APILoadingStatus,
  ColorScheme,
  ControlPosition,
  Map as GoogleMap,
  Marker,
  useApiLoadingStatus,
  useMap,
} from "@vis.gl/react-google-maps";
import { LoaderCircle } from "lucide-react";
import type { MonitorAutoAlert, MonitorReport } from "@/types/monitor";
import { JABODETABEK_CENTER, JABODETABEK_DEFAULT_ZOOM } from "@/components/map/mapGeometry";
import { MonitorSchematicMap } from "./MonitorSchematicMap";
import { markerColor } from "./monitorMeta";

const LOAD_TIMEOUT_MS = 15000;

type GmAuthWindow = Window & { gm_authFailure?: () => void };

interface NativeTrafficLayer {
  setMap(map: unknown): void;
}

interface GoogleNamespace {
  maps?: {
    TrafficLayer?: new () => NativeTrafficLayer;
  };
}

/** Build a circular incident pin as an inline SVG data URL (works without a Map ID). */
function buildMonitorPin(fill: string): string {
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 34 34">',
    '<circle cx="17" cy="17" r="12" fill="',
    fill,
    '" stroke="#FFFDF9" stroke-width="3.4"/>',
    '<circle cx="17" cy="17" r="4" fill="#FFFDF9"/>',
    "</svg>",
  ].join("");
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

const PIN_CACHE = new Map<string, string>();
function pinFor(color: string): string {
  let pin = PIN_CACHE.get(color);
  if (!pin) {
    pin = buildMonitorPin(color);
    PIN_CACHE.set(color, pin);
  }
  return pin;
}

export interface GoogleMonitorMapProps {
  apiKey: string;
  reports: MonitorReport[];
  autoAlerts: MonitorAutoAlert[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/** Google Maps view with the native live traffic layer and incident markers. */
export function GoogleMonitorMap({
  apiKey,
  reports,
  autoAlerts,
  selectedId,
  onSelect,
}: GoogleMonitorMapProps) {
  const [unavailable, setUnavailable] = useState(false);
  const handleUnavailable = useCallback(() => setUnavailable(true), []);
  const handleProviderError = useCallback((error: unknown) => {
    if (process.env.NODE_ENV !== "production") {
      console.warn("[LiveMonitor] Google Maps failed to load; using the schematic fallback.", error);
    }
    setUnavailable(true);
  }, []);

  if (unavailable) {
    return (
      <MonitorSchematicMap
        reports={reports}
        autoAlerts={autoAlerts}
        selectedId={selectedId}
        onSelect={onSelect}
        mode="unavailable"
      />
    );
  }

  return (
    <div
      data-testid="google-monitor-map"
      className="absolute inset-0 overflow-hidden bg-[#F1EBDD] font-sans text-[#12211B]"
    >
      <APIProvider apiKey={apiKey} region="ID" language="id" onError={handleProviderError}>
        <GoogleMonitorCanvas
          reports={reports}
          autoAlerts={autoAlerts}
          selectedId={selectedId}
          onSelect={onSelect}
          onUnavailable={handleUnavailable}
        />
      </APIProvider>
    </div>
  );
}

interface GoogleMonitorCanvasProps {
  reports: MonitorReport[];
  autoAlerts: MonitorAutoAlert[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onUnavailable: () => void;
}

function GoogleMonitorCanvas({
  reports,
  autoAlerts,
  selectedId,
  onSelect,
  onUnavailable,
}: GoogleMonitorCanvasProps) {
  const status = useApiLoadingStatus();
  const failed = status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE;

  useEffect(() => {
    if (failed) onUnavailable();
  }, [failed, onUnavailable]);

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

  useEffect(() => {
    if (status === APILoadingStatus.LOADED) return;
    const timer = window.setTimeout(onUnavailable, LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [status, onUnavailable]);

  if (status !== APILoadingStatus.LOADED) {
    return <MonitorMapLoading />;
  }

  return (
    <GoogleMap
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
    >
      <TrafficLayerOverlay />
      {reports.map((report) => (
        <Marker
          key={report.id}
          position={{ lat: report.lat, lng: report.lng }}
          title={`${report.locationName}: ${report.description}`}
          icon={pinFor(markerColor(report))}
          onClick={() => onSelect(report.id)}
          zIndex={report.id === selectedId ? 30 : 10}
        />
      ))}
      {autoAlerts.map((alert) => (
        <Marker
          key={alert.id}
          position={{ lat: alert.lat, lng: alert.lng }}
          title={alert.description}
          icon={pinFor(markerColor(alert))}
          onClick={() => onSelect(alert.id)}
          zIndex={alert.id === selectedId ? 30 : 10}
        />
      ))}
    </GoogleMap>
  );
}

/** Adds the native Google live traffic layer to the map and cleans it up on unmount. */
function TrafficLayerOverlay() {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const googleNamespace = (window as unknown as { google?: GoogleNamespace }).google;
    const TrafficLayer = googleNamespace?.maps?.TrafficLayer;
    if (!TrafficLayer) return;
    const layer = new TrafficLayer();
    layer.setMap(map);
    return () => layer.setMap(null);
  }, [map]);
  return null;
}

function MonitorMapLoading() {
  return (
    <div role="status" aria-live="polite" className="absolute inset-0 bg-[#F1EBDD]">
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="inline-flex items-center gap-2 rounded-full border border-[#E4DDD1]/80 bg-[#FFFDF9]/[0.94] px-3.5 py-2 text-[11.5px] font-semibold tracking-[-0.01em] text-[#12211B] shadow-[0_12px_30px_-16px_rgba(18,33,27,0.55)] backdrop-blur-md">
          <LoaderCircle
            className="h-3.5 w-3.5 text-[#F26B3A] motion-safe:animate-spin"
            aria-hidden="true"
          />
          Memuat Google Maps…
        </span>
      </div>
    </div>
  );
}
