"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { animate, stagger } from "animejs";
import type {
  GeoJSONSource,
  Map as MapLibreMap,
  Marker as MapLibreMarker,
} from "maplibre-gl";
import type { FeatureCollection, LineString, Point } from "geojson";
import "maplibre-gl/dist/maplibre-gl.css";
import { LoaderCircle } from "lucide-react";
import type { MonitorAutoAlert, MonitorReport, MonitorReportType, MonitorSeverity } from "@/types/monitor";
import type { WazeTrafficResponse } from "@/types/traffic";
import {
  DEFAULT_SOFT_LAYERS,
  getTrafficStates,
  parseWazeTrafficResponse,
  trafficLegendRows,
  vehicleVisibleFor,
  wazeJamCollection,
  type SoftLayerVisibility,
  type SoftTransitLine,
  type SoftVehicleSnapshot,
} from "@/lib/softmap/network";
import {
  softIncidentBadgeHtml,
  softSeverityRing,
  softVehicleBadgeHtml,
} from "@/components/softmap/icons";
import { MonitorSchematicMap } from "./MonitorSchematicMap";
import { displaySourceLabel, prefersReducedMotion } from "./monitorMeta";

export const SOFT_MAP_STYLE_URL = "/map/soft-style.json";
/** Served from public/ and kept in sync with the installed maplibre-gl worker by postinstall. */
export const MAPLIBRE_WORKER_URL = "/maplibre-gl-worker.mjs";

const LOAD_TIMEOUT_MS = 10000;
const WAZE_REFRESH_MS = 120000;
const DEFAULT_CENTER: [number, number] = [106.86, -6.36];
const DEFAULT_ZOOM = 9.5;
const PITCH_3D = 48;
const BEARING_3D = -14;

const SOURCE_TRAFFIC = "soft-traffic";
const SOURCE_TOMTOM = "soft-tomtom-flow";
const LAYER_TOMTOM = "soft-tomtom-flow";
const SOURCE_WAZE = "soft-waze-jams";
const SOURCE_INCIDENT_SEGMENTS = "soft-incident-segments";
const INCIDENT_SEGMENT_COLORS: Record<MonitorSeverity, string> = {
  high: "#D92B1F",
  medium: "#F26B3A",
  low: "#E0A21B",
};
const SOURCE_BUS = "soft-bus";
const SOURCE_RAIL = "soft-rail";
const SOURCE_STATIONS = "soft-rail-stations";
const SOURCE_SELECTED_LINE = "soft-selected-line";
const SOURCE_SELECTED_STATIONS = "soft-selected-line-stations";
const SELECTED_LINE_ACCENT = "#F26B3A";
const SELECTED_LINE_INK = "#0B0F0D";
const SELECTED_LINE_GLOW = "#FFB38A";
const SELECTED_LINE_BONE = "#FFFDF9";

type MapStatus = "loading" | "ready" | "failed";

interface MarkerItem {
  id: string;
  kind: "manual" | "auto";
  type: MonitorReportType;
  lat: number;
  lng: number;
  severity: MonitorSeverity;
  label: string;
  sourceLabel: string;
}

interface MarkerEntry {
  marker: MapLibreMarker;
  element: HTMLButtonElement;
  badge: HTMLElement | null;
}

interface VehicleEntry {
  marker: MapLibreMarker;
  element: HTMLButtonElement;
  badge: HTMLElement | null;
  lastColor: string;
  lastTint: string;
}

export interface MonitorMapLibreProps {
  reports: MonitorReport[];
  autoAlerts: MonitorAutoAlert[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  selectedVehicleId?: string | null;
  onSelectVehicle?: (id: string | null) => void;
  layers?: SoftLayerVisibility;
  /** Transit lines from /api/softmap/network; drawn beneath traffic and incidents. */
  transitLines?: readonly SoftTransitLine[];
  /** Scheduled vehicle positions for the current minute from /api/softmap/network. */
  vehicles?: readonly SoftVehicleSnapshot[];
  /** A fleet line picked from the Armada directory; drawn in a distinct selection colour and fitted. */
  selectedLine?: SoftTransitLine | null;
  /** True when the TomTom incident feed is active; live flow tiles replace the heuristic corridors. */
  tomtomActive?: boolean;
  /** Ticking clock from the monitor; drives traffic colours without re-creating the map. */
  clockMs?: number;
}

type TrafficCollection = FeatureCollection<LineString, { color: string; level: string; id: string }>;
type TransitCollection = FeatureCollection<LineString, { color: string; id: string; mode: string }>;
type IncidentSegmentCollection = FeatureCollection<
  LineString,
  { color: string; id: string; severity: MonitorSeverity }
>;

/** Builds the red/amber road segments that make a jam visible like a traffic map. */
function incidentSegmentCollection(alerts: MonitorAutoAlert[]): IncidentSegmentCollection {
  const features: IncidentSegmentCollection["features"] = [];
  for (const alert of alerts) {
    if (!alert.path || alert.path.length < 2) continue;
    features.push({
      type: "Feature",
      properties: {
        id: alert.id,
        severity: alert.severity,
        color: INCIDENT_SEGMENT_COLORS[alert.severity],
      },
      geometry: { type: "LineString", coordinates: alert.path },
    });
  }
  return { type: "FeatureCollection", features };
}
type StationCollection = FeatureCollection<Point, { color: string; name: string }>;

function transitCollection(
  group: "bus" | "rail",
  lines: readonly SoftTransitLine[],
): TransitCollection {
  return {
    type: "FeatureCollection",
    features: lines.filter((line) => line.group === group).map((line) => ({
      type: "Feature",
      properties: { color: line.color, id: line.id, mode: line.mode },
      geometry: {
        type: "LineString",
        coordinates: line.path.map((point) => [point.lng, point.lat]),
      },
    })),
  };
}

function selectedLineCollection(line: SoftTransitLine | null | undefined): TransitCollection {
  if (!line || line.path.length < 2) return { type: "FeatureCollection", features: [] };
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { color: SELECTED_LINE_ACCENT, id: line.id, mode: line.mode },
        geometry: {
          type: "LineString",
          coordinates: line.path.map((point) => [point.lng, point.lat]),
        },
      },
    ],
  };
}

