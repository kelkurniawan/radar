"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { MonitorAutoAlert, MonitorReport } from "@/types/monitor";
import { displaySourceLabel } from "./monitorMeta";
import { SchematicBackdrop } from "@/components/map/FallbackMap";
import { LAND_PATH } from "@/components/map/jabodetabekSchematic";
import {
  DEFAULT_FIT,
  buildSmoothPath,
  computeFit,
  projectToCore,
  toViewFraction,
  type FitPadding,
  type MapFit,
} from "@/components/map/mapGeometry";
import {
  DEFAULT_SOFT_LAYERS,
  ESTIMATE_SOURCE_LABEL,
  TRAFFIC_COLORS,
  getTrafficStates,
  vehicleVisibleFor,
  type SoftLayerVisibility,
  type SoftTransitLine,
  type SoftVehicleSnapshot,
} from "@/lib/softmap/network";
import {
  SoftIncidentIcon,
  SoftVehicleIcon,
  softSeverityRing,
} from "@/components/softmap/icons";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const MAP_PADDING: FitPadding = { top: 18, right: 18, bottom: 18, left: 18 };

function roundView(value: number): number {
  return Math.round(value * 100) / 100;
}

function fitsEqual(a: MapFit, b: MapFit): boolean {
  return (
    a.vx === b.vx &&
    a.vy === b.vy &&
    a.vw === b.vw &&
    a.vh === b.vh &&
    a.width === b.width &&
    a.height === b.height &&
    a.measured === b.measured
  );
}

