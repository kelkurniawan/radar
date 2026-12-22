"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { GeoJSONSource, Map as MapLibreMap, Marker as MapLibreMarker } from "maplibre-gl";
import type { FeatureCollection, LineString } from "geojson";
import "maplibre-gl/dist/maplibre-gl.css";
import { LoaderCircle } from "lucide-react";
import type { CommuterLocation, LatLng, RouteOption } from "@/types/commute";
import type { WazeJam, WazeTrafficResponse } from "@/types/traffic";
import { formatDuration, formatRupiah } from "@/lib/format";
import { FallbackMap } from "./FallbackMap";
import {
  MapAttribution,
  MapLegend,
  RouteSummaryCard,
  WazeLink,
  WazeTrafficChip,
  WazeTrafficLegend,
} from "./MapOverlays";
import {
  computeFitPadding,
  groupRouteOptions,
  pointAtFraction,
  resolveBadgePositions,
  type FitPadding,
} from "./mapGeometry";

export const ROUTE_MAP_STYLE_URL = "/map/soft-style.json";
export const ROUTE_MAP_WORKER_URL = "/maplibre-gl-worker.mjs";

const LOAD_TIMEOUT_MS = 10000;
const SOURCE_SHADOW = "route-shadow";
const SOURCE_SELECTED = "route-selected";
const SOURCE_JAMS = "waze-jams";
const MAX_FIT_ZOOM = 16.5;
const TRAFFIC_REFRESH_MS = 120_000;
const TRAFFIC_ENDPOINT = "/api/traffic/waze";
const BADGE_FRACTIONS = [0.5, 0.4, 0.6, 0.3, 0.7, 0.22, 0.78];
/** Upper bound used for overlap resolution; the rendered badge sizes to content. */
const BADGE_WIDTH = 150;
const BADGE_HEIGHT = 28;
const BADGE_GAP = 8;

type MapStatus = "loading" | "ready" | "failed";

type ShadowFeature = FeatureCollection<LineString, { groupIndex: number; groupId: string }>;
type SelectedFeature = FeatureCollection<LineString, { id: string }>;
type JamFeature = FeatureCollection<LineString, { level: number }>;

interface BadgeView {
  groupIndex: number;
  id: string;
  x: number;
  y: number;
  option: RouteOption;
  memberCount: number;
  selected: boolean;
}

export interface RouteMapLibreProps {
  origin: CommuterLocation;
  destination: CommuterLocation;
  options: readonly RouteOption[];
  route: RouteOption | null;
  onSelectRoute?: (id: string) => void;
}

function lineFeature<P extends Record<string, unknown>>(properties: P, path: readonly LatLng[]) {
  return {
    type: "Feature" as const,
    properties,
    geometry: {
      type: "LineString" as const,
      coordinates: path.map((point) => [point.lng, point.lat]),
    },
  };
}

function toSelectedCollection(options: readonly RouteOption[]): SelectedFeature {
  return {
    type: "FeatureCollection",
    features: options
      .filter((option) => option.path.length >= 2)
      .map((option) => lineFeature({ id: option.id }, option.path)),
  };
}

function toJamCollection(jams: readonly WazeJam[]): JamFeature {
  return {
    type: "FeatureCollection",
    features: jams
      .filter((jam) => jam.line.length >= 2)
      .map((jam) => lineFeature({ level: jam.level }, jam.line.map(([lng, lat]) => ({ lng, lat })))),
  };
}

function boundsFor(points: ReadonlyArray<{ lat: number; lng: number }>): [number, number, number, number] | null {
  if (points.length === 0) return null;
  let minLng = Number.POSITIVE_INFINITY;
  let maxLng = Number.NEGATIVE_INFINITY;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) continue;
    minLng = Math.min(minLng, point.lng);
    maxLng = Math.max(maxLng, point.lng);
    minLat = Math.min(minLat, point.lat);
    maxLat = Math.max(maxLat, point.lat);
  }
  if (!Number.isFinite(minLng) || !Number.isFinite(minLat)) return null;
  return [minLng, minLat, maxLng, maxLat];
}

