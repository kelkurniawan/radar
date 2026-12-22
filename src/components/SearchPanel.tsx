"use client";

import {
  ArrowUpDown,
  ArrowUpRight,
  Clock3,
  LoaderCircle,
  Search,
  Sparkles,
  Sunrise,
  Sunset,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { LocationCombobox } from "@/components/LocationCombobox";
import { DEPARTURE_OPTIONS, type DepartureKey } from "@/components/commuteMeta";
import { formatAddress, hasAddressParts } from "@/lib/address/indonesian";
import type { CommuterLocation, IndonesianAddress, QuickSample } from "@/types/commute";

export type InvalidField = "origin" | "destination" | null;

export interface SearchPanelProps {
  locations: readonly CommuterLocation[];
  samples: readonly QuickSample[];
  originText: string;
  destinationText: string;
  originSelectedId: string | null;
  destinationSelectedId: string | null;
  departureKey: DepartureKey;
  isLoading: boolean;
  invalidField: InvalidField;
  /** Structured address of the selected place, when the geocoder or the user provided one. */
  originAddress?: IndonesianAddress | null;
  destinationAddress?: IndonesianAddress | null;
  onOriginChange: (text: string) => void;
  onDestinationChange: (text: string) => void;
  onOriginSelect: (location: CommuterLocation) => void;
  onDestinationSelect: (location: CommuterLocation) => void;
  onSwap: () => void;
  onDepartureChange: (key: DepartureKey) => void;
  onSubmit: () => void;
  onSampleSelect: (sample: QuickSample) => void;
}

const DEPARTURE_ICONS: Record<DepartureKey, LucideIcon> = {
  now: Zap,
  "0730": Sunrise,
  "1730": Sunset,
};

interface AddressBlockProps {
  /** "origin" or "destination"; also prefixes the DOM ids and test ids. */
  id: string;
  address: IndonesianAddress | null | undefined;
}

/** Read-only resolved address under a picked place; renders nothing when there is none. */
function AddressBlock({ id, address }: AddressBlockProps) {
  const line = address && hasAddressParts(address) ? formatAddress(address) : "";
  const approximate = address?.approximate === true;
  if (!line && !approximate) return null;

  return (
    <div
      data-testid={`${id}-address`}
      className="mt-1.5 rounded-[12px] border border-line/80 bg-sand/70 px-3 py-2"
    >
      {line ? (
        <p data-testid={`${id}-address-line`} className="text-[11.5px] leading-snug text-muted">
          {line}
        </p>
      ) : null}
      {approximate ? (
        <p className="mt-0.5 text-[11px] font-medium leading-snug text-coral">
          Nomor rumah tidak ditemukan — titik di jalan
        </p>
      ) : null}
    </div>
  );
}

export function SearchPanel({
  locations,
  samples,
  originText,
  destinationText,
  originSelectedId,
  destinationSelectedId,
  departureKey,
  isLoading,
  invalidField,
  originAddress = null,
  destinationAddress = null,
  onOriginChange,
  onDestinationChange,
  onOriginSelect,
  onDestinationSelect,
  onSwap,
  onDepartureChange,
  onSubmit,
  onSampleSelect,
}: SearchPanelProps) {
  return (
    <div className="rk-rise rounded-[26px] border border-line bg-card p-4 shadow-panel sm:p-5 lg:p-6">
      <form
        data-testid="search-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2.5 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:gap-x-3">
          <div className="order-1 min-w-0 md:col-start-1 md:row-start-1">
            <LocationCombobox
              id="origin"
              label="Asal"
              placeholder="Alamat, stasiun, tempat di Indonesia…"
              value={originText}
              selectedId={originSelectedId}
              locations={locations}
              tone="origin"
              inputTestId="origin-input"
              invalid={invalidField === "origin"}
              onChange={onOriginChange}
              onSelect={onOriginSelect}
            />
            {originSelectedId ? (
              <AddressBlock
                key={`origin-${originSelectedId}`}
                id="origin"
                address={originAddress}
              />
            ) : null}
          </div>

          <button
            type="button"
            data-testid="swap-button"
            onClick={onSwap}
            aria-label="Tukar asal dan tujuan"
            title="Tukar asal dan tujuan"
            className="order-2 row-span-2 flex size-11 shrink-0 items-center justify-center justify-self-center rounded-full border border-line bg-card text-forest shadow-[0_10px_20px_-14px_rgba(18,33,27,0.5)] transition-[background-color,border-color,transform] duration-150 hover:border-moss/50 hover:bg-mint active:scale-95 md:col-start-2 md:row-span-1 md:row-start-1"
          >
            <ArrowUpDown className="size-[18px] md:rotate-90" strokeWidth={2.25} aria-hidden="true" />
          </button>

          <div className="order-3 min-w-0 md:col-start-3 md:row-start-1">
            <LocationCombobox
              id="destination"
              label="Tujuan"
              placeholder="Alamat, stasiun, tempat di Indonesia…"
              value={destinationText}
              selectedId={destinationSelectedId}
              locations={locations}
              tone="destination"
              inputTestId="destination-input"
              invalid={invalidField === "destination"}
              onChange={onDestinationChange}
              onSelect={onDestinationSelect}
            />
            {destinationSelectedId ? (
              <AddressBlock
                key={`destination-${destinationSelectedId}`}
                id="destination"
                address={destinationAddress}
              />
            ) : null}
          </div>
        </div>

        <div className="mt-3.5 flex flex-col gap-3 sm:mt-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div role="group" aria-label="Waktu berangkat" className="flex flex-wrap items-center gap-2">
            <span className="rk-eyebrow mr-0.5 inline-flex items-center gap-1.5 text-[10px] text-muted">
              <Clock3 className="size-3.5 text-moss" strokeWidth={2.25} aria-hidden="true" />
              Berangkat
            </span>
            {DEPARTURE_OPTIONS.map((option) => {
              const active = option.key === departureKey;
              const Icon = DEPARTURE_ICONS[option.key];
              return (
                <button
                  key={option.key}
                  type="button"
                  data-testid={option.testId}
                  aria-pressed={active}
                  onClick={() => onDepartureChange(option.key)}
                  className={`inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-bold transition-[background-color,border-color,color,box-shadow] duration-150 ${
                    active
                      ? "border-forest bg-forest text-paper shadow-[0_10px_20px_-14px_rgba(21,63,53,0.9)]"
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
            <span className="hidden font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted sm:inline">
              WIB
            </span>
          </div>

          <button
            type="submit"
            data-testid="search-button"
            aria-busy={isLoading}
            className="inline-flex h-12 w-full shrink-0 items-center justify-center gap-2 rounded-[16px] bg-coral px-6 text-[14.5px] font-extrabold tracking-[-0.01em] text-ink shadow-[0_16px_30px_-16px_rgba(242,107,58,0.9)] transition-[background-color,box-shadow,transform] duration-150 hover:bg-[#e85f2e] hover:shadow-[0_18px_34px_-14px_rgba(242,107,58,0.85)] active:translate-y-px sm:w-auto sm:min-w-[152px]"
          >
            {isLoading ? (
              <LoaderCircle className="size-[18px] animate-spin" strokeWidth={2.4} aria-hidden="true" />
            ) : (
              <Search className="size-[18px]" strokeWidth={2.5} aria-hidden="true" />
            )}
            <span>{isLoading ? "Mencari rute…" : "Cari rute"}</span>
          </button>
        </div>

        {samples.length > 0 ? (
          <div className="mt-4 flex flex-col gap-2.5 border-t border-line/80 pt-4 sm:flex-row sm:items-center sm:gap-3">
            <span className="rk-eyebrow inline-flex shrink-0 items-center gap-1.5 text-[10px] text-muted">
              <Sparkles className="size-3.5 text-coral" strokeWidth={2.25} aria-hidden="true" />
              Coba cepat
            </span>
            <div className="flex min-w-0 flex-wrap gap-2">
              {samples.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  data-testid={`sample-${sample.id}`}
                  onClick={() => onSampleSelect(sample)}
                  title={sample.detail}
                  className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-full border border-line bg-sand px-3.5 py-1.5 text-left text-[12.5px] font-bold text-ink/85 transition-[background-color,border-color] duration-150 hover:border-moss/45 hover:bg-mint/60 hover:text-ink"
                >
                  <span className="truncate">{sample.label}</span>
                  <span className="hidden max-w-[190px] truncate text-[11.5px] font-medium text-muted md:inline">
                    {sample.detail}
                  </span>
                  <ArrowUpRight
                    className="size-3.5 shrink-0 text-muted"
                    strokeWidth={2.25}
                    aria-hidden="true"
                  />
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </form>
    </div>
  );
}
