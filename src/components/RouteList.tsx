"use client";

import { useMemo } from "react";
import {
  ArrowRight,
  Award,
  CalendarDays,
  Coins,
  Info,
  Leaf,
  ListFilter,
  LoaderCircle,
  Timer,
  type LucideIcon,
} from "lucide-react";
import { RouteCard } from "@/components/RouteCard";
import {
  SORT_OPTIONS,
  periodMeta,
  sortRoutes,
  type SortKey,
} from "@/components/commuteMeta";
import { formatClockWib, formatDateWib } from "@/lib/format";
import type { RouteSearchResponse } from "@/types/commute";

interface RouteListProps {
  result: RouteSearchResponse | null;
  selectedRouteId: string | null;
  sortKey: SortKey;
  isLoading: boolean;
  onSelectRoute: (id: string) => void;
  onSortChange: (key: SortKey) => void;
}

const SORT_ICONS: Record<SortKey, LucideIcon> = {
  optimal: Award,
  cheapest: Coins,
  fastest: Timer,
  calmest: Leaf,
};

export function RouteList({
  result,
  selectedRouteId,
  sortKey,
  isLoading,
  onSelectRoute,
  onSortChange,
}: RouteListProps) {
  const sortedOptions = useMemo(
    () => (result ? sortRoutes(result.options, sortKey) : []),
    [result, sortKey],
  );

  const hasResults = result !== null && result.options.length > 0;

  return (
    <div className="flex flex-col gap-3">
      {isLoading ? <ResultsLoading hasResults={hasResults} /> : null}

      {result ? (
        <>
          <ResultsHeader result={result} sortKey={sortKey} onSortChange={onSortChange} />

          <div
            key={result.generatedAt}
            aria-busy={isLoading || undefined}
            className={`flex flex-col gap-3 transition-[opacity,filter] duration-200 ${
              isLoading ? "opacity-55 saturate-[0.85]" : ""
            }`}
          >
            {sortedOptions.map((option, index) => (
              <RouteCard
                key={option.id}
                option={option}
                index={index}
                selected={option.id === selectedRouteId}
                onSelect={onSelectRoute}
                departureLabel={result.metrics.departureLabel}
                originName={result.origin.name}
                destinationName={result.destination.name}
                originId={result.origin.id}
                destinationId={result.destination.id}
              />
            ))}
            {sortedOptions.length === 0 ? <EmptyResults /> : null}
          </div>

          <p className="mt-1 flex items-start gap-1.5 px-1 text-[11.5px] leading-relaxed text-muted">
            <Info className="mt-px size-3.5 shrink-0 text-moss" strokeWidth={2.25} aria-hidden="true" />
            <span>{result.disclaimer}</span>
          </p>
        </>
      ) : isLoading ? (
        <SkeletonList />
      ) : (
        <EmptyPrompt />
      )}
    </div>
  );
}

interface ResultsHeaderProps {
  result: RouteSearchResponse;
  sortKey: SortKey;
  onSortChange: (key: SortKey) => void;
}

