import type { CommutePeriod, MacetStatus, RouteOption } from "@/types/commute";

export type SortKey = "optimal" | "cheapest" | "fastest" | "calmest";
export type DepartureKey = "now" | "0730" | "1730";

export interface SortOption {
  key: SortKey;
  label: string;
  testId: string;
}

export const SORT_OPTIONS: readonly SortOption[] = [
  { key: "optimal", label: "Best overall", testId: "sort-optimal" },
  { key: "cheapest", label: "Cheapest", testId: "sort-cheapest" },
  { key: "fastest", label: "Fastest", testId: "sort-fastest" },
  { key: "calmest", label: "Least macet", testId: "sort-calmest" },
];

export interface DepartureOption {
  key: DepartureKey;
  label: string;
  /** 24-hour "HH:mm" in Asia/Jakarta; omitted for "now". */
  time?: string;
  testId: string;
}

export const DEPARTURE_OPTIONS: readonly DepartureOption[] = [
  { key: "now", label: "Now", testId: "departure-now" },
  { key: "0730", label: "07:30", time: "07:30", testId: "departure-0730" },
  { key: "1730", label: "17:30", time: "17:30", testId: "departure-1730" },
];

export function departureTimeFor(key: DepartureKey): string | undefined {
  return DEPARTURE_OPTIONS.find((option) => option.key === key)?.time;
}

const MACET_RANK: Record<MacetStatus, number> = { low: 0, moderate: 1, high: 2 };

/** Returns a new array ordered for the active sort chip. */
export function sortRoutes(options: readonly RouteOption[], key: SortKey): RouteOption[] {
  const list = [...options];

  switch (key) {
    case "cheapest":
      return list.sort(
        (a, b) =>
          a.estimatedFareIdr - b.estimatedFareIdr ||
          a.durationMin - b.durationMin ||
          b.optimalScore - a.optimalScore,
      );
    case "fastest":
      return list.sort(
        (a, b) =>
          a.durationMin - b.durationMin ||
          a.estimatedFareIdr - b.estimatedFareIdr ||
          b.optimalScore - a.optimalScore,
      );
    case "calmest":
      return list.sort(
        (a, b) =>
          MACET_RANK[a.macetStatus] - MACET_RANK[b.macetStatus] ||
          a.durationMin - b.durationMin ||
          a.estimatedFareIdr - b.estimatedFareIdr,
      );
    case "optimal":
    default:
      // The engine already returns options in "best overall" order; a stable sort keeps its ties.
      return list.sort((a, b) => b.optimalScore - a.optimalScore);
  }
}

export function defaultSelectionId(options: readonly RouteOption[]): string | null {
  return options.find((option) => option.isOptimal)?.id ?? options[0]?.id ?? null;
}

export interface PeriodMeta {
  label: string;
  hint: string;
  isPeak: boolean;
}

export function periodMeta(period: CommutePeriod): PeriodMeta {
  switch (period) {
    case "am-peak":
      return {
        label: "Morning peak",
        hint: "Jam sibuk pagi — estimasi waktu dan tarif dipengaruhi kepadatan berangkat.",
        isPeak: true,
      };
    case "pm-peak":
      return {
        label: "Evening peak",
        hint: "Jam sibuk sore — estimasi waktu dan tarif dipengaruhi kepadatan pulang.",
        isPeak: true,
      };
    case "off-peak":
    default:
      return {
        label: "Off-peak",
        hint: "Di luar jam sibuk — kepadatan relatif rendah.",
        isPeak: false,
      };
  }
}

const PROVIDER_COLORS = [
  "#2f6b57",
  "#f26b3a",
  "#d99a2b",
  "#153f35",
  "#5b9279",
  "#b4532a",
  "#8a6a2f",
] as const;

/** Stable swatch colour for a provider name, so the same operator always gets the same dot. */
export function providerColor(provider: string): string {
  let hash = 0;
  for (let index = 0; index < provider.length; index += 1) {
    hash = (hash * 31 + provider.charCodeAt(index)) >>> 0;
  }
  return PROVIDER_COLORS[hash % PROVIDER_COLORS.length];
}