function selectedLineStationCollection(line: SoftTransitLine | null | undefined): StationCollection {
  if (!line || line.stations.length === 0) return { type: "FeatureCollection", features: [] };
  return {
    type: "FeatureCollection",
    features: line.stations.map((station) => ({
      type: "Feature",
      properties: { color: SELECTED_LINE_ACCENT, name: station.name },
      geometry: { type: "Point", coordinates: [station.lng, station.lat] },
    })),
  };
}

function paintVehicleBadgeVars(badge: HTMLElement, color: string, tint: string): void {
  badge.style.setProperty("--rk-soft-bg", tint);
  badge.style.setProperty("--rk-soft-accent", color);
  badge.style.setProperty("--rk-soft-ring", color);
  badge.style.setProperty("--rk-glyph-hole", tint);
}

function paintSelectedVehicleBadgeVars(badge: HTMLElement): void {
  badge.style.setProperty("--rk-soft-bg", "#FFE3D2");
  badge.style.setProperty("--rk-soft-accent", SELECTED_LINE_INK);
  badge.style.setProperty("--rk-soft-ring", SELECTED_LINE_ACCENT);
  badge.style.setProperty("--rk-glyph-hole", "#FFE3D2");
}

function setSelectedTransitData(
  map: MapLibreMap,
  line: SoftTransitLine | null | undefined,
): void {
  const lineSource = map.getSource(SOURCE_SELECTED_LINE) as GeoJSONSource | undefined;
  const stationSource = map.getSource(SOURCE_SELECTED_STATIONS) as GeoJSONSource | undefined;
  lineSource?.setData(selectedLineCollection(line));
  stationSource?.setData(selectedLineStationCollection(line));
  const visible = Boolean(line && line.path.length >= 2);
  for (const id of [
    "soft-selected-line-glow",
    "soft-selected-line-casing",
    "soft-selected-line-core",
    "soft-selected-line-dash",
    "soft-selected-line-stations",
  ]) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
    }
  }
  const dimmed = visible;
  if (map.getLayer("soft-bus-line")) {
    map.setPaintProperty("soft-bus-line", "line-opacity", dimmed ? 0.3 : 0.95);
  }
  if (map.getLayer("soft-bus-casing")) {
    map.setPaintProperty("soft-bus-casing", "line-opacity", dimmed ? 0.32 : 0.8);
  }
  if (map.getLayer("soft-rail-line")) {
    map.setPaintProperty("soft-rail-line", "line-opacity", dimmed ? 0.38 : 0.95);
  }
  if (map.getLayer("soft-rail-casing")) {
    map.setPaintProperty("soft-rail-casing", "line-opacity", dimmed ? 0.36 : 0.9);
  }
  if (map.getLayer("soft-rail-stations")) {
    map.setPaintProperty("soft-rail-stations", "circle-opacity", dimmed ? 0.4 : 0.95);
  }
}

