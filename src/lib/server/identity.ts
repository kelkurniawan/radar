import { createHash, randomBytes } from "node:crypto";

/** Human-readable account ID shown in onboarding and the profile ("RDR-7K2M9Q"). */
export const USER_CODE_PREFIX = "RDR-";
export const USER_CODE_PATTERN = /^RDR-[A-HJ-NP-Z2-9]{6}$/;
const USER_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const USER_CODE_LENGTH = 6;

const PHONE_MAX_DIGITS = 15;

export function generateUserCode(): string {
  const bytes = randomBytes(USER_CODE_LENGTH);
  let code = "";
  for (let i = 0; i < USER_CODE_LENGTH; i += 1) {
    code += USER_CODE_ALPHABET[bytes[i] % USER_CODE_ALPHABET.length];
  }
  return `${USER_CODE_PREFIX}${code}`;
}

/** Stable code for accounts created before userCode existed. */
export function deriveUserCode(userId: string): string {
  const digest = createHash("sha256").update(`radar-user:${userId}`).digest();
  let code = "";
  for (let i = 0; i < USER_CODE_LENGTH; i += 1) {
    code += USER_CODE_ALPHABET[digest[i] % USER_CODE_ALPHABET.length];
  }
  return `${USER_CODE_PREFIX}${code}`;
}

export function normalizeUserCode(raw: unknown, fallbackUserId: string): string {
  if (typeof raw === "string") {
    const value = raw.trim().toUpperCase();
    if (USER_CODE_PATTERN.test(value)) return value;
  }
  return deriveUserCode(fallbackUserId);
}

/**
 * Normalises an Indonesian phone number to `+62…` E.164-ish digits.
 * Accepts `0812-3456-7890`, `+62 812 3456 7890`, `62812…`, `812…`.
 * Returns null when the value is not a plausible Indonesian mobile number.
 */
export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 40) return null;
  if (!/^[+\d\s().-]+$/.test(trimmed)) return null;
  let digits = trimmed.replace(/\D/g, "");
  if (digits.length === 0 || digits.length > PHONE_MAX_DIGITS + 2) return null;
  if (digits.startsWith("62")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = digits.slice(1);
  else if (!digits.startsWith("8")) return null;
  if (!/^8[1-9]\d{6,10}$/.test(digits)) return null;
  return `+62${digits}`;
}

/** "0812-3456-7890" style display used in the UI, grouped for readability. */
export function formatPhoneForDisplay(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (!digits.startsWith("62") || digits.length < 9) return phone;
  const local = `0${digits.slice(2)}`;
  return local.replace(/^(\d{4})(\d{4})(\d+)$/, "$1-$2-$3");
}

export function phoneToTelHref(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, "");
  return `tel:${digits}`;
}

function isRealDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * Validates `YYYY-MM-DD` birth dates: real calendar date, not in the future,
 * not more than 120 years ago. Returns null when invalid.
 */
export function normalizeBirthDate(raw: unknown, now: Date = new Date()): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (!isRealDate(year, month, day)) return null;
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const birth = new Date(Date.UTC(year, month - 1, day));
  if (birth.getTime() > today.getTime()) return null;
  if (year < now.getUTCFullYear() - 120) return null;
  return value;
}
