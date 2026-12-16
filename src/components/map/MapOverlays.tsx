"use client";

import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Layers, Map as MapIcon, Route as RouteIcon } from "lucide-react";
import type { CommuterLocation, RouteOption } from "@/types/commute";
import { formatDistance, formatDuration, formatRupiah } from "@/lib/format";

/**
 * Overlay chrome shared by the schematic fallback and the Google Maps view.
 * Everything here is purely presentational and safe to server-render.
 */

export type MapMode = "schematic" | "unavailable" | "google";

const MODE_COPY: Record<MapMode, { title: string; note: string | null }> = {
  schematic: { title: "Schematic map", note: "Google Maps key not set · offline preview" },
  unavailable: { title: "Schematic map", note: "Google Maps was unavailable · offline preview" },
  google: { title: "Google Maps", note: null },
};

export const WAZE_LIVE_MAP_URL = "https://www.waze.com/live-map";

/** Official Waze universal link; falls back to the live map without a destination. */
export function wazeNavigateUrl(destination?: { lat: number; lng: number } | null): string {
  if (
    !destination ||
    !Number.isFinite(destination.lat) ||
    !Number.isFinite(destination.lng)
  ) {
    return WAZE_LIVE_MAP_URL;
  }
  return `https://www.waze.com/ul?ll=${destination.lat},${destination.lng}&navigate=yes`;
}

/** Waze for Cities jam levels 1–5 (level 0 is drawn as 1). */
export const WAZE_JAM_COLORS = ["#F6C445", "#F59E2B", "#F26B3A", "#E0312D", "#A3151A"] as const;

const JAM_LEVEL_LABELS = ["Ringan", "Mulai padat", "Padat", "Padat sekali", "Lumpuh"] as const;

export function MapModeBadge({ variant }: { variant: MapMode }) {
  const copy = MODE_COPY[variant];
  const isGoogle = variant === "google";

  return (
    <div className="pointer-events-none flex flex-col items-start gap-1">
      <span
        className={[
          "inline-flex items-center gap-1.5 rounded-full border border-[#E4DDD1]/80 bg-[#FFFDF9]/[0.92] py-1 pl-1 pr-2.5 text-[#12211B]",
          "shadow-[0_10px_28px_-16px_rgba(18,33,27,0.5)] backdrop-blur-md",
        ].join(" ")}
      >
        <span
          className={[
            "flex h-5 w-5 shrink-0 items-center justify-center rounded-full",
            isGoogle ? "bg-[#F26B3A]/[0.14] text-[#B94A1C]" : "bg-[#153F35]/[0.08] text-[#153F35]",
          ].join(" ")}
          aria-hidden="true"
        >
          {isGoogle ? <MapIcon className="h-3 w-3" /> : <Layers className="h-3 w-3" />}
        </span>
        <span className="whitespace-nowrap text-[11.5px] font-semibold leading-none tracking-[-0.01em] text-[#12211B]">
          {copy.title}
        </span>
      </span>
      {copy.note ? (
        <span className="max-w-[168px] pl-1.5 text-[10px] font-medium leading-[1.3] text-[#3D4D46] [text-shadow:0_1px_0_rgba(255,253,249,0.92)]">
          {copy.note}
        </span>
      ) : null}
    </div>
  );
}

