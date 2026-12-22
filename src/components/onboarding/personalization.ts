import type { ProfilePlace } from "@/types/auth";

export const ALERT_RADIUS_OPTIONS = [3, 5, 10] as const;
export type AlertRadius = (typeof ALERT_RADIUS_OPTIONS)[number];
export const DEFAULT_ALERT_RADIUS: AlertRadius = 5;

/** Any place-shaped value the wizard can turn into a profile place. */
export interface LocationLike {
  name: string;
  lat: number;
  lng: number;
}

const BASE64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/**
 * Decodes a base64 or base64url encoded VAPID public key without relying on `atob`/`Buffer`,
 * so the same helper runs in the browser and in the Node test runner.
 */
export function base64UrlToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const clean = value
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .replace(/=+$/g, "")
    .replace(/\s+/g, "");

  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;

  for (const character of clean) {
    const decoded = BASE64_ALPHABET.indexOf(character);
    if (decoded < 0) throw new Error("Kunci notifikasi tidak valid.");
    buffer = ((buffer << 6) | decoded) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }

  return new Uint8Array(bytes);
}

/** Maps a selected CommuterLocation to the profile place shape, keeping its real coordinates. */
export function placeFromCommuterLocation(location: LocationLike): ProfilePlace {
  return {
    // The profile API accepts labels up to 120 characters; long OSM names get clipped, not moved.
    label: location.name.trim().slice(0, 120),
    lat: location.lat,
    lng: location.lng,
  };
}

/** Returns a place only when it carries a usable label and real coordinates. Never invents values. */
export function profilePlaceOrNull(
  place: ProfilePlace | null | undefined,
): ProfilePlace | null {
  if (!place) return null;
  const label = place.label.trim();
  if (label.length === 0) return null;
  if (!Number.isFinite(place.lat) || !Number.isFinite(place.lng)) return null;
  if (Math.abs(place.lat) > 90 || Math.abs(place.lng) > 180) return null;
  return { label, lat: place.lat, lng: place.lng };
}

/** Clamps any stored radius to the three supported values, defaulting to 5 km. */
export function normalizeAlertRadius(value: unknown): AlertRadius {
  return typeof value === "number" &&
    (ALERT_RADIUS_OPTIONS as readonly number[]).includes(value)
    ? (value as AlertRadius)
    : DEFAULT_ALERT_RADIUS;
}

/** Light client-side email check; the server still owns the authoritative validation. */
export function validateEmailLoose(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
}

/**
 * Formats a stored `+62…` phone number as the local `0812-3456-7890` input style.
 * Client-safe mirror of the server formatter; other shapes are returned trimmed.
 */
export function formatPhoneInput(value: string | null | undefined): string {
  if (!value) return "";
  const trimmed = value.trim();
  if (trimmed.length === 0) return "";
  const digits = trimmed.replace(/\D/g, "");
  if (!digits.startsWith("62") || digits.length < 9) return trimmed;
  const local = `0${digits.slice(2)}`;
  return local.replace(/^(\d{4})(\d{4})(\d+)$/, "$1-$2-$3");
}

/**
 * Latest acceptable `YYYY-MM-DD` birth date for the date input's `max` attribute.
 * Uses the UTC calendar day so it matches the server's future-date check.
 */
export function birthDateMax(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const day = String(now.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