export interface MonitorSchematicMapProps {
  reports: MonitorReport[];
  autoAlerts: MonitorAutoAlert[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  mode?: "schematic" | "unavailable";
  layers?: SoftLayerVisibility;
  selectedVehicleId?: string | null;
  onSelectVehicle?: (id: string | null) => void;
  selectedLine?: SoftTransitLine | null;
  clockMs?: number;
  transitLines?: readonly SoftTransitLine[];
  vehicleSnapshots?: readonly SoftVehicleSnapshot[];
}

interface MarkerItem {
  id: string;
  kind: "manual" | "auto";
  lat: number;
  lng: number;
  type: MonitorReport["type"];
  severity: MonitorReport["severity"];
  label: string;
  sourceLabel: string;
}

const TRAFFIC_SMOOTH = new Map(
  getTrafficStates(0).map((state) => [
    state.id,
    buildSmoothPath(
      state.path.map((point) => projectToCore(point.lat, point.lng)),
      { tension: 0.45 },
    ),
  ]),
);

/** Offline soft schematic Jabodetabek map with traffic, transit, vehicles, and incident signs. */
export function MonitorSchematicMap({
  reports,
  autoAlerts,
  selectedId,
  onSelect,
  mode = "schematic",
  layers = DEFAULT_SOFT_LAYERS,
  selectedVehicleId = null,
  onSelectVehicle,
  selectedLine = null,
  clockMs,
  transitLines = [],
  vehicleSnapshots = [],
}: MonitorSchematicMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<MapFit>(DEFAULT_FIT);
  const [fallbackNow, setFallbackNow] = useState(() => clockMs ?? Date.now());
  const reactId = useId();
  const uid = useMemo(() => reactId.replace(/[^a-zA-Z0-9_-]/g, ""), [reactId]);
  const ids = useMemo(
    () => ({
      sea: `rk-mon-sea-${uid}`,
      land: `rk-mon-land-${uid}`,
      glow: `rk-mon-glow-${uid}`,
      dots: `rk-mon-dots-${uid}`,
    }),
    [uid],
  );

  useEffect(() => {
    if (typeof clockMs === "number") return undefined;
    const timer = window.setInterval(() => setFallbackNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [clockMs]);

  const now = clockMs ?? fallbackNow;

  useIsomorphicLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const update = () => {
      const next = computeFit(container.clientWidth, container.clientHeight, MAP_PADDING);
      setFit((previous) => (fitsEqual(previous, next) ? previous : next));
    };
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const markers = useMemo<MarkerItem[]>(() => {
    const fromReports: MarkerItem[] = reports.map((report) => ({
      id: report.id,
      kind: "manual",
      lat: report.lat,
      lng: report.lng,
      type: report.type,
      severity: report.severity,
      label: `${report.locationName}: ${report.description}`,
      sourceLabel: "Komunitas",
    }));
    const fromAlerts: MarkerItem[] = autoAlerts.map((alert) => ({
      id: alert.id,
      kind: "auto",
      lat: alert.lat,
      lng: alert.lng,
      type: alert.type,
      severity: alert.severity,
      label: alert.description,
      sourceLabel: displaySourceLabel(alert.source, alert.sourceLabel),
    }));
    return [...fromReports, ...fromAlerts];
  }, [reports, autoAlerts]);

  const trafficStates = useMemo(() => getTrafficStates(now), [now]);
  const vehicles = useMemo(
    () => vehicleSnapshots.filter((vehicle) => vehicleVisibleFor(vehicle, layers)),
    [vehicleSnapshots, layers],
  );

  const lineSmooth = useMemo(
    () =>
      new Map(
        transitLines.map((line) => [
          line.id,
          buildSmoothPath(
            line.path.map((point) => projectToCore(point.lat, point.lng)),
            { closed: false, tension: 0.45 },
          ),
        ]),
      ),
    [transitLines],
  );

  const stationPoints = useMemo(() => {
    const seen = new Set<string>();
    const points: Array<{ lat: number; lng: number; color: string; name: string }> = [];
    for (const line of transitLines) {
      if (line.group !== "rail") continue;
      for (const station of line.stations) {
        const key = `${station.name}@${station.lat.toFixed(3)},${station.lng.toFixed(3)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        points.push({ lat: station.lat, lng: station.lng, color: line.color, name: station.name });
      }
    }
    return points;
  }, [transitLines]);

  const selectedLineSmooth = useMemo(() => {
    if (!selectedLine || selectedLine.path.length < 2) return null;
    return buildSmoothPath(
      selectedLine.path.map((point) => projectToCore(point.lat, point.lng)),
      { closed: false, tension: 0.45 },
    );
  }, [selectedLine]);

  const viewBox = `${roundView(fit.vx)} ${roundView(fit.vy)} ${roundView(fit.vw)} ${roundView(fit.vh)}`;
  const networkLabel =
    mode === "unavailable" ? "Peta halus • mode offline" : "Peta halus • skematik";

  return (
    <div
      ref={containerRef}
      data-testid="monitor-schematic-map"
      data-mode={mode}
      className="absolute inset-0 select-none overflow-hidden bg-[#F1EBDD] font-sans text-[#12211B]"
    >
      <svg
        role="img"
        aria-label="Peta halus Jabodetabek dengan jaringan transit, kondisi lalu lintas, armada umum menurut jadwal, dan lencana insiden"
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 block h-full w-full"
      >
        <defs>
          <linearGradient id={ids.sea} gradientUnits="userSpaceOnUse" x1="0" y1="-1150" x2="0" y2="100">
            <stop offset="0" stopColor="#B9D4CF" />
            <stop offset="0.45" stopColor="#CFE3DF" />
            <stop offset="1" stopColor="#DFECE8" />
          </linearGradient>
          <radialGradient id={ids.glow} gradientUnits="userSpaceOnUse" cx="470" cy="250" r="640">
            <stop offset="0" stopColor="#FFF9EC" stopOpacity="0.72" />
            <stop offset="0.55" stopColor="#FFF9EC" stopOpacity="0.26" />
            <stop offset="1" stopColor="#FFF9EC" stopOpacity="0" />
          </radialGradient>
          <pattern
            id={ids.dots}
            width="22"
            height="22"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(28)"
          >
            <circle cx="2" cy="2" r="1" fill="#8A7C63" fillOpacity="0.15" />
          </pattern>
          <clipPath id={ids.land} clipPathUnits="userSpaceOnUse">
            <path d={LAND_PATH} />
          </clipPath>
        </defs>
        <SchematicBackdrop
          seaId={ids.sea}
          landId={ids.land}
          glowId={ids.glow}
          dotsId={ids.dots}
          safeAboveY={Number.NEGATIVE_INFINITY}
        />
        <g clipPath={`url(#${ids.land})`} fill="none" strokeLinecap="round" strokeLinejoin="round">
          {layers.traffic
            ? trafficStates.map((state) => {
                const d = TRAFFIC_SMOOTH.get(state.id);
                if (!d) return null;
                return (
                  <g key={`traffic-${state.id}`}>
                    <path
                      d={d}
                      stroke="#FFFDF9"
                      strokeWidth={6.5}
                      strokeOpacity={0.85}
                      vectorEffect="non-scaling-stroke"
                    />
                    <path
                      d={d}
                      stroke={state.color}
                      strokeWidth={3.6}
                      strokeOpacity={0.95}
                      vectorEffect="non-scaling-stroke"
                    />
                  </g>
                );
              })
            : null}

          {layers.rail
            ? transitLines.filter((line) => line.group === "rail").map((line) => {
                const d = lineSmooth.get(line.id);
                if (!d) return null;
                const dim = Boolean(selectedLineSmooth);
                return (
                  <g key={`rail-${line.id}`}>
                    <path
                      d={d}
                      stroke="#FFFDF9"
                      strokeWidth={6}
                      strokeOpacity={dim ? 0.35 : 0.92}
                      vectorEffect="non-scaling-stroke"
                    />
                    <path
                      d={d}
                      stroke={line.color}
                      strokeWidth={3.4}
                      strokeOpacity={dim ? 0.32 : 0.95}
                      vectorEffect="non-scaling-stroke"
                    />
                  </g>
                );
              })
            : null}

          {layers.bus
            ? transitLines.filter((line) => line.group === "bus").map((line) => {
                const d = lineSmooth.get(line.id);
                if (!d) return null;
                const dim = Boolean(selectedLineSmooth);
                return (
                  <g key={`bus-${line.id}`}>
                    <path
                      d={d}
                      stroke="#FFFDF9"
                      strokeWidth={4.4}
                      strokeOpacity={dim ? 0.25 : 0.7}
                      vectorEffect="non-scaling-stroke"
                    />
                    <path
                      d={d}
                      stroke={line.color}
                      strokeWidth={2.2}
                      strokeDasharray="7 5"
                      strokeOpacity={dim ? 0.25 : 0.95}
                      vectorEffect="non-scaling-stroke"
                    />
                  </g>
                );
              })
            : null}

          {selectedLineSmooth ? (
            <g data-testid="soft-selected-line-schematic">
              <path
                d={selectedLineSmooth}
                stroke="#FFB38A"
                strokeWidth={15}
                strokeOpacity={0.4}
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={selectedLineSmooth}
                stroke="#0B0F0D"
                strokeWidth={9.5}
                strokeOpacity={0.95}
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={selectedLineSmooth}
                stroke="#F26B3A"
                strokeWidth={6}
                strokeOpacity={1}
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={selectedLineSmooth}
                stroke="#FFFDF9"
                strokeWidth={1.7}
                strokeDasharray="5 7"
                strokeOpacity={0.95}
                vectorEffect="non-scaling-stroke"
              />
            </g>
          ) : null}

          {layers.rail
            ? stationPoints.map((station) => {
                const point = projectToCore(station.lat, station.lng);
                return (
                  <circle
                    key={`station-${station.name}-${station.lat}`}
                    cx={point.x}
                    cy={point.y}
                    r={3.4}
                    fill={station.color}
                    stroke="#FFFDF9"
                    strokeWidth={1.5}
                    opacity={selectedLineSmooth ? 0.4 : 1}
                  />
                );
              })
            : null}

          {selectedLine
            ? selectedLine.stations.map((station) => {
                const point = projectToCore(station.lat, station.lng);
                return (
                  <circle
                    key={`selected-station-${station.name}-${station.lat}`}
                    cx={point.x}
                    cy={point.y}
                    r={3.4}
                    fill="#FFFDF9"
                    stroke="#F26B3A"
                    strokeWidth={2}
                  />
                );
              })
            : null}
        </g>
      </svg>

      <div className="absolute inset-0 z-10">
        {vehicles.map((snapshot) => {
          const point = projectToCore(snapshot.lat, snapshot.lng);
          const { fx, fy } = toViewFraction(point, fit);
          const selected = snapshot.id === selectedVehicleId;
          return (
            <button
              key={snapshot.id}
              type="button"
              data-testid="softmap-vehicle"
              data-id={snapshot.id}
              data-line-id={snapshot.lineId}
              data-group={snapshot.group}
              data-kind={snapshot.kind}
              aria-label={`${snapshot.label}, ${snapshot.percent} persen perjalanan, ${snapshot.statusLabel}`}
              aria-pressed={selected}
              onClick={() => onSelectVehicle?.(selected ? null : snapshot.id)}
              className="rk-soft-vehicle rk-soft-vehicle--schematic"
              style={{ left: `${fx * 100}%`, top: `${fy * 100}%` }}
            >
              <SoftVehicleIcon
                kind={snapshot.kind}
                color={snapshot.color}
                tint={snapshot.tint}
                size={26}
              />
            </button>
          );
        })}
      </div>

      <div className="absolute inset-0 z-10">
        {markers.map((marker) => {
          const point = projectToCore(marker.lat, marker.lng);
          const { fx, fy } = toViewFraction(point, fit);
          const selected = marker.id === selectedId;
          return (
            <button
              key={marker.id}
              type="button"
              data-testid="monitor-marker"
              data-id={marker.id}
              data-kind={marker.kind}
              data-type={marker.type}
              data-severity={marker.severity}
              data-source={marker.sourceLabel}
              aria-label={`${marker.sourceLabel} · ${marker.label}`}
              aria-pressed={selected}
              onClick={() => onSelect(marker.id)}
              className="rk-soft-incident rk-soft-incident--schematic"
              style={
                {
                  left: `${fx * 100}%`,
                  top: `${fy * 100}%`,
                  "--rk-soft-ring": softSeverityRing(marker.severity),
                  zIndex: selected ? 9 : 3,
                } as CSSProperties
              }
            >
              <SoftIncidentIcon type={marker.type} severity={marker.severity} size={32} />
            </button>
          );
        })}
      </div>

      <span className="pointer-events-none absolute left-3 top-[calc(var(--rk-map-top)+8px)] z-20 inline-flex items-center gap-1.5 rounded-full border border-[#E4DDD1]/80 bg-[#FFFDF9]/[0.94] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#3F544C] shadow-[0_10px_24px_-18px_rgba(18,33,27,0.55)]">
        <span className="size-1.5 rounded-full bg-coral" aria-hidden="true" />
        {networkLabel}
      </span>

      <span
        data-testid="monitor-legend-estimate"
        className="pointer-events-none absolute left-3 top-[calc(var(--rk-map-top)+40px)] z-20 inline-flex max-w-[calc(100%_-_var(--rk-panel-space)_-_1.5rem)] items-center gap-1.5 rounded-[14px] border border-[#E4DDD1]/80 bg-[#FFFDF9]/[0.94] px-2.5 py-1 text-[10px] font-semibold leading-[1.25] text-[#3F544C] shadow-[0_10px_24px_-18px_rgba(18,33,27,0.55)]"
      >
        <span className="flex shrink-0 items-center gap-[1px]" aria-hidden="true">
          {[TRAFFIC_COLORS.low, TRAFFIC_COLORS.medium, TRAFFIC_COLORS.high].map((color) => (
            <span key={color} className="h-1.5 w-2 rounded-[1px]" style={{ backgroundColor: color }} />
          ))}
        </span>
        {ESTIMATE_SOURCE_LABEL}
      </span>
    </div>
  );
}
