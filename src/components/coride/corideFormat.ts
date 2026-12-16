import { formatClockWib, formatDateWib } from "@/lib/format";
import type { CoRidePostStatus, CoRideRequestStatus } from "@/types/coride";

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** Formats an instant as `YYYY-MM-DDTHH:mm` (Asia/Jakarta wall time) for a datetime-local input. */
export function toWibInputValue(date: Date): string {
  const shifted = new Date(date.getTime() + WIB_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}T${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`;
}

/** Default departure for the create form: two hours ahead, rounded up to the next half hour (WIB). */
export function nextDefaultDeparture(now: Date = new Date()): string {
  const step = 30 * 60 * 1000;
  const target = Math.ceil((now.getTime() + 2 * 60 * 60 * 1000) / step) * step;
  return toWibInputValue(new Date(target));
}

export function formatDepartureWib(iso: string): string {
  return `${formatDateWib(iso)} · ${formatClockWib(iso)}`;
}

export const REQUEST_STATUS_LABELS: Record<CoRideRequestStatus, string> = {
  pending: "Menunggu",
  accepted: "Diterima",
  declined: "Ditolak",
};

export const POST_STATUS_LABELS: Record<CoRidePostStatus, string> = {
  open: "Buka",
  full: "Penuh",
};

export function requestChipClass(status: CoRideRequestStatus): string {
  if (status === "accepted") {
    return "inline-flex h-6 shrink-0 items-center rounded-full bg-mint px-2.5 text-[11px] font-bold text-forest";
  }
  if (status === "declined") {
    return "inline-flex h-6 shrink-0 items-center rounded-full bg-[#fde3d7] px-2.5 text-[11px] font-bold text-[#b4421c]";
  }
  return "inline-flex h-6 shrink-0 items-center rounded-full bg-[#fcefd3] px-2.5 text-[11px] font-bold text-[#845608]";
}

export function postChipClass(status: CoRidePostStatus): string {
  if (status === "full") {
    return "inline-flex h-6 shrink-0 items-center rounded-full bg-[#fde3d7] px-2.5 text-[11px] font-bold text-[#b4421c]";
  }
  return "inline-flex h-6 shrink-0 items-center rounded-full bg-mint px-2.5 text-[11px] font-bold text-forest";
}