function firstSymbolLayerId(map: MapLibreMap): string | undefined {
  try {
    return map.getStyle()?.layers?.find((layer) => layer.type === "symbol")?.id;
  } catch {
    return undefined;
  }
}

function installRouteLayers(map: MapLibreMap): void {
  const beforeId = firstSymbolLayerId(map);
  const empty: FeatureCollection<LineString> = { type: "FeatureCollection", features: [] };
  if (!map.getSource(SOURCE_JAMS)) {
    map.addSource(SOURCE_JAMS, { type: "geojson", data: empty });
  }
  if (!map.getSource(SOURCE_SHADOW)) {
    map.addSource(SOURCE_SHADOW, { type: "geojson", data: empty });
  }
  if (!map.getSource(SOURCE_SELECTED)) {
    map.addSource(SOURCE_SELECTED, { type: "geojson", data: empty });
  }

  const add = (layer: Parameters<MapLibreMap["addLayer"]>[0]) => {
    if (map.getLayer(layer.id)) return;
    map.addLayer(layer, beforeId);
  };

  add({
    id: "waze-jam-casing",
    type: "line",
    source: SOURCE_JAMS,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#12211B",
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 5, 12, 8, 16, 11],
      "line-opacity": 0.55,
    },
  });
  add({
    id: "waze-jam-line",
    type: "line",
    source: SOURCE_JAMS,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": [
        "match",
        ["get", "level"],
        1,
        "#F6C445",
        2,
        "#F59E2B",
        3,
        "#F26B3A",
        4,
        "#E0312D",
        5,
        "#A3151A",
        "#F6C445",
      ],
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 2.6, 12, 4.4, 16, 6.4],
      "line-opacity": 0.95,
    },
  });
  add({
    id: "route-shadow-glow",
    type: "line",
    source: SOURCE_SHADOW,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#153F35",
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 12, 12, 18, 16, 26],
      "line-opacity": 0.18,
      "line-blur": 3,
    },
  });
  add({
    id: "route-shadow-casing",
    type: "line",
    source: SOURCE_SHADOW,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#FFFDF9",
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 4.6, 12, 6.6, 16, 9],
      "line-opacity": 0.9,
    },
  });
  add({
    id: "route-shadow-core",
    type: "line",
    source: SOURCE_SHADOW,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#153F35",
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 2.6, 12, 4, 16, 6],
      "line-opacity": 0.85,
    },
  });
  add({
    id: "route-shadow-hit",
    type: "line",
    source: SOURCE_SHADOW,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#000000", "line-width": 28, "line-opacity": 0.01 },
  });
  add({
    id: "route-selected-glow",
    type: "line",
    source: SOURCE_SELECTED,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#FFB38A",
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 11, 12, 19, 16, 28],
      "line-opacity": 0.5,
      "line-blur": 3.5,
    },
  });
  add({
    id: "route-selected-casing",
    type: "line",
    source: SOURCE_SELECTED,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#0B0F0D",
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 6.4, 12, 10, 16, 14.5],
      "line-opacity": 0.94,
    },
  });
  add({
    id: "route-selected-line",
    type: "line",
    source: SOURCE_SELECTED,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#F26B3A",
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 3.8, 12, 6, 16, 8.8],
      "line-opacity": 1,
    },
  });
  add({
    id: "route-selected-dash",
    type: "line",
    source: SOURCE_SELECTED,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#FFFDF9",
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1, 12, 1.4, 16, 2],
      "line-opacity": 0.92,
      "line-dasharray": [0.7, 2.2],
    },
  });
}

