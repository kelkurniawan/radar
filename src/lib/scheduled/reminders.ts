import type { ScheduledTrip, ScheduledTripStatus } from "@/types/scheduled";

export const REMINDER_LEAD_MIN = 5;
export const REMINDER_LEAD_MAX = 1440;
export const REMINDER_LEAD_OPTIONS = [15, 30, 60, 120] as const;
/** A reminder still fires when the poll missed the departure by up to this long. */
export const REMINDER_GRACE_MS = 15 * 60 * 1000;
export const SCHEDULED_TEXT_MAX = 160;
export const SCHEDULED_NOTE_MAX = 500;

const MINUTE_MS = 60 * 1000;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

const STATUSES: readonly ScheduledTripStatus[] = ["upcoming", "done", "cancelled"];
const DAY_LABELS = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"] as const;
const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
] as const;

const NAIVE_INSTANT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
const OFFSET_INSTANT =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1970 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/**
 * Parses a departure instant. `YYYY-MM-DDTHH:mm[:ss]` without a zone is Asia/Jakarta wall time
 * (UTC+7, no DST); anything else must carry an explicit offset. Returns epoch milliseconds or null.
 */
export function parseInstant(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (value.length === 0 || value.length > 64) return null;

  const naive = NAIVE_INSTANT.exec(value);
  if (naive) {
    const year = Number(naive[1]);
    const month = Number(naive[2]);
    const day = Number(naive[3]);
    const hour = Number(naive[4]);
    const minute = Number(naive[5]);
    const second = naive[6] ? Number(naive[6]) : 0;
    if (!isValidCalendarDate(year, month, day) || hour > 23 || minute > 59 || second > 59) {
      return null;
    }
    return Date.UTC(year, month - 1, day, hour, minute, second) - WIB_OFFSET_MS;
  }

  const offset = OFFSET_INSTANT.exec(value);
  if (!offset) return null;
  const year = Number(offset[1]);
  const month = Number(offset[2]);
  const day = Number(offset[3]);
  const hour = Number(offset[4]);
  const minute = Number(offset[5]);
  const second = offset[6] ? Number(offset[6]) : 0;
  const millis = offset[7] ? Number(offset[7].padEnd(3, "0")) : 0;
  if (
    !isValidCalendarDate(year, month, day) ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return null;
  }
  const zone = offset[8];
  let offsetMinutes = 0;
  if (zone !== "Z") {
    const sign = zone.startsWith("-") ? -1 : 1;
    const digits = zone.slice(1).replace(":", "");
    const zoneHours = Number(digits.slice(0, 2));
    const zoneMinutes = Number(digits.slice(2, 4));
    if (zoneHours > 14 || zoneMinutes > 59) return null;
    offsetMinutes = sign * (zoneHours * 60 + zoneMinutes);
  }
  const ms = Date.UTC(year, month - 1, day, hour, minute, second, millis) - offsetMinutes * MINUTE_MS;
  return Number.isFinite(ms) ? ms : null;
}

/** Same as {@link parseInstant} but returns a normalised ISO string. */
export function toIsoInstant(raw: unknown): string | null {
  const ms = parseInstant(raw);
  return ms === null ? null : new Date(ms).toISOString();
}

function requiredText(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (value.length === 0 || value.length > max) return null;
  return value;
}

/** `undefined` means "present but not a usable string". */
function optionalText(raw: unknown, max: number): string | null | undefined {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") return undefined;
  const value = raw.trim();
  if (value.length > max) return undefined;
  return value;
}

export function isScheduledTripStatus(value: unknown): value is ScheduledTripStatus {
  return typeof value === "string" && (STATUSES as readonly string[]).includes(value);
}

/**
 * Validates and normalises one record from the API, the store, or local storage.
 * Returns null instead of throwing so a single bad record never breaks a whole list.
 */
