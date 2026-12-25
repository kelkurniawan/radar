"use client";

import { Component, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import { ChevronDown, ExternalLink, Layers, X } from "lucide-react";
import type { MonitorAutoAlert, MonitorReport } from "@/types/monitor";
import {
  DEFAULT_SOFT_LAYERS,
  type SoftLayerVisibility,
  type SoftTransitLine,
  type SoftVehicleSnapshot,
} from "@/lib/softmap/network";
import { SoftIncidentIcon, SoftVehicleIcon } from "@/components/softmap/icons";
import { wazeNavigateUrl } from "@/components/map/MapOverlays";
import { GoogleMonitorMap } from "./GoogleMonitorMap";
import { MonitorMapLibre } from "./MonitorMapLibre";
import { MonitorSchematicMap } from "./MonitorSchematicMap";
import {
  ALERT_KIND_LABELS,
  SEVERITY_LABELS,
  SOURCE_LABELS,
  TYPE_LABELS,
  displaySourceLabel,
  formatRelativeTime,
} from "./monitorMeta";

export const WAZE_LIVE_MAP_URL = "https://www.waze.com/live-map";

const LAYER_TOGGLES: Array<{
  key: keyof SoftLayerVisibility;
  testId: string;
  label: string;
  shortLabel: string;
  dot: string;
}> = [
  { key: "traffic", testId: "soft-layer-traffic", label: "Kemacetan jalan", shortLabel: "Macet", dot: "#F2BE55" },
  { key: "bus", testId: "soft-layer-bus", label: "Bus umum", shortLabel: "Bus", dot: "#EE7F5B" },
  { key: "rail", testId: "soft-layer-rail", label: "KRL, MRT, LRT", shortLabel: "Rel", dot: "#3E8E78" },
  { key: "vehicles", testId: "soft-layer-vehicles", label: "Armada menurut jadwal", shortLabel: "Armada", dot: "#153F35" },
];

export interface MonitorMapPanelProps {
  reports: MonitorReport[];
  autoAlerts: MonitorAutoAlert[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  nowMs: number;
  selectedVehicleId?: string | null;
  onSelectVehicle?: (id: string | null) => void;
  /** Transit lines and scheduled vehicles fetched from /api/softmap/network. */
  transitLines?: readonly SoftTransitLine[];
  vehicles?: readonly SoftVehicleSnapshot[];
  selectedLine?: SoftTransitLine | null;
  onSelectLine?: (line: SoftTransitLine | null) => void;
  layers?: SoftLayerVisibility;
  onToggleLayer?: (key: keyof SoftLayerVisibility) => void;
  tomtomActive?: boolean;
}

/** Full-bleed live map surface with floating layer, camera, and external map controls. */
export function MonitorMapPanel({
  reports,
  autoAlerts,
  selectedId,
  onSelect,
  nowMs,
  selectedVehicleId = null,
  onSelectVehicle,
  transitLines = [],
  vehicles = [],
  selectedLine = null,
  onSelectLine,
  layers = DEFAULT_SOFT_LAYERS,
  onToggleLayer,
  tomtomActive = false,
}: MonitorMapPanelProps) {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim();
  const [layersOpen, setLayersOpen] = useState(false);
  const layerControlRef = useRef<HTMLDivElement>(null);
  const layerToggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!layersOpen) return undefined;
    const handlePointerDown = (event: PointerEvent) => {
      if (!layerControlRef.current?.contains(event.target as Node)) setLayersOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setLayersOpen(false);
        layerToggleRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [layersOpen]);

  const selected = useMemo(() => {
    if (!selectedId) return null;
    const report = reports.find((item) => item.id === selectedId);
    if (report) {
      return {
        id: report.id,
        type: report.type,
        severity: report.severity,
        typeLabel: TYPE_LABELS[report.type],
        severityLabel: SEVERITY_LABELS[report.severity],
        title: report.locationName,
        detail: report.landmark ? `${report.landmark} · ${report.description}` : report.description,
        meta: `${SOURCE_LABELS.manual} · ${report.reporterName} · ${formatRelativeTime(report.createdAt, nowMs)}`,
        lat: report.lat,
        lng: report.lng,
      };
    }
    const alert = autoAlerts.find((item) => item.id === selectedId);
    if (!alert) return null;
    const place = alert.street || alert.city || "Jabodetabek";
    const detailPlace = alert.street && alert.city ? `${alert.street}, ${alert.city}` : place;
    return {
      id: alert.id,
      type: alert.type,
      severity: alert.severity,
      typeLabel: TYPE_LABELS[alert.type],
      severityLabel: SEVERITY_LABELS[alert.severity],
      title: detailPlace,
      detail: alert.title || alert.description,
      meta: `${displaySourceLabel(alert.source, alert.sourceLabel)} · ${ALERT_KIND_LABELS[alert.source] ?? "Otomatis"} · ${formatRelativeTime(alert.occurredAt, nowMs)}`,
      lat: alert.lat,
      lng: alert.lng,
    };
  }, [selectedId, reports, autoAlerts, nowMs]);

  const selectedVehicle = useMemo(() => {
    if (!selectedVehicleId) return null;
    return vehicles.find((vehicle) => vehicle.id === selectedVehicleId) ?? null;
  }, [selectedVehicleId, vehicles]);

  return (
    <section
      data-testid="monitor-map-panel"
      aria-label="Peta live monitor Jabodetabek"
      className="rk-map-panel relative h-full min-h-0 w-full overflow-hidden bg-[#F4EFE4]"
    >
      <div
        id="monitor-panel-map"
        role="region"
        aria-label="Peta interaktif Jabodetabek"
        className="absolute inset-0 overflow-hidden bg-[#F4EFE4]"
      >
        {apiKey ? (
          <MonitorErrorBoundary
            fallback={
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
                clockMs={nowMs}
                transitLines={transitLines}
                vehicleSnapshots={vehicles}
              />
            }
          >
            <GoogleMonitorMap
              apiKey={apiKey}
              reports={reports}
              autoAlerts={autoAlerts}
              selectedId={selectedId}
              onSelect={onSelect}
            />
          </MonitorErrorBoundary>
        ) : (
          <MonitorErrorBoundary
            fallback={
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
                clockMs={nowMs}
                transitLines={transitLines}
                vehicleSnapshots={vehicles}
              />
            }
          >
            <MonitorMapLibre
              reports={reports}
              autoAlerts={autoAlerts}
              selectedId={selectedId}
              onSelect={onSelect}
              selectedVehicleId={selectedVehicleId}
              onSelectVehicle={onSelectVehicle}
              layers={layers}
              transitLines={transitLines}
              vehicles={vehicles}
              selectedLine={selectedLine}
              tomtomActive={tomtomActive}
              clockMs={nowMs}
            />
          </MonitorErrorBoundary>
        )}

        {selected ? (
          <div
            data-testid="monitor-selected-detail"
            className="pointer-events-auto absolute bottom-[calc(var(--rk-map-bottom-inset)+12px)] left-3 right-[calc(var(--rk-panel-space)+12px)] z-30 max-w-[420px]"
          >
            <div className="relative flex items-start gap-2.5 rounded-[18px] border border-line bg-card py-2.5 pl-3 pr-11 shadow-panel sm:py-3 sm:pl-3.5">
              <SoftIncidentIcon type={selected.type} severity={selected.severity} size={38} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-forest px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-paper">
                    {selected.typeLabel}
                  </span>
                  <span className="rounded-full border border-line bg-sand px-2 py-0.5 text-[10.5px] font-bold text-ink/80">
                    Keparahan {selected.severityLabel.toLowerCase()}
                  </span>
                </div>
                <p className="mt-1 text-[13px] font-bold leading-snug text-ink">{selected.title}</p>
                <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-ink/80">
                  {selected.detail}
                </p>
                <p className="mt-0.5 text-[10.5px] font-medium text-muted">{selected.meta}</p>
              </div>
              <button
                type="button"
                data-testid="monitor-selected-detail-close"
                aria-label="Tutup detail insiden"
                onClick={() => onSelect(null)}
                className="absolute right-1 top-1 inline-flex size-11 items-center justify-center rounded-full text-muted transition-colors duration-150 hover:bg-sand hover:text-ink"
              >
                <X className="size-4" strokeWidth={2.4} aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : null}

        {!selected && selectedVehicle ? (
          <div
            data-testid="soft-vehicle-detail"
            data-id={selectedVehicle.id}
            className="absolute bottom-[calc(var(--rk-map-bottom-inset)+12px)] left-3 right-[calc(var(--rk-panel-space)+12px)] z-30 max-w-[420px]"
          >
            <div className="rounded-[18px] border border-line bg-card px-3 py-2.5 shadow-panel sm:px-3.5 sm:py-3">
              <div className="flex items-start gap-2.5">
                <SoftVehicleIcon
                  kind={selectedVehicle.kind}
                  color={selectedVehicle.color}
                  tint={selectedVehicle.tint}
                  size={38}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-forest px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-paper">
                      {selectedVehicle.network} {selectedVehicle.shortName}
                    </span>
                    <span className="rounded-full border border-line bg-sand px-2 py-0.5 text-[10.5px] font-bold text-ink/80">
                      {selectedVehicle.statusLabel}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-[13px] font-bold leading-snug text-ink">
                    {selectedVehicle.lineName}
                  </p>
                  <p className="mt-0.5 text-[11.5px] font-semibold text-ink/80">
                    {selectedVehicle.directionLabel}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="soft-vehicle-detail-close"
                  aria-label="Tutup detail kendaraan"
                  onClick={() => onSelectVehicle?.(null)}
                  className="-mr-2 -mt-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-sand hover:text-ink"
                >
                  <X className="size-4" strokeWidth={2.4} aria-hidden="true" />
                </button>
              </div>

              <div className="mt-2.5 flex items-center gap-2">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-line/70">
                  <div
                    data-testid="soft-vehicle-detail-progress"
                    className="h-full rounded-full transition-[width] duration-700 ease-linear"
                    style={{ width: `${selectedVehicle.percent}%`, backgroundColor: selectedVehicle.color }}
                  />
                </div>
                <span className="font-mono text-[10.5px] font-semibold text-ink/75">
                  {selectedVehicle.percent}%
                </span>
              </div>
              <p className="mt-1.5 text-[11.5px] font-medium text-ink/80">
                {selectedVehicle.nextStop
                  ? `Berikutnya ${selectedVehicle.nextStop} · ±${selectedVehicle.etaMinutes} menit`
                  : `Estimasi kecepatan ${selectedVehicle.speedKmh} km/jam`}
              </p>
              <p className="mt-1 text-[10px] font-medium text-muted">
                Posisi diperkirakan dari jadwal GTFS · bukan GPS resmi
              </p>
            </div>
          </div>
        ) : null}

        {!selected && !selectedVehicle && selectedLine ? (
          <div
            data-testid="soft-line-detail"
            data-id={selectedLine.id}
            className="absolute bottom-[calc(var(--rk-map-bottom-inset)+12px)] left-3 right-[calc(var(--rk-panel-space)+12px)] z-30 max-w-[420px]"
          >
            <div className="rounded-[18px] border border-coral/50 bg-card px-3 py-2.5 shadow-panel sm:px-3.5 sm:py-3">
              <div className="flex items-start gap-2.5">
                <SoftVehicleIcon
                  kind={selectedLine.kind}
                  color={selectedLine.color}
                  tint={selectedLine.tint}
                  size={38}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-coral px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink">
                      Jalur dipilih
                    </span>
                    <span className="rounded-full border border-line bg-sand px-2 py-0.5 text-[10.5px] font-bold text-ink/80">
                      {selectedLine.network}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-[13px] font-bold leading-snug text-ink">
                    {selectedLine.shortName} · {selectedLine.name}
                  </p>
                  <p className="mt-0.5 text-[11.5px] font-medium text-ink/75">
                    {selectedLine.stations.length > 0
                      ? `${selectedLine.stations.length} stasiun atau halte · disorot di peta`
                      : "Disorot di peta"}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="soft-line-detail-close"
                  aria-label="Tutup sorotan jalur"
                  onClick={() => onSelectLine?.(null)}
                  className="-mr-2 -mt-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-sand hover:text-ink"
                >
                  <X className="size-4" strokeWidth={2.4} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <div
        ref={layerControlRef}
        className="absolute right-[calc(var(--rk-panel-space)+12px)] top-[calc(var(--rk-map-top)+60px)] z-40 flex flex-col items-end lg:top-[calc(var(--rk-map-top)+60px)]"
      >
        <button
          ref={layerToggleRef}
          type="button"
          data-testid="soft-layer-toggle"
          aria-expanded={layersOpen}
          aria-controls="soft-layer-bar"
          onClick={() => setLayersOpen((value) => !value)}
          className="inline-flex h-11 items-center gap-1.5 rounded-full border border-line bg-card px-3.5 text-[12px] font-bold text-ink shadow-soft transition-colors duration-150 hover:bg-sand"
        >
          <Layers className="size-4 text-moss" strokeWidth={2.3} aria-hidden="true" />
          Lapisan
          <ChevronDown
            className={`size-3.5 transition-transform duration-150 ${layersOpen ? "rotate-180" : ""}`}
            strokeWidth={2.4}
            aria-hidden="true"
          />
        </button>

        {layersOpen ? (
          <div
            id="soft-layer-bar"
            role="group"
            aria-label="Lapisan peta"
            data-testid="soft-layer-bar"
            className="rk-detail mt-2 w-[236px] rounded-[16px] border border-line bg-card p-1.5 shadow-panel"
          >
            {LAYER_TOGGLES.map((toggle) => {
              const active = layers[toggle.key];
              return (
                <button
                  key={toggle.key}
                  type="button"
                  data-testid={toggle.testId}
                  aria-pressed={active}
                  onClick={() => onToggleLayer?.(toggle.key)}
                  className={[
                    "flex h-11 w-full items-center gap-2.5 rounded-[12px] px-2.5 text-left text-[12.5px] font-bold transition-colors duration-150",
                    active ? "bg-mint/60 text-ink" : "text-ink/70 hover:bg-sand",
                  ].join(" ")}
                >
                  <span
                    aria-hidden="true"
                    className="size-2.5 shrink-0 rounded-full transition-opacity"
                    style={{ backgroundColor: toggle.dot, opacity: active ? 1 : 0.35 }}
                  />
                  <span className="min-w-0 flex-1 truncate">{toggle.label}</span>
                  <span
                    className={`shrink-0 text-[10px] font-bold uppercase tracking-[0.05em] ${
                      active ? "text-forest" : "text-muted"
                    }`}
                  >
                    {active ? "Aktif" : "Mati"}
                  </span>
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      <a
        data-testid="monitor-waze-link"
        href={wazeNavigateUrl(selected ? { lat: selected.lat, lng: selected.lng } : null)}
        target="_blank"
        rel="noopener noreferrer"
        className="absolute right-[calc(var(--rk-panel-space)+12px)] top-[calc(var(--rk-map-top)+112px)] z-30 inline-flex h-11 items-center gap-1.5 rounded-full border border-line bg-card px-3.5 text-[12px] font-bold text-forest shadow-soft transition-colors duration-150 hover:bg-mint/50"
      >
        Buka Waze
        <ExternalLink className="size-3.5" strokeWidth={2.3} aria-hidden="true" />
      </a>
    </section>
  );
}

interface MonitorErrorBoundaryProps {
  fallback: ReactNode;
  children: ReactNode;
}

interface MonitorErrorBoundaryState {
  failed: boolean;
}

class MonitorErrorBoundary extends Component<MonitorErrorBoundaryProps, MonitorErrorBoundaryState> {
  state: MonitorErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): MonitorErrorBoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (process.env.NODE_ENV !== "production") {
      console.warn("[LiveMonitor] Map view crashed; showing soft schematic fallback.", error, info.componentStack);
    }
  }

  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