function endpointElement(kind: "origin" | "destination", name: string): HTMLDivElement {
  const element = document.createElement("div");
  element.className = "rk-route-endpoint maplibregl-marker";
  element.dataset.testid = kind === "origin" ? "route-map-origin" : "route-map-destination";
  element.setAttribute("aria-label", `${kind === "origin" ? "Asal" : "Tujuan"}: ${name}`);
  element.style.position = "absolute";
  element.style.top = "0";
  element.style.left = "0";
  element.style.zIndex = "5";
  element.style.pointerEvents = "none";
  element.innerHTML =
    kind === "origin"
      ? '<span style="display:block;width:22px;height:22px;border-radius:9999px;background:#153F35;border:4px solid #FFFDF9;box-shadow:0 6px 16px -6px rgba(18,33,27,0.7);"></span>'
      : '<span style="display:block;width:20px;height:20px;transform:rotate(45deg);border-radius:5px;background:#F26B3A;border:4px solid #FFFDF9;box-shadow:0 6px 16px -6px rgba(18,33,27,0.7);"></span>';
  return element;
}

/**
 * Soft-style MapLibre map for the route planner. Every group of nearly identical
 * options is drawn as one tappable shadow, the selected option is highlighted on
 * top, and Waze for Cities jam lines are drawn when the partner feed is
 * configured. Falls back to the schematic map when tiles or WebGL are unavailable.
 */