export function parseScheduledTrip(raw: unknown): ScheduledTrip | null {
  if (!isRecord(raw)) return null;

  const id = requiredText(raw.id, SCHEDULED_TEXT_MAX);
  const originName = requiredText(raw.originName, SCHEDULED_TEXT_MAX);
  const destinationName = requiredText(raw.destinationName, SCHEDULED_TEXT_MAX);
  const routeId = requiredText(raw.routeId, SCHEDULED_TEXT_MAX);
  const routeTitle = requiredText(raw.routeTitle, SCHEDULED_TEXT_MAX);
  if (!id || !originName || !destinationName || !routeId || !routeTitle) return null;

  const departureAt = toIsoInstant(raw.departureAt);
  const createdAt = toIsoInstant(raw.createdAt);
  if (!departureAt || !createdAt) return null;

  const lead = raw.reminderLeadMin;
  if (
    typeof lead !== "number" ||
    !Number.isInteger(lead) ||
    lead < REMINDER_LEAD_MIN ||
    lead > REMINDER_LEAD_MAX
  ) {
    return null;
  }

  if (!isScheduledTripStatus(raw.status)) return null;

  const originId = optionalText(raw.originId, SCHEDULED_TEXT_MAX);
  const destinationId = optionalText(raw.destinationId, SCHEDULED_TEXT_MAX);
  if (originId === undefined || destinationId === undefined) return null;

  let notifiedAt: string | null = null;
  if (raw.notifiedAt !== undefined && raw.notifiedAt !== null) {
    notifiedAt = toIsoInstant(raw.notifiedAt);
    if (!notifiedAt) return null;
  }

  const userId = typeof raw.userId === "string" ? raw.userId.trim() : "";
  const note = typeof raw.note === "string" ? raw.note.trim().slice(0, SCHEDULED_NOTE_MAX) : "";

  return {
    id,
    userId,
    originId,
    originName,
    destinationId,
    destinationName,
    routeId,
    routeTitle,
    departureAt,
    reminderLeadMin: lead,
    note,
    status: raw.status,
    createdAt,
    notifiedAt,
  };
}

/** Epoch ms at which the reminder for this trip should fire, or null when it never should. */
export function nextReminderAt(trip: ScheduledTrip): number | null {
  if (trip.status !== "upcoming") return null;
  const departureMs = parseInstant(trip.departureAt);
  if (departureMs === null) return null;
  return departureMs - trip.reminderLeadMin * MINUTE_MS;
}

function departureMs(trip: ScheduledTrip): number {
  return parseInstant(trip.departureAt) ?? Number.POSITIVE_INFINITY;
}

/**
 * Trips whose reminder window is open right now: the reminder moment has passed, the departure is
 * not older than the grace period, and the trip has not been announced yet.
 */
export function dueReminders<T extends ScheduledTrip>(
  trips: readonly T[],
  nowMs: number,
  alreadyNotified: ReadonlySet<string>,
): T[] {
  const due: T[] = [];
  for (const trip of trips) {
    if (trip.status !== "upcoming") continue;
    if (trip.notifiedAt) continue;
    if (alreadyNotified.has(trip.id)) continue;
    const remindAt = nextReminderAt(trip);
    if (remindAt === null || nowMs < remindAt) continue;
    if (nowMs > departureMs(trip) + REMINDER_GRACE_MS) continue;
    due.push(trip);
  }
  return due.sort((a, b) => departureMs(a) - departureMs(b) || a.id.localeCompare(b.id));
}

/** Deterministic WIB label, e.g. `Sel, 20 Mei 2031 · 08:15 WIB`. */
export function formatDepartureWib(iso: string): string {
  const ms = parseInstant(iso);
  if (ms === null) return "Waktu tidak valid";
  const shifted = new Date(ms + WIB_OFFSET_MS);
  const day = DAY_LABELS[shifted.getUTCDay()];
  const month = MONTH_LABELS[shifted.getUTCMonth()];
  return `${day}, ${shifted.getUTCDate()} ${month} ${shifted.getUTCFullYear()} · ${pad2(
    shifted.getUTCHours(),
  )}:${pad2(shifted.getUTCMinutes())} WIB`;
}

export function formatReminderLead(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "Tanpa pengingat";
  const whole = Math.round(minutes);
  const hours = Math.floor(whole / 60);
  const mins = whole % 60;
  if (hours === 0) return `${mins} menit sebelum`;
  if (mins === 0) return `${hours} jam sebelum`;
  return `${hours} jam ${mins} menit sebelum`;
}

/** `YYYY-MM-DDTHH:mm` in WIB wall time, for a `datetime-local` input. */
export function toWibInputValue(ms: number): string {
  const shifted = new Date(ms + WIB_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(
    shifted.getUTCDate(),
  )}T${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`;
}

/** The next half-hour slot in WIB, always at least a minute ahead of `nowMs`. */
export function nextHalfHourSlotWib(nowMs: number): string {
  const step = 30 * MINUTE_MS;
  return toWibInputValue(Math.ceil((nowMs + MINUTE_MS) / step) * step);
}

/** Reads a `datetime-local` value as WIB wall time and returns the matching ISO instant. */
export function wibInputToIso(value: string): string | null {
  return toIsoInstant(value);
}

export function sortTripsByDeparture<T extends { departureAt: string; id: string }>(
  trips: readonly T[],
): T[] {
  return [...trips].sort(
    (a, b) =>
      (parseInstant(a.departureAt) ?? Number.POSITIVE_INFINITY) -
        (parseInstant(b.departureAt) ?? Number.POSITIVE_INFINITY) || a.id.localeCompare(b.id),
  );
}