export function MapLegend() {
  return (
    <div
      className={[
        "pointer-events-none inline-flex items-center gap-2.5 rounded-full border border-[#E4DDD1]/80 bg-[#FFFDF9]/90",
        "px-3 py-1.5 shadow-[0_10px_28px_-16px_rgba(18,33,27,0.5)] backdrop-blur-md",
      ].join(" ")}
    >
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full bg-[#153F35] ring-2 ring-white" aria-hidden="true" />
        <span className="font-mono text-[9.5px] font-medium uppercase leading-none tracking-[0.14em] text-[#5F6E67]">
          Origin
        </span>
      </span>
      <span className="h-3 w-px bg-[#E4DDD1]" aria-hidden="true" />
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full bg-[#F26B3A] ring-2 ring-white" aria-hidden="true" />
        <span className="font-mono text-[9.5px] font-medium uppercase leading-none tracking-[0.14em] text-[#5F6E67]">
          Destination
        </span>
      </span>
    </div>
  );
}

const CHIP_CLASS = [
  "inline-flex items-center gap-1.5 rounded-full border border-line/80 bg-card/[0.92] px-2.5 py-1",
  "text-[11px] font-semibold leading-none tracking-[-0.01em] text-ink shadow-[0_10px_24px_-18px_rgba(18,33,27,0.55)]",
].join(" ");

export interface WazeTrafficChipProps {
  /** "active" turns the chip into a toggle; anything else is the honest idle state. */
  active: boolean;
  loading: boolean;
  enabled: boolean;
  jamCount: number;
  onToggle: () => void;
}

export function WazeTrafficChip({
  active,
  loading,
  enabled,
  jamCount,
  onToggle,
}: WazeTrafficChipProps) {
  if (loading || !active) {
    return (
      <span data-testid="map-traffic-status" className={`${CHIP_CLASS} text-muted`}>
        {loading ? "Memuat kemacetan Waze…" : "Kemacetan Waze belum aktif"}
      </span>
    );
  }

  return (
    <button
      type="button"
      data-testid="map-traffic-toggle"
      aria-pressed={enabled}
      onClick={onToggle}
      className={[
        CHIP_CLASS,
        "pointer-events-auto transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest",
        enabled ? "text-ink" : "text-muted",
      ].join(" ")}
    >
      <span
        aria-hidden="true"
        className="size-2 rounded-full"
        style={{ backgroundColor: WAZE_JAM_COLORS[2], opacity: enabled ? 1 : 0.35 }}
      />
      Kemacetan Waze
      <span className="font-mono text-[10px] text-muted">{jamCount}</span>
    </button>
  );
}

export function WazeTrafficLegend() {
  return (
    <div
      data-testid="map-traffic-legend"
      className={[
        "pointer-events-none inline-flex flex-col gap-1 rounded-[14px] border border-line/80 bg-card/[0.92] px-2.5 py-1.5",
        "shadow-[0_10px_24px_-18px_rgba(18,33,27,0.55)]",
      ].join(" ")}
    >
      <div className="flex items-center gap-1" aria-hidden="true">
        {WAZE_JAM_COLORS.map((color, index) => (
          <span
            key={color}
            title={JAM_LEVEL_LABELS[index]}
            className="h-1.5 w-6 rounded-full"
            style={{ backgroundColor: color }}
          />
        ))}
      </div>
      <p className="text-[9.5px] font-medium leading-[1.3] text-muted">
        {JAM_LEVEL_LABELS[0]} → {JAM_LEVEL_LABELS[4]} · warna dari feed Waze for Cities, bukan
        estimasi RuteKita
      </p>
    </div>
  );
}

export function MapAttribution({ waze }: { waze: boolean }) {
  return (
    <p
      data-testid="map-attribution"
      className="pointer-events-none min-w-0 max-w-full truncate rounded-full border border-line/70 bg-card/85 px-2 py-0.5 text-[9.5px] font-medium leading-none text-muted"
    >
      © OpenStreetMap · OpenFreeMap{waze ? " · Waze for Cities" : ""}
    </p>
  );
}

export interface RouteSummaryCardProps {
  origin: CommuterLocation;
  destination: CommuterLocation;
  route: RouteOption | null;
  onPrev?: () => void;
  onNext?: () => void;
  canPrev?: boolean;
  canNext?: boolean;
}

const SWIPE_THRESHOLD_PX = 40;
const NAV_BUTTON_CLASS = [
  "inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-line bg-card text-ink",
  "transition-colors duration-150 hover:bg-sand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
  "focus-visible:outline-forest disabled:cursor-not-allowed disabled:opacity-40 sm:size-8",
].join(" ");

export function RouteSummaryCard({
  origin,
  destination,
  route,
  onPrev,
  onNext,
  canPrev = false,
  canNext = false,
}: RouteSummaryCardProps) {
  const swipeStart = useRef<{ x: number; y: number; id: number } | null>(null);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    swipeStart.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < SWIPE_THRESHOLD_PX || Math.abs(dx) <= Math.abs(dy) * 1.5) return;
    if (dx < 0) onNext?.();
    else onPrev?.();
  };

  const showNav = Boolean(onPrev || onNext);
  const nav = showNav ? (
    <div className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        data-testid="map-summary-prev"
        aria-label="Rute sebelumnya"
        onClick={onPrev}
        disabled={!canPrev}
        className={NAV_BUTTON_CLASS}
      >
        <ChevronLeft className="size-4" strokeWidth={2.4} aria-hidden="true" />
      </button>
      <button
        type="button"
        data-testid="map-summary-next"
        aria-label="Rute berikutnya"
        onClick={onNext}
        disabled={!canNext}
        className={NAV_BUTTON_CLASS}
      >
        <ChevronRight className="size-4" strokeWidth={2.4} aria-hidden="true" />
      </button>
    </div>
  ) : null;

  return (
    <div
      aria-live="polite"
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        swipeStart.current = null;
      }}
      className={[
        "touch-pan-y rounded-[18px] border border-[#E4DDD1]/90 bg-[#FFFDF9]/[0.94] px-3 py-2 text-[#12211B]",
        "shadow-[0_20px_48px_-24px_rgba(18,33,27,0.6)] backdrop-blur-md sm:rounded-[20px] sm:px-4 sm:py-3.5",
      ].join(" ")}
    >
      {route ? (
        <>
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <div className="hidden flex-wrap items-center gap-x-2 gap-y-1 sm:flex">
                <span className="inline-flex items-center gap-1.5 font-mono text-[9.5px] font-medium uppercase leading-none tracking-[0.16em] text-[#B94A1C]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#F26B3A]" aria-hidden="true" />
                  Selected route
                </span>
                <span className="min-w-0 truncate font-mono text-[9.5px] font-medium uppercase leading-none tracking-[0.12em] text-[#5F6E67]">
                  · {route.accommodation}
                </span>
                {route.isOptimal ? (
                  <span className="inline-flex shrink-0 items-center rounded-full bg-[#F2B84B]/[0.28] px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase leading-none tracking-[0.1em] text-[#6B470F]">
                    Optimal
                  </span>
                ) : null}
              </div>

              <div className="flex min-w-0 items-center gap-1.5 sm:hidden">
                <p className="min-w-0 truncate text-[12.5px] font-semibold leading-tight tracking-[-0.01em] text-[#12211B]">
                  {route.title}
                </p>
                <span className="shrink-0 text-[12.5px] font-bold leading-none text-[#12211B]">
                  {formatDuration(route.durationMin)}
                </span>
                <span className="shrink-0 font-mono text-[11.5px] font-medium leading-none text-[#153F35]">
                  {formatRupiah(route.estimatedFareIdr)}
                </span>
              </div>
            </div>
            {nav}
          </div>

          <div className="hidden sm:block">
            <SelectedRouteBody route={route} />
          </div>
        </>
      ) : (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <EmptyRouteBody origin={origin} destination={destination} />
          </div>
          {nav}
        </div>
      )}
    </div>
  );
}