export function RouteMapLibre({
  origin,
  destination,
  options,
  route,
  onSelectRoute,
}: RouteMapLibreProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<{ origin: MapLibreMarker; destination: MapLibreMarker } | null>(null);
  const onSelectRef = useRef(onSelectRoute);
  const syncBadgesRef = useRef<() => void>(() => {});
  const selectGroupRef = useRef<(groupIndex: number) => void>(() => {});
  const [status, setStatus] = useState<MapStatus>("loading");
  const [traffic, setTraffic] = useState<WazeTrafficResponse | null>(null);
  const [trafficEnabled, setTrafficEnabled] = useState(true);
  const [badges, setBadges] = useState<BadgeView[]>([]);
  const [fitPadding, setFitPadding] = useState<FitPadding>(() => computeFitPadding(0, 0));

  useEffect(() => {
    onSelectRef.current = onSelectRoute;
  }, [onSelectRoute]);

  const groups = useMemo(() => groupRouteOptions(options), [options]);
  const trafficActive = traffic?.status === "active";
  const trafficVisible = Boolean(trafficActive && trafficEnabled);

  const shadowCollection = useMemo<ShadowFeature>(
    () => ({
      type: "FeatureCollection",
      features: groups
        .map((group, groupIndex) => ({ group, groupIndex }))
        .filter(({ group }) => (group.members[0]?.path.length ?? 0) >= 2)
        .map(({ group, groupIndex }) =>
          lineFeature({ groupIndex, groupId: group.id }, group.members[0].path),
        ),
    }),
    [groups],
  );
  const selectedCollection = useMemo(() => toSelectedCollection(route ? [route] : []), [route]);
  const jamCollection = useMemo(
    () => toJamCollection(trafficVisible ? (traffic?.jams ?? []) : []),
    [traffic, trafficVisible],
  );

  const fitBounds = useMemo(() => {
    const points = route && route.path.length >= 2 ? route.path : options.flatMap((option) => option.path);
    return boundsFor(points.length > 0 ? points : [origin, destination]);
  }, [route, options, origin, destination]);

  const selectedId = route?.id ?? null;

  const selectGroup = (groupIndex: number) => {
    const group = groups[groupIndex];
    if (!group || group.members.length === 0) return;
    const position = group.members.findIndex((member) => member.id === selectedId);
    const next = position >= 0 ? group.members[(position + 1) % group.members.length] : group.members[0];
    onSelectRef.current?.(next.id);
  };

  const currentIndex = selectedId ? options.findIndex((option) => option.id === selectedId) : -1;
  const canPrev = currentIndex > 0;
  const canNext = currentIndex < options.length - 1;
  const goPrev = () => {
    if (canPrev) onSelectRef.current?.(options[currentIndex - 1].id);
  };
  const goNext = () => {
    if (canNext) onSelectRef.current?.(options[currentIndex + 1].id);
  };

  useEffect(() => {
    selectGroupRef.current = selectGroup;
  });

  // Keep the badge projection in sync with the current groups and selection.
  useEffect(() => {
    syncBadgesRef.current = () => {
      const map = mapRef.current;
      if (!map || groups.length === 0) {
        setBadges((previous) => (previous.length === 0 ? previous : []));
        return;
      }
      const obstacles = [origin, destination].map((point) => map.project([point.lng, point.lat]));
      const candidates = groups
        .map((group) => ({
          group,
          positions: BADGE_FRACTIONS.map((fraction) => pointAtFraction(group.members[0].path, fraction))
            .filter((point): point is LatLng => point !== null)
            .map((point) => {
              const projected = map.project([point.lng, point.lat]);
              return { x: projected.x, y: projected.y };
            }),
        }))
        .filter((candidate) => candidate.positions.length > 0);
      const placed = resolveBadgePositions(
        candidates.map((candidate) => ({ id: candidate.group.id, positions: candidate.positions })),
        obstacles,
        { width: BADGE_WIDTH, height: BADGE_HEIGHT },
        BADGE_GAP,
      );
      setBadges(
        placed.map((position, index) => {
          const group = candidates[index].group;
          const option = group.members.find((member) => member.id === selectedId) ?? group.members[0];
          return {
            groupIndex: groups.indexOf(group),
            id: group.id,
            x: position.x,
            y: position.y,
            option,
            memberCount: group.members.length,
            selected: group.members.some((member) => member.id === selectedId),
          };
        }),
      );
    };
    syncBadgesRef.current();
  }, [groups, origin, destination, selectedId, status]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    let map: MapLibreMap | null = null;
    let timer = 0;
    let styleLoaded = false;
    let frame = 0;

    const fail = () => {
      if (cancelled) return;
      window.clearTimeout(timer);
      markersRef.current?.origin.remove();
      markersRef.current?.destination.remove();
      markersRef.current = null;
      if (map) {
        if (mapRef.current === map) mapRef.current = null;
        try {
          map.remove();
        } catch {
          // already removed
        }
        map = null;
      }
      setStatus("failed");
    };

    void (async () => {
      try {
        const maplibregl = await import("maplibre-gl");
        if (cancelled) return;
        maplibregl.setWorkerUrl(ROUTE_MAP_WORKER_URL);
        const created = new maplibregl.Map({
          container,
          style: ROUTE_MAP_STYLE_URL,
          center: [106.85, -6.3],
          zoom: 10,
          minZoom: 7,
          maxZoom: 18,
          attributionControl: false,
        });
        map = created;
        mapRef.current = created;
        created.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
        created.on("load", () => {
          if (cancelled) return;
          styleLoaded = true;
          window.clearTimeout(timer);
          installRouteLayers(created);
          const originMarker = new maplibregl.Marker({
            element: endpointElement("origin", origin.name),
            anchor: "center",
          })
            .setLngLat([origin.lng, origin.lat])
            .addTo(created);
          const destinationMarker = new maplibregl.Marker({
            element: endpointElement("destination", destination.name),
            anchor: "center",
          })
            .setLngLat([destination.lng, destination.lat])
            .addTo(created);
          markersRef.current = { origin: originMarker, destination: destinationMarker };
          created.on("click", "route-shadow-hit", (event) => {
            const groupIndex = event.features?.[0]?.properties?.groupIndex;
            if (typeof groupIndex === "number") selectGroupRef.current(groupIndex);
          });
          created.on("mouseenter", "route-shadow-hit", () => {
            created.getCanvas().style.cursor = "pointer";
          });
          created.on("mouseleave", "route-shadow-hit", () => {
            created.getCanvas().style.cursor = "";
          });
          created.on("move", () => {
            if (frame) return;
            frame = window.requestAnimationFrame(() => {
              frame = 0;
              syncBadgesRef.current();
            });
          });
          setStatus("ready");
        });
        created.on("error", (event) => {
          if (process.env.NODE_ENV !== "production") {
            console.warn("[RouteMap] MapLibre error:", event?.error ?? event);
          }
          if (cancelled) return;
          if (!styleLoaded) fail();
        });
        timer = window.setTimeout(() => {
          if (!cancelled && !styleLoaded) fail();
        }, LOAD_TIMEOUT_MS);
      } catch (error) {
        if (process.env.NODE_ENV !== "production") {
          console.warn("[RouteMap] MapLibre failed to start:", error);
        }
        fail();
      }
    })();

    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const next = computeFitPadding(rect.width, rect.height);
      setFitPadding((previous) =>
        previous.top === next.top &&
        previous.right === next.right &&
        previous.bottom === next.bottom &&
        previous.left === next.left
          ? previous
          : next,
      );
    });
    observer.observe(container);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (frame) window.cancelAnimationFrame(frame);
      observer.disconnect();
      markersRef.current?.origin.remove();
      markersRef.current?.destination.remove();
      markersRef.current = null;
      const current = mapRef.current;
      if (current) {
        mapRef.current = null;
        try {
          current.remove();
        } catch {
          // already removed
        }
      }
    };
    // The map is created once; data and markers are synced by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Push the option and selection geometry into the map.
  useEffect(() => {
    if (status !== "ready") return;
    const map = mapRef.current;
    if (!map) return;
    try {
      (map.getSource(SOURCE_SHADOW) as GeoJSONSource | undefined)?.setData(shadowCollection);
      (map.getSource(SOURCE_SELECTED) as GeoJSONSource | undefined)?.setData(selectedCollection);
      (map.getSource(SOURCE_JAMS) as GeoJSONSource | undefined)?.setData(jamCollection);
    } catch {
      // style not ready or map tearing down
    }
  }, [status, shadowCollection, selectedCollection, jamCollection]);

  // Dim the unselected shadows when a route is selected so the coral line stands out.
  useEffect(() => {
    if (status !== "ready") return;
    const map = mapRef.current;
    if (!map) return;
    const selected = selectedId !== null;
    try {
      if (map.getLayer("route-shadow-glow")) {
        map.setPaintProperty("route-shadow-glow", "line-opacity", selected ? 0.08 : 0.18);
      }
      if (map.getLayer("route-shadow-casing")) {
        map.setPaintProperty("route-shadow-casing", "line-opacity", selected ? 0.55 : 0.9);
      }
      if (map.getLayer("route-shadow-core")) {
        map.setPaintProperty("route-shadow-core", "line-opacity", selected ? 0.5 : 0.85);
      }
    } catch {
      // style not ready or map tearing down
    }
  }, [status, selectedId]);

  // Keep the endpoint markers on the current places.
  useEffect(() => {
    if (status !== "ready") return;
    const markers = markersRef.current;
    if (!markers) return;
    markers.origin.setLngLat([origin.lng, origin.lat]);
    markers.origin.getElement().setAttribute("aria-label", `Asal: ${origin.name}`);
    markers.destination.setLngLat([destination.lng, destination.lat]);
    markers.destination.getElement().setAttribute("aria-label", `Tujuan: ${destination.name}`);
  }, [status, origin, destination]);

  // Refit whenever the geometry of the current selection changes.
  useEffect(() => {
    if (status !== "ready") return;
    const map = mapRef.current;
    if (!map || !fitBounds) return;
    try {
      map.fitBounds(fitBounds, { padding: fitPadding, duration: 700, maxZoom: MAX_FIT_ZOOM });
    } catch {
      // map tearing down
    }
  }, [status, fitBounds, fitPadding]);

  // Waze for Cities jam lines: one fetch on mount, then every two minutes.
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch(TRAFFIC_ENDPOINT, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) return;
        const payload = (await response.json()) as WazeTrafficResponse;
        if (!controller.signal.aborted) setTraffic(payload);
      } catch {
        // offline or aborted; the map keeps its previous state
      }
    };
    void load();
    const interval = window.setInterval(() => {
      void load();
    }, TRAFFIC_REFRESH_MS);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, []);

  if (status === "failed") {
    return (
      <FallbackMap origin={origin} destination={destination} route={route} mode="unavailable" />
    );
  }

  return (
    <div
      data-testid="route-map"
      data-status={status}
      data-traffic={traffic?.status ?? "loading"}
      className="absolute inset-0 overflow-hidden bg-[#F4EFE4] font-sans text-[#12211B]"
    >
      <div ref={containerRef} className="h-full w-full" />

      {status === "ready" && badges.length > 0 ? (
        <div className="pointer-events-none absolute inset-0 z-10">
          {badges.map((badge) => (
            <button
              key={badge.id}
              type="button"
              data-testid="map-route-badge"
              data-group-id={badge.id}
              data-selected={badge.selected}
              aria-pressed={badge.selected}
              aria-label={`${badge.option.title} · ${formatRupiah(badge.option.estimatedFareIdr)} · ${formatDuration(badge.option.durationMin)}`}
              onClick={() => selectGroup(badge.groupIndex)}
              style={{
                transform: `translate(${Math.round(badge.x)}px, ${Math.round(badge.y)}px) translate(-50%, -50%)`,
              }}
              className={[
                "pointer-events-auto absolute left-0 top-0 flex h-7 w-max max-w-[150px] items-center justify-center gap-1 overflow-hidden rounded-full border px-1.5",
                "text-[10.5px] font-semibold leading-none tracking-[-0.01em] shadow-[0_10px_24px_-16px_rgba(18,33,27,0.6)]",
                "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest",
                badge.selected
                  ? "border-coral bg-card text-ink"
                  : "border-line bg-card/[0.94] text-ink/85 hover:bg-card",
              ].join(" ")}
            >
              <span className="truncate font-mono">{formatRupiah(badge.option.estimatedFareIdr)}</span>
              <span aria-hidden="true" className="text-muted">
                ·
              </span>
              <span className="shrink-0">{formatDuration(badge.option.durationMin)}</span>
              {badge.memberCount > 1 ? (
                <span className="shrink-0 rounded-full bg-forest/10 px-1 text-[9px] text-forest">
                  {badge.memberCount}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}

      <div className="pointer-events-none absolute inset-0 z-20">
        <div className="absolute left-3 top-3 flex max-w-[calc(100%-4.5rem)] flex-col items-start gap-1.5 sm:left-4 sm:top-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line/80 bg-card/[0.92] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase leading-none tracking-[0.08em] text-[#3F544C] shadow-[0_10px_24px_-18px_rgba(18,33,27,0.55)]">
              <span className="size-1.5 rounded-full bg-coral" aria-hidden="true" />
              Peta jalan · {options.length} rute
            </span>
            <WazeTrafficChip
              active={Boolean(trafficActive)}
              loading={traffic === null}
              enabled={trafficEnabled}
              jamCount={traffic?.jams.length ?? 0}
              onToggle={() => setTrafficEnabled((previous) => !previous)}
            />
            <WazeLink destination={destination} />
          </div>
          {trafficVisible ? <WazeTrafficLegend /> : null}
        </div>

        <div className="absolute right-3 top-12 hidden sm:right-4 sm:top-14 sm:block">
          <MapLegend />
        </div>

        <div className="absolute inset-x-3 bottom-3 flex flex-col gap-1.5 sm:inset-x-4 sm:bottom-4">
          <div className="flex items-end justify-between gap-2">
            <MapAttribution waze={trafficVisible} />
          </div>
          <div className="pointer-events-auto">
            <RouteSummaryCard
              origin={origin}
              destination={destination}
              route={route}
              onPrev={goPrev}
              onNext={goNext}
              canPrev={canPrev}
              canNext={canNext}
            />
          </div>
        </div>
      </div>

      {status === "loading" ? (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#F4EFE4]">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#E4DDD1]/80 bg-[#FFFDF9]/[0.94] px-3.5 py-2 text-[11.5px] font-semibold tracking-[-0.01em] text-[#12211B] shadow-[0_12px_30px_-16px_rgba(18,33,27,0.55)]">
            <LoaderCircle className="size-3.5 text-[#F26B3A] motion-safe:animate-spin" aria-hidden="true" />
            Memuat peta…
          </span>
        </div>
      ) : null}
    </div>
  );
}