function stationCollection(lines: readonly SoftTransitLine[]): StationCollection {
  const seen = new Set<string>();
  const features: StationCollection["features"] = [];
  for (const line of lines) {
    if (line.group !== "rail") continue;
    for (const station of line.stations) {
      const key = `${station.name}@${station.lat.toFixed(3)},${station.lng.toFixed(3)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      features.push({
        type: "Feature",
        properties: { color: line.color, name: station.name },
        geometry: { type: "Point", coordinates: [station.lng, station.lat] },
      });
    }
  }
  return { type: "FeatureCollection", features };
}

function trafficCollection(nowMs: number): TrafficCollection {
  return {
    type: "FeatureCollection",
    features: getTrafficStates(nowMs).map((state) => ({
      type: "Feature",
      properties: { color: state.color, level: state.level, id: state.id },
      geometry: {
        type: "LineString",
        coordinates: state.path.map((point) => [point.lng, point.lat]),
      },
    })),
  };
}

function trafficSignature(nowMs: number): string {
  return getTrafficStates(nowMs)
    .map((state) => `${state.id}:${state.level}`)
    .join("|");
}

export function MonitorMapLibre({
  reports,
  autoAlerts,
  selectedId,
  onSelect,
  selectedVehicleId = null,
  onSelectVehicle,
  layers = DEFAULT_SOFT_LAYERS,
  transitLines = [],
  vehicles = [],
  selectedLine = null,
  tomtomActive = false,
  clockMs,
}: MonitorMapLibreProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const maplibreRef = useRef<typeof import("maplibre-gl") | null>(null);
  const markersRef = useRef<Map<string, MarkerEntry>>(new Map());
  const vehiclesRef = useRef<Map<string, VehicleEntry>>(new Map());
  const onSelectRef = useRef(onSelect);
  const onSelectVehicleRef = useRef(onSelectVehicle);
  const selectedIdRef = useRef(selectedId);
  const selectedVehicleIdRef = useRef(selectedVehicleId);
  const vehicleSnapshotsRef = useRef<readonly SoftVehicleSnapshot[]>(vehicles);
  const transitLinesRef = useRef<readonly SoftTransitLine[]>(transitLines);
  const layersRef = useRef(layers);
  const tomtomActiveRef = useRef(tomtomActive);
  const clockRef = useRef(clockMs ?? Date.now());
  const trafficSigRef = useRef("");
  const itemsRef = useRef<MarkerItem[]>([]);
  const flownIncidentRef = useRef<string | null>(null);
  const flownVehicleRef = useRef<string | null>(null);
  const flownLineRef = useRef<string | null>(null);
  const [status, setStatus] = useState<MapStatus>("loading");
  const [is3d, setIs3d] = useState(false);
  const [nowForTraffic, setNowForTraffic] = useState(() => clockMs ?? Date.now());
  const [waze, setWaze] = useState<WazeTrafficResponse | null>(null);
  const [wazeFailed, setWazeFailed] = useState(false);

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    onSelectVehicleRef.current = onSelectVehicle;
  }, [onSelectVehicle]);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    selectedVehicleIdRef.current = selectedVehicleId;
  }, [selectedVehicleId]);

  useEffect(() => {
    layersRef.current = layers;
  }, [layers]);

  useEffect(() => {
    vehicleSnapshotsRef.current = vehicles;
  }, [vehicles]);

  useEffect(() => {
    transitLinesRef.current = transitLines;
  }, [transitLines]);

  useEffect(() => {
    tomtomActiveRef.current = tomtomActive;
  }, [tomtomActive]);

  useEffect(() => {
    if (typeof clockMs === "number") {
      clockRef.current = clockMs;
      setNowForTraffic(clockMs);
    }
  }, [clockMs]);

  // Traffic levels only shift slowly; refresh every 60s even without a parent clock.
  useEffect(() => {
    if (typeof clockMs === "number") return undefined;
    const timer = window.setInterval(() => {
      clockRef.current = Date.now();
      setNowForTraffic(Date.now());
    }, 60000);
    return () => window.clearInterval(timer);
  }, [clockMs]);

  // Waze for Cities jam lines: fetched once on mount, refreshed every two minutes,
  // and never allowed to surface a console error when the feed is missing.
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    const load = async () => {
      try {
        const response = await fetch("/api/traffic/waze", {
          signal: controller.signal,
          headers: { accept: "application/json" },
          cache: "no-store",
        });
        if (!response.ok) throw new Error("waze feed unavailable");
        const parsed = parseWazeTrafficResponse(await response.json());
        if (!parsed) throw new Error("waze feed payload invalid");
        if (cancelled) return;
        setWaze(parsed);
        setWazeFailed(false);
      } catch {
        if (cancelled || controller.signal.aborted) return;
        setWazeFailed(true);
      }
    };

    void load();
    const timer = window.setInterval(() => {
      void load();
    }, WAZE_REFRESH_MS);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(timer);
    };
  }, []);

  const legendRows = useMemo(() => trafficLegendRows({ tomtomActive }), [tomtomActive]);

  const items = useMemo<MarkerItem[]>(() => {
    const fromReports: MarkerItem[] = reports.map((report) => ({
      id: report.id,
      kind: "manual",
      type: report.type,
      lat: report.lat,
      lng: report.lng,
      severity: report.severity,
      label: `${report.locationName}: ${report.description}`,
      sourceLabel: "Komunitas",
    }));
    const fromAlerts: MarkerItem[] = autoAlerts.map((alert) => ({
      id: alert.id,
      kind: "auto",
      type: alert.type,
      lat: alert.lat,
      lng: alert.lng,
      severity: alert.severity,
      label: alert.description,
      sourceLabel: displaySourceLabel(alert.source, alert.sourceLabel),
    }));
    return [...fromReports, ...fromAlerts];
  }, [reports, autoAlerts]);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // Create the MapLibre map once on mount; the runtime is dynamically imported
  // so server rendering never touches WebGL/browser globals.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    let map: MapLibreMap | null = null;
    let timer = 0;
    let styleLoaded = false;

    const fail = () => {
      if (cancelled) return;
      window.clearTimeout(timer);
      markersRef.current.forEach((entry) => entry.marker.remove());
      markersRef.current.clear();
      vehiclesRef.current.forEach((entry) => entry.marker.remove());
      vehiclesRef.current.clear();
      if (map) {
        if (mapRef.current === map) mapRef.current = null;
        try {
          map.remove();
        } catch {
          // map may already be removed mid-teardown
        }
        map = null;
      }
      setStatus("failed");
    };

    void (async () => {
      try {
        const maplibregl = await import("maplibre-gl");
        if (cancelled) return;
        maplibreRef.current = maplibregl;
        // Bundlers cannot infer MapLibre's co-located worker URL; point it at the public copy.
        maplibregl.setWorkerUrl(MAPLIBRE_WORKER_URL);
        const compactView = container.clientWidth <= 640;
        const created = new maplibregl.Map({
          container,
          style: SOFT_MAP_STYLE_URL,
          center: compactView ? [106.827, -6.21] : DEFAULT_CENTER,
          zoom: compactView ? 11.3 : DEFAULT_ZOOM,
          pitch: 0,
          bearing: 0,
          minZoom: 8,
          maxZoom: 17,
          maxPitch: 65,
          attributionControl: false,
        });
        map = created;
        mapRef.current = created;
        created.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");
        created.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-left");
        created.on("load", () => {
          if (cancelled) return;
          styleLoaded = true;
          window.clearTimeout(timer);
          installSoftLayers(
            created,
            layersRef.current,
            clockRef.current,
            tomtomActiveRef.current,
            transitLinesRef.current,
          );
          trafficSigRef.current = trafficSignature(clockRef.current);
          setStatus("ready");
        });
        created.on("error", (event) => {
          if (process.env.NODE_ENV !== "production") {
            console.warn("[LiveMonitor] MapLibre error:", event?.error ?? event);
          }
          if (cancelled) return;
          if (!styleLoaded) fail();
        });
        timer = window.setTimeout(() => {
          if (!cancelled && !styleLoaded) fail();
        }, LOAD_TIMEOUT_MS);
      } catch (error) {
        if (process.env.NODE_ENV !== "production") {
          console.warn("[LiveMonitor] MapLibre failed to start:", error);
        }
        fail();
      }
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      markersRef.current.forEach((entry) => entry.marker.remove());
      markersRef.current.clear();
      vehiclesRef.current.forEach((entry) => entry.marker.remove());
      vehiclesRef.current.clear();
      const current = mapRef.current;
      if (current) {
        mapRef.current = null;
        try {
          current.remove();
        } catch {
          // already removed
        }
      }
      maplibreRef.current = null;
    };
  }, []);

  // Keep network layer visibility and traffic colours in sync with props/clock.
  useEffect(() => {
    if (status !== "ready") return;
    const map = mapRef.current;
    if (!map) return;
    try {
      ensureTomtomLayer(map, tomtomActive);
      setLayerVisibility(map, layers, tomtomActive);
      const signature = trafficSignature(nowForTraffic);
      if (signature !== trafficSigRef.current) {
        trafficSigRef.current = signature;
        const source = map.getSource(SOURCE_TRAFFIC) as GeoJSONSource | undefined;
        source?.setData(trafficCollection(nowForTraffic));
      }
    } catch {
      // style not ready or map tearing down
    }
  }, [status, layers, nowForTraffic, tomtomActive]);

  // Push transit lines into the map sources once /api/softmap/network answers.
  useEffect(() => {
    if (status !== "ready") return;
    const map = mapRef.current;
    if (!map) return;
    try {
      (map.getSource(SOURCE_BUS) as GeoJSONSource | undefined)?.setData(
        transitCollection("bus", transitLines),
      );
      (map.getSource(SOURCE_RAIL) as GeoJSONSource | undefined)?.setData(
        transitCollection("rail", transitLines),
      );
      (map.getSource(SOURCE_STATIONS) as GeoJSONSource | undefined)?.setData(
        stationCollection(transitLines),
      );
    } catch {
      // style not ready or map tearing down
    }
  }, [status, transitLines]);

  // Push the latest Waze jam lines into the geojson source whenever the feed answers.
  useEffect(() => {
    if (status !== "ready") return;
    const map = mapRef.current;
    if (!map) return;
    try {
      const source = map.getSource(SOURCE_WAZE) as GeoJSONSource | undefined;
      source?.setData(wazeJamCollection(waze?.jams ?? []));
    } catch {
      // style not ready or map tearing down
    }
  }, [status, waze]);

  // Push affected road segments so jams read as coloured roads, not only badges.
  useEffect(() => {
    if (status !== "ready") return;
    const map = mapRef.current;
    if (!map) return;
    try {
      const source = map.getSource(SOURCE_INCIDENT_SEGMENTS) as GeoJSONSource | undefined;
      source?.setData(incidentSegmentCollection(autoAlerts));
    } catch {
      // style not ready or map tearing down
    }
  }, [status, autoAlerts]);

  // Sync incident markers with the filtered incident list; new markers pop in with Anime.js.
  useEffect(() => {
    if (status !== "ready") return;
    const map = mapRef.current;
    const maplibre = maplibreRef.current;
    if (!map || !maplibre) return;

    const currentIds = new Set(items.map((item) => item.id));
    for (const [id, entry] of markersRef.current) {
      if (!currentIds.has(id)) {
        entry.marker.remove();
        markersRef.current.delete(id);
      }
    }

    const addedBadges: HTMLElement[] = [];
    for (const item of items) {
      const existing = markersRef.current.get(item.id);
      if (existing) {
        const selected = item.id === selectedIdRef.current;
        existing.element.setAttribute("aria-pressed", selected ? "true" : "false");
        existing.element.style.zIndex = selected ? "9" : "3";
        existing.element.dataset.severity = item.severity;
        existing.element.setAttribute("aria-label", `${item.sourceLabel} · ${item.label}`);
        continue;
      }

      const element = document.createElement("button");
      element.type = "button";
      element.className = "rk-soft-incident maplibregl-marker";
      element.dataset.testid = "monitor-marker";
      element.dataset.id = item.id;
      element.dataset.kind = item.kind;
      element.dataset.type = item.type;
      element.dataset.severity = item.severity;
      element.dataset.source = item.sourceLabel;
      element.style.zIndex = item.id === selectedIdRef.current ? "9" : "3";
      // MapLibre positions the marker element itself; keep its absolute placement intact.
      element.style.position = "absolute";
      element.style.top = "0";
      element.style.left = "0";
      element.setAttribute("aria-label", `${item.sourceLabel} · ${item.label}`);
      element.setAttribute("aria-pressed", item.id === selectedIdRef.current ? "true" : "false");
      element.style.setProperty("--rk-soft-ring", softSeverityRing(item.severity));
      element.innerHTML = softIncidentBadgeHtml(item.type, item.severity);
      element.addEventListener("click", () => onSelectRef.current(item.id));

      const marker = new maplibre.Marker({ element, anchor: "center" })
        .setLngLat([item.lng, item.lat])
        .addTo(map);
      const badge = element.querySelector<HTMLElement>(".rk-soft-badge");
      markersRef.current.set(item.id, { marker, element, badge });
      if (badge) addedBadges.push(badge);
    }

    if (addedBadges.length > 0 && !prefersReducedMotion()) {
      const animation = animate(addedBadges, {
        scale: [0, 1],
        opacity: [0, 1],
        duration: 480,
        delay: stagger(40, { start: 30 }),
        ease: "outBack(1.5)",
      });
      return () => {
        animation.pause();
      };
    }
    return undefined;
  }, [status, items]);

  // Reflect incident selection on marker buttons and gently pulse the selected sign.
  useEffect(() => {
    if (status !== "ready") return;
    const animations: Array<{ pause: () => void }> = [];
    for (const [id, entry] of markersRef.current) {
      const selected = id === selectedId;
      entry.element.setAttribute("aria-pressed", selected ? "true" : "false");
      entry.element.style.zIndex = selected ? "9" : "3";
      if (selected && entry.badge && !prefersReducedMotion()) {
        animations.push(
          animate(entry.badge, {
            scale: [1, 1.16, 1],
            duration: 520,
            ease: "outQuad",
          }),
        );
      }
    }
    return () => {
      animations.forEach((animation) => animation.pause());
    };
  }, [selectedId, status]);

  const syncVehicles = useCallback(() => {
    const map = mapRef.current;
    const maplibre = maplibreRef.current;
    if (!map || !maplibre) return;

    const snapshots = vehicleSnapshotsRef.current.filter((snapshot) =>
      vehicleVisibleFor(snapshot, layersRef.current),
    );
    const wanted = new Set(snapshots.map((snapshot) => snapshot.id));
    for (const [id, entry] of vehiclesRef.current) {
      if (!wanted.has(id)) {
        entry.marker.remove();
        vehiclesRef.current.delete(id);
      }
    }

    const addedBadges: HTMLElement[] = [];
    for (const snapshot of snapshots) {
      const label = `${snapshot.label}, ${snapshot.percent} persen perjalanan, ${snapshot.statusLabel}`;
      const existing = vehiclesRef.current.get(snapshot.id);
      if (existing) {
        try {
          existing.marker.setLngLat([snapshot.lng, snapshot.lat]);
          existing.element.setAttribute("aria-label", label);
          if (snapshot.color !== existing.lastColor || snapshot.tint !== existing.lastTint) {
            existing.lastColor = snapshot.color;
            existing.lastTint = snapshot.tint;
            if (existing.badge && snapshot.id !== selectedVehicleIdRef.current) {
              paintVehicleBadgeVars(existing.badge, snapshot.color, snapshot.tint);
            }
          }
        } catch {
          // marker removed mid-update
        }
        continue;
      }

      const selected = snapshot.id === selectedVehicleIdRef.current;
      const element = document.createElement("button");
      element.type = "button";
      element.className = "rk-soft-vehicle maplibregl-marker";
      element.dataset.testid = "softmap-vehicle";
      element.dataset.id = snapshot.id;
      element.dataset.lineId = snapshot.lineId;
      element.dataset.group = snapshot.group;
      element.dataset.kind = snapshot.kind;
      element.style.zIndex = selected ? "12" : "2";
      element.style.position = "absolute";
      element.style.top = "0";
      element.style.left = "0";
      element.setAttribute("aria-pressed", selected ? "true" : "false");
      element.setAttribute("aria-label", label);
      element.innerHTML = softVehicleBadgeHtml(snapshot.kind, snapshot.color, snapshot.tint);
      element.addEventListener("click", () => onSelectVehicleRef.current?.(snapshot.id));

      const marker = new maplibre.Marker({ element, anchor: "center" })
        .setLngLat([snapshot.lng, snapshot.lat])
        .addTo(map);
      const badge = element.querySelector<HTMLElement>(".rk-soft-badge");
      if (badge && selected) paintSelectedVehicleBadgeVars(badge);
      vehiclesRef.current.set(snapshot.id, {
        marker,
        element,
        badge,
        lastColor: snapshot.color,
        lastTint: snapshot.tint,
      });
      if (badge) addedBadges.push(badge);
    }

    if (addedBadges.length > 0 && !prefersReducedMotion()) {
      animate(addedBadges, {
        scale: [0, 1],
        opacity: [0, 1],
        duration: 420,
        delay: stagger(18, { start: 20 }),
        ease: "outBack(1.4)",
      });
    }
  }, []);

  // Reconcile DOM markers with the vehicles returned for the current minute.
  useEffect(() => {
    if (status !== "ready") return;
    syncVehicles();
  }, [status, layers, vehicles, syncVehicles]);

  // Reflect vehicle selection on marker buttons with a distinct coral ring and size boost.
  useEffect(() => {
    if (status !== "ready") return;
    for (const [id, entry] of vehiclesRef.current) {
      const selected = id === selectedVehicleId;
      entry.element.setAttribute("aria-pressed", selected ? "true" : "false");
      entry.element.style.zIndex = selected ? "12" : "2";
      if (entry.badge) {
        if (selected) paintSelectedVehicleBadgeVars(entry.badge);
        else paintVehicleBadgeVars(entry.badge, entry.lastColor, entry.lastTint);
      }
    }
  }, [selectedVehicleId, status]);

  // Redraw the highlighted line, its stations, and dim the base network so it stands out.
  useEffect(() => {
    if (status !== "ready") return;
    const map = mapRef.current;
    if (!map) return;
    setSelectedTransitData(map, selectedLine);
  }, [selectedLine, status]);

  // Fit the highlighted line into the visible map area, reserving room for the sheet/panel.
  useEffect(() => {
    if (status !== "ready") return undefined;
    const map = mapRef.current;
    const maplibre = maplibreRef.current;
    if (!map || !maplibre) return undefined;
    if (!selectedLine) {
      flownLineRef.current = null;
      return undefined;
    }
    if (flownLineRef.current === selectedLine.id) return undefined;
    flownLineRef.current = selectedLine.id;
    const bounds = new maplibre.LngLatBounds();
    for (const point of selectedLine.path) bounds.extend([point.lng, point.lat]);
    for (const station of selectedLine.stations) bounds.extend([station.lng, station.lat]);
    if (bounds.isEmpty()) return undefined;
    const desktop = typeof window !== "undefined" && window.innerWidth >= 1024;
    try {
      map.fitBounds(bounds, {
        padding: desktop
          ? { top: 136, bottom: 48, left: 64, right: 456 }
          : { top: 150, bottom: 128, left: 40, right: 64 },
        maxZoom: 14.2,
        duration: prefersReducedMotion() ? 0 : 800,
        essential: true,
      });
    } catch {
      // map may still be settling after load
    }
    return undefined;
  }, [selectedLine, status]);

  useEffect(() => {
    if (!onSelectVehicle) return undefined;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") onSelectVehicleRef.current?.(null);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onSelectVehicle]);

  // Center the map on the selected incident when it changes (marker tap or card tap).
  useEffect(() => {
    if (status !== "ready") return undefined;
    if (!selectedId) {
      flownIncidentRef.current = null;
      return undefined;
    }
    if (flownIncidentRef.current === selectedId) return undefined;
    flownIncidentRef.current = selectedId;
    const target = itemsRef.current.find((item) => item.id === selectedId);
    const map = mapRef.current;
    if (!target || !map) return undefined;
    try {
      map.easeTo({
        center: [target.lng, target.lat],
        zoom: Math.max(map.getZoom(), 11.5),
        duration: prefersReducedMotion() ? 0 : 650,
        essential: true,
      });
    } catch {
      // map may still be settling after load
    }
    return undefined;
  }, [selectedId, status]);

  // Center the map on the selected vehicle (rail card tap or marker tap).
  useEffect(() => {
    if (status !== "ready") return undefined;
    if (!selectedVehicleId) {
      flownVehicleRef.current = null;
      return undefined;
    }
    if (flownVehicleRef.current === selectedVehicleId) return undefined;
    const snapshot =
      vehicleSnapshotsRef.current.find((vehicle) => vehicle.id === selectedVehicleId) ?? null;
    const map = mapRef.current;
    if (!snapshot || !map) return undefined;
    flownVehicleRef.current = selectedVehicleId;
    const desktop = typeof window !== "undefined" && window.innerWidth >= 1024;
    try {
      map.easeTo({
        center: [snapshot.lng, snapshot.lat],
        zoom: Math.max(map.getZoom(), 14.2),
        padding: desktop
          ? { top: 0, bottom: 0, left: 0, right: 424 }
          : { top: 0, bottom: 96, left: 0, right: 0 },
        duration: prefersReducedMotion() ? 0 : 700,
        essential: true,
      });
    } catch {
      // map may still be settling after load
    }
    return undefined;
  }, [selectedVehicleId, status, vehicles]);

  const toggle3d = () => {
    const next = !is3d;
    setIs3d(next);
    const map = mapRef.current;
    if (map) {
      map.easeTo({
        pitch: next ? PITCH_3D : 0,
        bearing: next ? BEARING_3D : 0,
        duration: prefersReducedMotion() ? 0 : 800,
        essential: true,
      });
    }
  };

  if (status === "failed") {
    return (
      <MonitorSchematicMap
        reports={reports}
        autoAlerts={autoAlerts}
        selectedId={selectedId}
        onSelect={onSelect}
        mode="unavailable"
        layers={layers}
        selectedVehicleId={selectedVehicleId}
        onSelectVehicle={onSelectVehicle}
        selectedLine={selectedLine}
        transitLines={transitLines}
        vehicleSnapshots={vehicles}
      />
    );
  }

  return (
    <div
      data-testid="monitor-maplibre-map"
      data-status={status}
      className="absolute inset-0 overflow-hidden bg-[#F4EFE4] font-sans text-[#12211B]"
    >
      <div ref={containerRef} className="h-full w-full" />

      <button
        type="button"
        data-testid="monitor-map-3d-toggle"
        aria-pressed={is3d}
        aria-label={is3d ? "Matikan tampilan 3D" : "Aktifkan tampilan 3D"}
        disabled={status !== "ready"}
        onClick={toggle3d}
        className="absolute right-[calc(var(--rk-panel-space)+12px)] top-[calc(var(--rk-map-top)+8px)] z-20 inline-flex h-11 items-center gap-1.5 rounded-full border border-line bg-card px-3.5 text-[12px] font-bold text-ink shadow-soft transition-colors duration-150 hover:bg-sand disabled:cursor-not-allowed disabled:opacity-70"
      >
        <span
          aria-hidden="true"
          className={`size-1.5 rounded-full ${is3d ? "bg-coral" : "bg-[#9AA69F]"}`}
        />
        {is3d ? "Tampilan 3D aktif" : "Tampilan 2D"}
      </button>

      {status === "loading" ? (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#F4EFE4]">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#E4DDD1]/80 bg-[#FFFDF9]/[0.94] px-3.5 py-2 text-[11.5px] font-semibold tracking-[-0.01em] text-[#12211B] shadow-[0_12px_30px_-16px_rgba(18,33,27,0.55)] backdrop-blur-md">
            <LoaderCircle
              className="h-3.5 w-3.5 text-[#F26B3A] motion-safe:animate-spin"
              aria-hidden="true"
            />
            Memuat peta halus…
          </span>
        </div>
      ) : null}

      <div
        data-testid="monitor-traffic-legend"
        className="pointer-events-none absolute left-3 top-[calc(var(--rk-map-top)+8px)] z-20 flex w-max max-w-[min(220px,calc(100%_-_172px))] flex-col gap-1 rounded-[14px] border border-line bg-card px-2.5 py-1.5 text-[10px] font-semibold leading-[1.25] text-ink/75 shadow-soft"
      >
        {legendRows.map((row) => (
          <p
            key={row.key}
            data-testid={`monitor-legend-${row.key}`}
            data-live={row.live ? "true" : "false"}
            className="flex items-start gap-1.5"
          >
            <span className="mt-[3px] flex shrink-0 items-center gap-[1px]" aria-hidden="true">
              {row.colors.length > 0 ? (
                row.colors.map((color) => (
                  <span
                    key={color}
                    className="h-1.5 w-2 rounded-[1px]"
                    style={{ backgroundColor: color }}
                  />
                ))
              ) : (
                <span className="size-1.5 rounded-full bg-[#9AA69F]" />
              )}
            </span>
            <span className="min-w-0">{row.label}</span>
          </p>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Style layer installation                                                  */
/* -------------------------------------------------------------------------- */

function firstSymbolLayerId(map: MapLibreMap): string | undefined {
  try {
    const layers = map.getStyle()?.layers ?? [];
    return layers.find((layer) => layer.type === "symbol")?.id;
  } catch {
    return undefined;
  }
}

function tomtomTileUrlTemplate(): string {
  return `${window.location.origin}/api/traffic/tomtom/{z}/{x}/{y}`;
}

/** Adds the proxied TomTom flow raster under our overlays only while the feed is active. */
function ensureTomtomLayer(map: MapLibreMap, active: boolean): void {
  if (!active) return;
  if (!map.getSource(SOURCE_TOMTOM)) {
    map.addSource(SOURCE_TOMTOM, {
      type: "raster",
      tiles: [tomtomTileUrlTemplate()],
      tileSize: 256,
      minzoom: 0,
      maxzoom: 22,
      attribution: "© TomTom",
    });
  }
  if (!map.getLayer(LAYER_TOMTOM)) {
    const beforeId = map.getLayer("soft-traffic-casing")
      ? "soft-traffic-casing"
      : firstSymbolLayerId(map);
    map.addLayer(
      {
        id: LAYER_TOMTOM,
        type: "raster",
        source: SOURCE_TOMTOM,
        paint: { "raster-opacity": 0.85 },
      },
      beforeId,
    );
  }
}

function installSoftLayers(
  map: MapLibreMap,
  layers: SoftLayerVisibility,
  nowMs: number,
  tomtomActive: boolean = false,
  transitLines: readonly SoftTransitLine[] = [],
): void {
  const beforeId = firstSymbolLayerId(map);
  if (!map.getSource(SOURCE_TRAFFIC)) {
    map.addSource(SOURCE_TRAFFIC, { type: "geojson", data: trafficCollection(nowMs) });
  }
  if (!map.getSource(SOURCE_WAZE)) {
    map.addSource(SOURCE_WAZE, { type: "geojson", data: wazeJamCollection([]) });
  }
  if (!map.getSource(SOURCE_INCIDENT_SEGMENTS)) {
    map.addSource(SOURCE_INCIDENT_SEGMENTS, {
      type: "geojson",
      data: incidentSegmentCollection([]),
    });
  }
  if (!map.getSource(SOURCE_BUS)) {
    map.addSource(SOURCE_BUS, { type: "geojson", data: transitCollection("bus", transitLines) });
  }
  if (!map.getSource(SOURCE_RAIL)) {
    map.addSource(SOURCE_RAIL, { type: "geojson", data: transitCollection("rail", transitLines) });
  }
  if (!map.getSource(SOURCE_STATIONS)) {
    map.addSource(SOURCE_STATIONS, { type: "geojson", data: stationCollection(transitLines) });
  }
  if (!map.getSource(SOURCE_SELECTED_LINE)) {
    map.addSource(SOURCE_SELECTED_LINE, {
      type: "geojson",
      data: selectedLineCollection(null),
    });
  }
  if (!map.getSource(SOURCE_SELECTED_STATIONS)) {
    map.addSource(SOURCE_SELECTED_STATIONS, {
      type: "geojson",
      data: selectedLineStationCollection(null),
    });
  }

  const addLayer = (layer: Parameters<MapLibreMap["addLayer"]>[0]) => {
    if (map.getLayer(layer.id)) return;
    map.addLayer(layer, beforeId);
  };

  addLayer({
    id: "soft-traffic-casing",
    type: "line",
    source: SOURCE_TRAFFIC,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#FFFDF9",
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 3.2, 12, 5.8, 16, 9],
      "line-opacity": 0.85,
    },
  });
  addLayer({
    id: "soft-traffic-line",
    type: "line",
    source: SOURCE_TRAFFIC,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["get", "color"],
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 2, 12, 3.8, 16, 6.2],
      "line-opacity": 0.95,
    },
  });
  addLayer({
    id: "soft-waze-jam-casing",
    type: "line",
    source: SOURCE_WAZE,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#2A1D17",
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 4.2, 12, 7, 16, 11],
      "line-opacity": 0.55,
    },
  });
  addLayer({
    id: "soft-waze-jam-line",
    type: "line",
    source: SOURCE_WAZE,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["get", "color"],
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 2.4, 12, 4.6, 16, 7.6],
      "line-opacity": 0.96,
    },
  });
  addLayer({
    id: "soft-incident-segment-casing",
    type: "line",
    source: SOURCE_INCIDENT_SEGMENTS,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#FFFDF9",
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 5.4, 12, 8.4, 16, 13],
      "line-opacity": 0.9,
    },
  });
  addLayer({
    id: "soft-incident-segment",
    type: "line",
    source: SOURCE_INCIDENT_SEGMENTS,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["get", "color"],
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 3.2, 12, 5.4, 16, 8.6],
      "line-opacity": 0.96,
    },
  });
  addLayer({
    id: "soft-bus-casing",
    type: "line",
    source: SOURCE_BUS,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#FFFDF9",
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 2.2, 12, 4.2, 16, 7.2],
      "line-opacity": 0.8,
    },
  });
  addLayer({
    id: "soft-bus-line",
    type: "line",
    source: SOURCE_BUS,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["get", "color"],
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1.3, 12, 2.6, 16, 4.6],
      "line-dasharray": [0.7, 1.5],
      "line-opacity": 0.95,
    },
  });
  addLayer({
    id: "soft-rail-casing",
    type: "line",
    source: SOURCE_RAIL,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#FFFDF9",
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 3, 12, 5.2, 16, 8.2],
      "line-opacity": 0.9,
    },
  });
  addLayer({
    id: "soft-rail-line",
    type: "line",
    source: SOURCE_RAIL,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["get", "color"],
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1.9, 12, 3.5, 16, 5.6],
      "line-opacity": 0.95,
    },
  });
  addLayer({
    id: "soft-rail-stations",
    type: "circle",
    source: SOURCE_STATIONS,
    minzoom: 9,
    paint: {
      "circle-color": ["get", "color"],
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 2, 13, 3.2, 16, 4.4],
      "circle-stroke-color": "#FFFDF9",
      "circle-stroke-width": 1.4,
      "circle-opacity": 0.95,
    },
  });
  addLayer({
    id: "soft-selected-line-glow",
    type: "line",
    source: SOURCE_SELECTED_LINE,
    layout: { "line-cap": "round", "line-join": "round", visibility: "none" },
    paint: {
      "line-color": SELECTED_LINE_GLOW,
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 12, 12, 20, 16, 30],
      "line-opacity": 0.55,
      "line-blur": 3,
    },
  });
  addLayer({
    id: "soft-selected-line-casing",
    type: "line",
    source: SOURCE_SELECTED_LINE,
    layout: { "line-cap": "round", "line-join": "round", visibility: "none" },
    paint: {
      "line-color": SELECTED_LINE_INK,
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 6.6, 12, 10.4, 16, 15],
      "line-opacity": 0.94,
    },
  });
  addLayer({
    id: "soft-selected-line-core",
    type: "line",
    source: SOURCE_SELECTED_LINE,
    layout: { "line-cap": "round", "line-join": "round", visibility: "none" },
    paint: {
      "line-color": SELECTED_LINE_ACCENT,
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 3.8, 12, 6.4, 16, 9.4],
      "line-opacity": 1,
    },
  });
  addLayer({
    id: "soft-selected-line-dash",
    type: "line",
    source: SOURCE_SELECTED_LINE,
    layout: { "line-cap": "round", "line-join": "round", visibility: "none" },
    paint: {
      "line-color": SELECTED_LINE_BONE,
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1.1, 12, 1.6, 16, 2.2],
      "line-dasharray": [0.9, 2.4],
      "line-opacity": 0.95,
    },
  });
  addLayer({
    id: "soft-selected-line-stations",
    type: "circle",
    source: SOURCE_SELECTED_STATIONS,
    layout: { visibility: "none" },
    paint: {
      "circle-color": SELECTED_LINE_BONE,
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 3.4, 13, 5.2, 16, 7.2],
      "circle-stroke-color": SELECTED_LINE_ACCENT,
      "circle-stroke-width": 2.2,
      "circle-opacity": 1,
    },
  });

  ensureTomtomLayer(map, tomtomActive);
  setLayerVisibility(map, layers, tomtomActive);
}

function setLayerVisibility(
  map: MapLibreMap,
  layers: SoftLayerVisibility,
  tomtomActive: boolean = false,
): void {
  const set = (id: string, visible: boolean) => {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
  };
  set("soft-traffic-casing", layers.traffic && !tomtomActive);
  set("soft-traffic-line", layers.traffic && !tomtomActive);
  set("soft-waze-jam-casing", layers.traffic);
  set("soft-waze-jam-line", layers.traffic);
  set("soft-incident-segment-casing", layers.traffic);
  set("soft-incident-segment", layers.traffic);
  set(LAYER_TOMTOM, layers.traffic && tomtomActive);
  set("soft-bus-casing", layers.bus);
  set("soft-bus-line", layers.bus);
  set("soft-rail-casing", layers.rail);
  set("soft-rail-line", layers.rail);
  set("soft-rail-stations", layers.rail);
}