function SelectedRouteBody({ route }: { route: RouteOption }) {
  return (
    <div>
      <p
        className="mt-1.5 truncate text-[14.5px] font-semibold leading-snug tracking-[-0.01em] text-[#12211B] sm:text-[15.5px]"
        title={route.title}
      >
        {route.title}
      </p>

      <div className="mt-2 flex items-end justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="text-[22px] font-bold leading-none tracking-[-0.02em] text-[#12211B] sm:text-[25px]">
            {formatDuration(route.durationMin)}
          </span>
          <span className="text-[12.5px] font-medium leading-none text-[#5F6E67]">
            {formatDistance(route.distanceKm)}
          </span>
        </div>
        <div className="shrink-0 text-right">
          <span className="block font-mono text-[9px] font-medium uppercase leading-none tracking-[0.14em] text-[#5F6E67]">
            Est. fare
          </span>
          <span className="mt-1 block font-mono text-[14.5px] font-medium leading-none text-[#153F35] sm:text-[15.5px]">
            {formatRupiah(route.estimatedFareIdr)}
          </span>
        </div>
      </div>
    </div>
  );
}

function EmptyRouteBody({
  origin,
  destination,
}: {
  origin: CommuterLocation;
  destination: CommuterLocation;
}) {
  return (
    <div className="flex items-center gap-3">
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#153F35]/[0.08] text-[#153F35]"
        aria-hidden="true"
      >
        <RouteIcon className="h-4 w-4" />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-[13.5px] font-semibold leading-snug tracking-[-0.01em] text-[#12211B] sm:text-[14.5px]">
          Choose a route to preview
        </span>
        <span className="mt-0.5 truncate text-[11.5px] font-medium leading-snug text-[#5F6E67]">
          {origin.name} → {destination.name}
        </span>
      </span>
    </div>
  );
}

export function WazeLink({ destination }: { destination?: { lat: number; lng: number } | null }) {
  return (
    <a
      data-testid="map-waze-link"
      href={wazeNavigateUrl(destination)}
      target="_blank"
      rel="noopener noreferrer"
      className={`${CHIP_CLASS} pointer-events-auto text-moss transition-colors duration-150 hover:text-forest`}
    >
      Buka Waze
      <ExternalLink className="size-3" strokeWidth={2.3} aria-hidden="true" />
    </a>
  );
}
