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
