import { validateEmail } from "@/lib/server/auth";
import { normalizeBirthDate, normalizePhone } from "@/lib/server/identity";
import type { PublicUser } from "@/types/auth";

export const ALERT_RADIUS_OPTIONS = [3, 5, 10] as const;
export const DEFAULT_ALERT_RADIUS_KM = 5;

export type ProfilePlace = NonNullable<PublicUser["home"]>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Validates a home/work place from a request body. Null clears the place. */
export function parseProfilePlace(raw: unknown): { ok: true; value: ProfilePlace | null } | { ok: false } {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (!isRecord(raw)) return { ok: false };
  const { label, lat, lng } = raw;
  if (typeof label !== "string") return { ok: false };
  const trimmed = label.trim();
  if (trimmed.length < 2 || trimmed.length > 120) return { ok: false };
  if (typeof lat !== "number" || !Number.isFinite(lat) || Math.abs(lat) > 90) return { ok: false };
  if (typeof lng !== "number" || !Number.isFinite(lng) || Math.abs(lng) > 180) return { ok: false };
  return { ok: true, value: { label: trimmed, lat, lng } };
}

export function parseAlertRadius(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  const rounded = Math.round(raw);
  return (ALERT_RADIUS_OPTIONS as readonly number[]).includes(rounded)
    ? rounded
    : DEFAULT_ALERT_RADIUS_KM;
}

export type ParsedOptional<T> = { ok: true; value: T | null } | { ok: false };

/** Phone input: empty/null clears, otherwise must be a valid Indonesian mobile number. */
export function parsePhoneInput(raw: unknown): ParsedOptional<string> {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== "string") return { ok: false };
  if (raw.trim().length === 0) return { ok: true, value: null };
  const phone = normalizePhone(raw);
  if (!phone) return { ok: false };
  return { ok: true, value: phone };
}

/** Birth date input: empty/null clears, otherwise YYYY-MM-DD not in the future. */
export function parseBirthDateInput(raw: unknown, now: Date = new Date()): ParsedOptional<string> {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== "string") return { ok: false };
  if (raw.trim().length === 0) return { ok: true, value: null };
  const date = normalizeBirthDate(raw, now);
  if (!date) return { ok: false };
  return { ok: true, value: date };
}

/** Email input for profile updates: must be a valid address; normalised to lowercase. */
export function parseEmailInput(raw: unknown): { ok: true; value: string } | { ok: false } {
  const parsed = validateEmail(raw);
  return parsed.ok ? { ok: true, value: parsed.value } : { ok: false };
}