function ResultsHeader({ result, sortKey, onSortChange }: ResultsHeaderProps) {
  const count = result.options.length;
  const period = periodMeta(result.metrics.period);
  const timeLabel = result.metrics.departureLabel.trim() || formatClockWib(result.metrics.departureTime);
  const dateLabel = formatDateWib(result.metrics.departureTime);

  return (
    <header className="rounded-[24px] border border-line bg-card px-4 py-4 shadow-soft sm:px-5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2.5">
        <div className="min-w-0">
          <p className="rk-eyebrow text-[10px] text-moss">Rencana perjalanan</p>
          <h2
            data-testid="results-count"
            aria-live="polite"
            aria-atomic="true"
            className="mt-1.5 text-[22px] font-extrabold leading-tight tracking-[-0.025em] text-ink sm:text-[25px]"
          >
            {count} rute ditemukan
          </h2>
        </div>

        <span
          title={period.hint}
          className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-3 font-mono text-[10px] font-medium uppercase tracking-[0.1em] ${
            period.isPeak
              ? "border-amber/70 bg-[#fdf2da] text-[#7a4d07]"
              : "border-moss/25 bg-mint/60 text-forest"
          }`}
        >
          <span
            className={`size-1.5 rounded-full ${period.isPeak ? "bg-[#d08f1e]" : "bg-moss"}`}
            aria-hidden="true"
          />
          {period.label}
        </span>
      </div>

      <div className="mt-3 flex flex-col gap-2 rounded-[16px] border border-line/80 bg-sand px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-[13.5px] font-bold leading-snug text-ink">
          <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
            <span
              className="size-2.5 shrink-0 rounded-full border-[3px] border-forest bg-card"
              aria-hidden="true"
            />
            <span className="truncate" title={result.origin.name}>
              {result.origin.name}
            </span>
          </span>
          <ArrowRight
            className="size-3.5 shrink-0 text-coral"
            strokeWidth={2.5}
            aria-hidden="true"
          />
          <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
            <span className="size-2.5 shrink-0 rotate-45 rounded-[2px] bg-coral" aria-hidden="true" />
            <span className="truncate" title={result.destination.name}>
              {result.destination.name}
            </span>
          </span>
        </p>

        <p className="flex shrink-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[10.5px] font-medium uppercase tracking-[0.08em] text-muted">
          <CalendarDays className="size-3.5 text-moss" strokeWidth={2.25} aria-hidden="true" />
          <span>{dateLabel}</span>
          <span className="text-ink/30" aria-hidden="true">
            ·
          </span>
          <span className="text-ink/80">{timeLabel}</span>
        </p>
      </div>

      {result.dataSources ? (
        <p
          data-testid="data-sources"
          className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[9.5px] font-medium uppercase tracking-[0.1em] text-muted"
        >
          <span className="text-ink/55">Sumber data</span>
          <span className="rounded-full border border-line bg-card px-2 py-0.5">
            {result.dataSources.routing === "heuristic"
              ? "Jalan · estimasi offline"
              : `Jalan · OpenStreetMap (${result.dataSources.routing})`}
          </span>
          <span className="rounded-full border border-line bg-card px-2 py-0.5">
            {result.dataSources.transit === "gtfs"
              ? "Angkutan umum · jadwal GTFS"
              : "Angkutan umum · estimasi"}
          </span>
          <span className="rounded-full border border-line bg-card px-2 py-0.5">
            {result.dataSources.geocoding === "osm" ? "Lokasi · OpenStreetMap" : "Lokasi · kurasi"}
          </span>
        </p>
      ) : null}

      <div className="mt-3.5 flex flex-wrap items-center gap-x-2 gap-y-2">
        <span className="rk-eyebrow mr-0.5 inline-flex items-center gap-1.5 text-[10px] text-muted">
          <ListFilter className="size-3.5 text-moss" strokeWidth={2.25} aria-hidden="true" />
          Urutkan
        </span>
        <div role="group" aria-label="Urutkan rute" className="flex flex-wrap items-center gap-1.5">
          {SORT_OPTIONS.map((option) => {
            const Icon = SORT_ICONS[option.key];
            const active = sortKey === option.key;

            return (
              <button
                key={option.key}
                type="button"
                data-testid={option.testId}
                aria-pressed={active}
                onClick={() => onSortChange(option.key)}
                className={`inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-bold transition-colors duration-150 md:h-9 ${
                  active
                    ? "border-forest bg-forest text-paper shadow-[0_10px_18px_-14px_rgba(21,63,53,0.9)]"
                    : "border-line bg-card text-ink/75 hover:border-moss/40 hover:bg-mint/50 hover:text-ink"
                }`}
              >
                <Icon
                  className={`size-3.5 ${active ? "text-amber" : "text-muted"}`}
                  strokeWidth={2.25}
                  aria-hidden="true"
                />
                {option.label}
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
}

function ResultsLoading({ hasResults }: { hasResults: boolean }) {
  return (
    <div
      data-testid="results-loading"
      role="status"
      aria-live="polite"
      className="flex items-center gap-2.5 rounded-[18px] border border-moss/25 bg-mint/70 px-4 py-3 text-[12.5px] font-bold text-forest sm:text-[13px]"
    >
      <LoaderCircle className="size-4 shrink-0 animate-spin" strokeWidth={2.4} aria-hidden="true" />
      <span>
        {hasResults
          ? "Menghitung ulang rute… hasil sebelumnya tetap ditampilkan."
          : "Mencari rute terbaik untukmu…"}
      </span>
    </div>
  );
}

function SkeletonList() {
  return (
    <div className="flex flex-col gap-3" aria-hidden="true">
      {[0, 1, 2].map((item) => (
        <div key={item} className="rk-shimmer rounded-[22px] border border-line p-5">
          <div className="h-3 w-24 rounded-full bg-line/80" />
          <div className="mt-3 h-5 w-2/3 rounded-full bg-line/80" />
          <div className="mt-5 flex gap-8">
            <div className="h-7 w-24 rounded-lg bg-line/80" />
            <div className="h-7 w-28 rounded-lg bg-line/80" />
          </div>
          <div className="mt-5 h-6 w-1/2 rounded-full bg-line/70" />
        </div>
      ))}
    </div>
  );
}

function EmptyResults() {
  return (
    <div className="rounded-[22px] border border-dashed border-line bg-card px-5 py-8 text-center">
      <p className="text-[15px] font-extrabold tracking-[-0.01em] text-ink">
        Belum ada rute untuk kombinasi ini
      </p>
      <p className="mx-auto mt-1.5 max-w-[42ch] text-[13px] leading-relaxed text-muted">
        Coba titik asal atau tujuan lain, atau ganti waktu berangkat.
      </p>
    </div>
  );
}

function EmptyPrompt() {
  return (
    <div className="rounded-[24px] border border-dashed border-line bg-card px-5 py-10 text-center">
      <p className="rk-eyebrow text-[10px] text-moss">Siap dicari</p>
      <p className="mt-2 text-[17px] font-extrabold tracking-[-0.015em] text-ink">
        Pilih asal dan tujuan untuk mulai membandingkan
      </p>
      <p className="mx-auto mt-1.5 max-w-[46ch] text-[13px] leading-relaxed text-muted">
        Ketik nama stasiun, kawasan, atau landmark — atau pakai salah satu contoh cepat di atas.
      </p>
    </div>
  );
}
