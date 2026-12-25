import {
  ArrowRight,
  Award,
  Check,
  ChevronRight,
  Clock3,
  MapPin,
  MoveRight,
  Ruler,
  TrafficCone,
  TrendingUp,
} from "lucide-react";
import { RouteHandoffPanel } from "@/components/RouteHandoff";
import { ShareRouteButton } from "@/components/ShareRouteButton";
import { ScheduleTripButton } from "@/components/scheduled/ScheduleTripButton";
import { providerColor } from "@/components/commuteMeta";
import { modeVisual } from "@/components/visuals";
import { formatClockWib, formatDistance, formatDuration, formatRupiah } from "@/lib/format";
import type { RouteOption } from "@/types/commute";

export interface RouteCardProps {
  option: RouteOption;
  selected: boolean;
  index: number;
  onSelect: (id: string) => void;
  /** Departure label from the results header, shown on the handoff panel when present. */
  departureLabel?: string;
  /** Exact departure instant of the search, used to show departure and arrival clock times. */
  departureIso?: string;
  /** Shareable /routes URL for this option. */
  sharePath?: string;
  /** Trip endpoints of the current search, used by the schedule dialog. */
  originName?: string;
  destinationName?: string;
  originId?: string | null;
  destinationId?: string | null;
}

export function RouteCard({
  option,
  selected,
  index,
  onSelect,
  departureLabel,
  departureIso,
  sharePath,
  originName,
  destinationName,
  originId,
  destinationId,
}: RouteCardProps) {
  const detailId = `route-detail-${option.id}`;
  const [fareMin, fareMax] = option.fareRangeIdr;
  const showHighMacet = option.macetStatus === "high";
  const showHighFare = option.fareAlert;

  const rawProviders = option.providers.length > 0 ? option.providers : [option.provider];
  const providers = rawProviders
    .map((provider) => provider.trim())
    .filter((provider, position, list) => provider.length > 0 && list.indexOf(provider) === position);
  const displayProviders = providers.length > 0 ? providers : ["Rute"];
  const legs = option.legs;
  const transitLegCount = legs.filter((leg) => leg.mode !== "walk").length;
  const transferCount = Math.max(0, transitLegCount - 1);
  const transferLabel = transferCount === 0 ? "Tanpa transit" : `${transferCount} kali transit`;
  const departureClock = departureIso ? formatClockWib(departureIso) : null;
  const arrivalClock = departureIso
    ? formatClockWib(new Date(new Date(departureIso).getTime() + option.durationMin * 60_000).toISOString())
    : null;

  const cardClassName = [
    "rk-rise relative rounded-[22px] border transition-[border-color,box-shadow,background-color] duration-200",
    option.isOptimal ? "bg-[linear-gradient(180deg,#fff6ef_0%,#fffdf9_58%)]" : "bg-card",
    selected
      ? "border-forest shadow-[0_22px_46px_-26px_rgba(21,63,53,0.6)] ring-2 ring-forest ring-offset-2 ring-offset-paper"
      : option.isOptimal
        ? "border-coral/65 shadow-[0_16px_36px_-26px_rgba(215,92,44,0.65)] hover:border-coral hover:shadow-[0_20px_40px_-24px_rgba(215,92,44,0.6)]"
        : "border-line shadow-[0_12px_30px_-24px_rgba(18,33,27,0.4)] hover:border-moss/45 hover:shadow-[0_18px_38px_-26px_rgba(18,33,27,0.5)]",
  ].join(" ");

  return (
    <article
      data-testid="route-card"
      data-route-id={option.id}
      data-optimal={option.isOptimal ? "true" : "false"}
      data-selected={selected ? "true" : "false"}
      className={cardClassName}
      style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}
    >
      <button
        type="button"
        onClick={() => onSelect(option.id)}
        aria-pressed={selected}
        aria-expanded={selected}
        aria-controls={selected ? detailId : undefined}
        className="group block w-full cursor-pointer rounded-[22px] p-4 text-left focus-visible:outline-offset-[-3px] sm:px-5 sm:py-4"
      >
        {/* Title row */}
        <span className="flex items-start justify-between gap-3">
          <span className="block min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {option.isOptimal ? (
                <span
                  data-testid="optimal-badge"
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-coral px-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-ink shadow-[0_8px_16px_-10px_rgba(242,107,58,0.95)]"
                >
                  <Award className="size-3" strokeWidth={2.5} aria-hidden="true" />
                  Best overall
                </span>
              ) : null}
              <span className="rk-eyebrow text-[10px] text-muted">{option.accommodation}</span>
            </span>
            <span
              data-testid={selected ? "selected-route-title" : undefined}
              className="mt-1.5 block text-[17px] font-extrabold leading-snug tracking-[-0.015em] text-ink sm:text-[19px]"
            >
              {option.title}
            </span>
          </span>

          <span
            aria-hidden="true"
            className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full transition-colors duration-150 ${
              selected
                ? "bg-forest text-paper shadow-[0_8px_16px_-10px_rgba(21,63,53,0.9)]"
                : "border-2 border-line bg-card text-transparent group-hover:border-moss/50"
            }`}
          >
            <Check className="size-4" strokeWidth={3} />
          </span>
        </span>

        {/* Departure, estimated arrival, and transfer count at a glance */}
        <span
          data-testid="route-schedule-summary"
          data-transfers={transferCount}
          className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-[14px] border border-line/80 bg-card/80 px-3 py-2"
        >
          {departureClock && arrivalClock ? (
            <>
              <span className="inline-flex items-center gap-1.5 font-mono text-[12px] font-semibold tracking-[-0.01em] text-ink">
                <Clock3 className="size-3.5 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
                <span>
                  <span className="font-sans text-[10px] font-bold uppercase tracking-[0.08em] text-muted">
                    Berangkat{" "}
                  </span>
                  {departureClock}
                </span>
              </span>
              <ArrowRight className="size-3.5 shrink-0 text-coral" strokeWidth={2.5} aria-hidden="true" />
              <span className="font-mono text-[12px] font-semibold tracking-[-0.01em] text-ink">
                <span className="font-sans text-[10px] font-bold uppercase tracking-[0.08em] text-muted">
                  Tiba ±
                </span>
                {arrivalClock}
              </span>
            </>
          ) : null}
          <span
            data-testid="route-transfer-count"
            className="ml-auto inline-flex h-6 shrink-0 items-center rounded-full border border-moss/25 bg-mint/60 px-2.5 text-[11px] font-bold text-forest"
          >
            {transferLabel}
          </span>
        </span>

        {/* Key metrics */}
        <span className="mt-3.5 flex flex-wrap items-start justify-between gap-x-6 gap-y-2.5 sm:gap-x-8">
          <span className="block min-w-0">
            <span className="rk-eyebrow block text-[10px] text-muted">Waktu tempuh</span>
            <span className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-mono text-[20px] font-medium leading-none tracking-[-0.03em] text-ink sm:text-[25px]">
                {formatDuration(option.durationMin)}
              </span>
              <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-muted">
                <Ruler className="size-3" strokeWidth={2.25} aria-hidden="true" />
                {formatDistance(option.distanceKm)}
              </span>
            </span>
          </span>

          <span className="block min-w-0 sm:text-right">
            <span className="rk-eyebrow block text-[10px] text-muted">Estimasi tarif</span>
            <span className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 sm:justify-end">
              <span className="font-mono text-[20px] font-medium leading-none tracking-[-0.03em] text-ink sm:text-[25px]">
                {formatRupiah(option.estimatedFareIdr)}
              </span>
              <span className="text-[11.5px] font-semibold text-muted">
                <span className="sr-only">Rentang tarif estimasi </span>
                {formatRupiah(fareMin)}–{formatRupiah(fareMax)}
              </span>
            </span>
          </span>
        </span>

        {/* Providers + compact leg strip */}
        <span className="mt-3.5 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-4">
          <span className="flex flex-wrap items-center gap-1.5">
            {displayProviders.map((provider) => (
              <span
                key={provider}
                className="inline-flex h-6 max-w-full items-center gap-1.5 rounded-full border border-line bg-card/90 px-2.5 text-[11px] font-bold text-ink/80"
              >
                <span
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: providerColor(provider) }}
                  aria-hidden="true"
                />
                <span className="truncate">{provider}</span>
              </span>
            ))}
          </span>

          {legs.length > 0 ? (
            <span className="flex flex-wrap items-center gap-1" aria-hidden="true">
              {legs.map((leg, legIndex) => {
                const visual = modeVisual(leg.mode);
                const ModeIcon = visual.Icon;
                const shortLabel = leg.provider.trim() || visual.label;

                return (
                  <span key={`${leg.id}-${legIndex}`} className="inline-flex items-center gap-1">
                    {legIndex > 0 ? (
                      <ChevronRight
                        className="size-3 shrink-0 text-ink/30"
                        strokeWidth={2.5}
                      />
                    ) : null}
                    <span className="inline-flex h-7 max-w-[148px] items-center gap-1.5 rounded-[10px] border border-line/90 bg-sand px-2 text-[11px] font-bold text-ink/80">
                      <span
                        className={`flex size-[18px] shrink-0 items-center justify-center rounded-[6px] ${visual.tile}`}
                      >
                        <ModeIcon className="size-3" strokeWidth={2.4} />
                      </span>
                      <span className="truncate">{shortLabel}</span>
                    </span>
                  </span>
                );
              })}
            </span>
          ) : null}
        </span>

        {/* High macet / high fare alerts stay on the collapsed card so they are scannable at a glance */}
        {showHighMacet || showHighFare ? (
          <span className="mt-3.5 flex flex-col gap-2">
            {showHighMacet ? (
              <span className="flex flex-wrap items-start gap-x-2 gap-y-1.5 rounded-[14px] border border-amber/70 bg-[#fdf2da] px-3 py-2">
                <span
                  data-testid="high-macet-badge"
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-amber/80 bg-card/75 px-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-[#7a4d07]"
                >
                  <TrafficCone className="size-3" strokeWidth={2.4} aria-hidden="true" />
                  High macet
                </span>
                <span
                  data-testid="macet-reason"
                  className="min-w-0 flex-1 basis-[170px] text-[12px] font-medium leading-relaxed text-[#6b4a12]"
                >
                  {option.macetReason}
                </span>
              </span>
            ) : null}
            {showHighFare ? (
              <span className="flex flex-wrap items-start gap-x-2 gap-y-1.5 rounded-[14px] border border-coral/40 bg-[#fdeade] px-3 py-2">
                <span
                  data-testid="high-fare-badge"
                  data-level={option.fareLevel}
                  title={option.fareLevel === "high" ? "Tarif tinggi" : "Tarif meningkat"}
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-coral/55 bg-card/75 px-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-[#9c3d17]"
                >
                  <TrendingUp className="size-3" strokeWidth={2.4} aria-hidden="true" />
                  High fare
                </span>
                <span
                  data-testid="fare-reason"
                  className="min-w-0 flex-1 basis-[170px] text-[12px] font-medium leading-relaxed text-[#7a3a1c]"
                >
                  {option.fareReason}
                </span>
              </span>
            ) : null}
          </span>
        ) : null}
      </button>

      {/* Save and share stay outside the selection button so they never toggle the card */}
      {originName && destinationName ? (
        <div className="flex flex-wrap items-center gap-2 px-4 pb-4 sm:px-5">
          <ScheduleTripButton
            originName={originName}
            destinationName={destinationName}
            originId={originId}
            destinationId={destinationId}
            routeId={option.id}
            routeTitle={option.title}
            estimatedFareIdr={option.estimatedFareIdr}
            durationMin={option.durationMin}
          />
          {sharePath ? (
            <ShareRouteButton
              path={sharePath}
              title={`${option.title}: ${originName} ke ${destinationName}`}
              testId={`share-route-${option.id}`}
            />
          ) : null}
        </div>
      ) : null}

      {/* Handoff stays outside the selection button so its link and copy button never toggle the card */}
      {selected && option.handoff ? (
        <RouteHandoffPanel
          handoff={option.handoff}
          departureLabel={departureLabel}
          onSelect={() => onSelect(option.id)}
        />
      ) : null}

      {/* Expanded detail for the route currently drawn on the map */}
      {selected ? (
        <div
          id={detailId}
          className="rk-detail border-t border-dashed border-line px-4 pb-4 pt-4 sm:px-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <p className="rk-eyebrow text-[10px] text-moss">Rincian perjalanan</p>
            <p className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-forest">
              <MapPin className="size-3" strokeWidth={2.4} aria-hidden="true" />
              Tampil di peta
            </p>
          </div>

          {legs.length > 0 ? (
            <ol className="mt-3.5">
              {legs.map((leg, legIndex) => {
                const visual = modeVisual(leg.mode);
                const ModeIcon = visual.Icon;
                const isLast = legIndex === legs.length - 1;

                return (
                  <li key={`${leg.id}-${legIndex}`} className="relative flex gap-3 pb-4 last:pb-0">
                    {!isLast ? (
                      <span
                        className="absolute bottom-0 left-[13px] top-8 w-px bg-line"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span
                      className={`relative z-10 mt-px flex size-[27px] shrink-0 items-center justify-center rounded-[9px] ${visual.tile}`}
                      aria-hidden="true"
                    >
                      <ModeIcon className="size-[15px]" strokeWidth={2.3} />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-x-3 gap-y-1">
                        <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px] font-bold leading-snug text-ink">
                          <span>{leg.from}</span>
                          <MoveRight
                            className="size-3.5 shrink-0 text-coral"
                            strokeWidth={2.4}
                            aria-hidden="true"
                          />
                          <span>{leg.to}</span>
                        </p>
                        <span className="shrink-0 pt-px font-mono text-[12px] font-medium text-ink/85">
                          {formatDuration(leg.durationMin)}
                        </span>
                      </div>

                      <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] font-medium text-muted">
                        {leg.provider.trim() ? (
                          <>
                            <span className="inline-flex items-center gap-1.5 font-bold text-ink/75">
                              <span
                                className="size-1.5 rounded-full"
                                style={{ backgroundColor: visual.dot }}
                                aria-hidden="true"
                              />
                              {leg.provider}
                            </span>
                            <span className="text-ink/25" aria-hidden="true">
                              ·
                            </span>
                          </>
                        ) : null}
                        <span>{visual.label}</span>
                        <span className="text-ink/25" aria-hidden="true">
                          ·
                        </span>
                        <span>{formatDistance(leg.distanceKm)}</span>
                        <span className="text-ink/25" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono text-[11px] text-ink/80">
                          {formatRupiah(leg.fareIdr)}
                        </span>
                      </p>

                      {leg.note ? (
                        <p className="mt-1 text-[12px] leading-relaxed text-muted">{leg.note}</p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : null}

          {option.summary.trim() ? (
            <p className="mt-1 rounded-[14px] border border-line/80 bg-sand px-3.5 py-2.5 text-[12.5px] leading-relaxed text-ink/80">
              {option.summary}
            </p>
          ) : null}

          <dl className="mt-3 grid grid-cols-3 gap-2 rounded-[14px] border border-line/70 px-3.5 py-2.5">
            <div>
              <dt className="rk-eyebrow text-[9.5px] text-muted">Total waktu</dt>
              <dd className="mt-1 font-mono text-[13px] font-medium text-ink">
                {formatDuration(option.durationMin)}
              </dd>
            </div>
            <div>
              <dt className="rk-eyebrow text-[9.5px] text-muted">Jarak</dt>
              <dd className="mt-1 font-mono text-[13px] font-medium text-ink">
                {formatDistance(option.distanceKm)}
              </dd>
            </div>
            <div>
              <dt className="rk-eyebrow text-[9.5px] text-muted">Tarif est.</dt>
              <dd className="mt-1 font-mono text-[13px] font-medium text-ink">
                {formatRupiah(option.estimatedFareIdr)}
              </dd>
            </div>
          </dl>
        </div>
      ) : null}
    </article>
  );
}
