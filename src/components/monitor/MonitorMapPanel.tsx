"use client";

import { Component, useMemo, type ErrorInfo, type ReactNode } from "react";
import { ExternalLink, Map as MapIcon, X } from "lucide-react";
import type { MonitorAutoAlert, MonitorReport } from "@/types/monitor";
import {
  DEFAULT_SOFT_LAYERS,
  getVehicleSnapshotById,
  type SoftLayerVisibility,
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
  onSelect: (id: string) => void;
  nowMs: number;
  selectedVehicleId?: string | null;
  onSelectVehicle?: (id: string | null) => void;
  layers?: SoftLayerVisibility;
  onToggleLayer?: (key: keyof SoftLayerVisibility) => void;
  tomtomActive?: boolean;
}

export function MonitorMapPanel({
  reports,
  autoAlerts,
  selectedId,
  onSelect,
  nowMs,
  selectedVehicleId = null,
  onSelectVehicle,
  layers = DEFAULT_SOFT_LAYERS,
  onToggleLayer,
  tomtomActive = false,
}: MonitorMapPanelProps) {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim();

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
        detail: report.landmark ? `${report.landmark} — ${report.description}` : report.description,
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
      meta: `${alert.sourceLabel} · ${ALERT_KIND_LABELS[alert.source] ?? "Otomatis"} · ${formatRelativeTime(alert.occurredAt, nowMs)}`,
      lat: alert.lat,
      lng: alert.lng,
    };
  }, [selectedId, reports, autoAlerts, nowMs]);

  const selectedVehicle = useMemo(() => {
    if (!selectedVehicleId) return null;
    return getVehicleSnapshotById(selectedVehicleId, nowMs);
  }, [selectedVehicleId, nowMs]);

  return (
    <section
      data-testid="monitor-map-panel"
      aria-label="Peta live monitor Jabodetabek"
      className="flex h-full min-h-[320px] flex-col overflow-hidden rounded-[24px] border border-line bg-card shadow-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/80 bg-card px-2.5 py-2">
        <h2
          id="monitor-map-heading"
          className="inline-flex h-9 items-center gap-1.5 px-2 text-[12.5px] font-bold text-ink"
        >
          <MapIcon className="size-3.5" strokeWidth={2.3} aria-hidden="true" />
          Peta RuteKita
        </h2>
        <a
          data-testid="monitor-waze-link"
          href={wazeNavigateUrl(selected ? { lat: selected.lat, lng: selected.lng } : null)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 px-2 text-[11.5px] font-semibold text-moss underline-offset-2 hover:underline"
        >
          Buka Waze
          <ExternalLink className="size-3" strokeWidth={2.3} aria-hidden="true" />
        </a>
      </div>

      <div
        role="group"
        aria-label="Lapisan peta"
        data-testid="soft-layer-bar"
        className="rk-hscroll flex items-center gap-1.5 overflow-x-auto border-b border-line/70 bg-sand/70 px-2.5 py-2"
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
                "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-bold transition-colors duration-150",
                active
                  ? "border-forest/25 bg-card text-ink shadow-[0_6px_14px_-12px_rgba(18,33,27,0.55)]"
                  : "border-line/70 bg-transparent text-muted/80 hover:bg-card/60",
              ].join(" ")}
            >
              <span
                aria-hidden="true"
                className="size-2 rounded-full transition-opacity"
                style={{ backgroundColor: toggle.dot, opacity: active ? 1 : 0.35 }}
              />
              <span className="sm:hidden">{toggle.shortLabel}</span>
              <span className="hidden sm:inline">{toggle.label}</span>
            </button>
          );
        })}
      </div>

      <div
        id="monitor-panel-map"
        aria-labelledby="monitor-map-heading"
        className="relative min-h-0 flex-1 overflow-hidden bg-[#F4EFE4]"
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
                clockMs={nowMs}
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
                clockMs={nowMs}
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
              tomtomActive={tomtomActive}
              clockMs={nowMs}
            />
          </MonitorErrorBoundary>
        )}

        {selected ? (
          <div
            data-testid="monitor-selected-detail"
            className="pointer-events-none absolute inset-x-3 bottom-3 z-30 sm:inset-x-4 sm:bottom-4"
          >
            <div className="flex items-start gap-2.5 rounded-[18px] border border-line bg-card/95 px-3 py-2.5 shadow-[0_18px_36px_-24px_rgba(18,33,27,0.6)] backdrop-blur-sm sm:px-3.5 sm:py-3">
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
            </div>
          </div>
        ) : null}

        {!selected && selectedVehicle ? (
          <div
            data-testid="soft-vehicle-detail"
            data-id={selectedVehicle.id}
            className="absolute inset-x-3 bottom-3 z-30 sm:inset-x-4 sm:bottom-4"
          >
            <div className="rounded-[18px] border border-line bg-card/95 px-3 py-2.5 shadow-[0_18px_36px_-24px_rgba(18,33,27,0.6)] backdrop-blur-sm sm:px-3.5 sm:py-3">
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
                  className="-mr-1 -mt-1 inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-sand hover:text-ink"
                >
                  <X className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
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
      </div>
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
