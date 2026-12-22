import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import {
  findAccountByEmail,
  hashPassword,
  toPublicUser,
  validateEmail,
  validatePassword,
} from "@/lib/server/auth";
import { apiError, type ApiError } from "@/lib/server/http";
import { isEmailPreviewEnabled, sendEmail } from "@/lib/server/mail";
import {
  readStoreData,
  withStoreTransaction,
  type StoredPasswordResetToken,
} from "@/lib/server/store";
import type { PublicUser } from "@/types/auth";

export const RESET_TOKEN_TTL_MINUTES = 30;
export const MAX_TOKENS_PER_HOUR = 5;

const RESET_TOKEN_BYTES = 32;
const RESET_TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,200}$/;
const RESET_EMAIL_SUBJECT = "Atur ulang kata sandi RADAR";
const RATE_WINDOW_MS = 60 * 60 * 1000;
const EXPIRED_TOKEN_RETENTION_MS = 24 * 60 * 60 * 1000;
const RESET_PATH = "/reset-password";

function invalidResetTokenError(): ApiError {
  return apiError(400, "RESET_TOKEN_INVALID", "Tautan reset tidak valid atau sudah kedaluwarsa.");
}

/** Raw tokens travel only in the e-mail link; the store keeps nothing but the SHA-256 digest. */
function hashResetToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

function isValidResetTokenFormat(rawToken: unknown): rawToken is string {
  return typeof rawToken === "string" && RESET_TOKEN_PATTERN.test(rawToken);
}

function hashesMatch(storedHex: string, candidateHex: string): boolean {
  const stored = Buffer.from(storedHex, "utf8");
  const candidate = Buffer.from(candidateHex, "utf8");
  return stored.length === candidate.length && timingSafeEqual(stored, candidate);
}

// ---------------------------------------------------------------------------
// Best-effort per-e-mail rate limit, kept on globalThis so dev HMR keeps counting.
// ---------------------------------------------------------------------------

const globalRateState = globalThis as typeof globalThis & {
  __radarPasswordResetRate?: Map<string, number[]>;
};

function getRateMap(): Map<string, number[]> {
  if (!globalRateState.__radarPasswordResetRate) {
    globalRateState.__radarPasswordResetRate = new Map();
  }
  return globalRateState.__radarPasswordResetRate;
}

/** Returns false when the e-mail already used MAX_TOKENS_PER_HOUR slots in the last hour. */
function acquireRateLimitSlot(email: string, nowMs: number): boolean {
  const attempts = getRateMap();
  const windowStart = nowMs - RATE_WINDOW_MS;
  const recent = (attempts.get(email) ?? []).filter((stamp) => stamp > windowStart);
  if (recent.length >= MAX_TOKENS_PER_HOUR) {
    attempts.set(email, recent);
    return false;
  }
  recent.push(nowMs);
  attempts.set(email, recent);
  // Opportunistic pruning keeps the map small on long-running servers.
  if (attempts.size > 2000) {
    for (const [key, stamps] of attempts) {
      const fresh = stamps.filter((stamp) => stamp > windowStart);
      if (fresh.length === 0) attempts.delete(key);
      else attempts.set(key, fresh);
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// E-mail composition
// ---------------------------------------------------------------------------

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Builds the reset link. The route always supplies the request origin; when the helper is called
 * without one the link stays relative rather than guessing a host.
 */
function buildResetUrl(rawToken: string, origin: string | undefined): string {
  const base = (origin ?? "").trim().replace(/\/+$/, "");
  return `${base}${RESET_PATH}?token=${rawToken}`;
}

function buildResetText(name: string, resetUrl: string): string {
  return [
    `Halo ${name},`,
    "",
    "Kami menerima permintaan untuk mengatur ulang kata sandi akun RADAR kamu.",
    "",
    "Buka tautan berikut untuk membuat kata sandi baru:",
    resetUrl,
    "",
    `Tautan ini berlaku ${RESET_TOKEN_TTL_MINUTES} menit dan hanya bisa dipakai sekali.`,
    "",
    "Abaikan email ini jika kamu tidak memintanya. Kata sandimu tidak akan berubah.",
    "",
    "Salam,",
    "Tim RADAR",
  ].join("\n");
}

function buildResetHtml(name: string, resetUrl: string): string {
  const safeName = escapeHtml(name);
  const safeUrl = escapeHtml(resetUrl);
  const bodyFont = "font-family:'Plus Jakarta Sans',Arial,Helvetica,sans-serif;";
  return [
    '<!doctype html>',
    '<html lang="id">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>',
    `<body style="margin:0;padding:24px 12px;background-color:#f6f2ea;${bodyFont}color:#12211b;">`,
    '<div style="max-width:520px;margin:0 auto;background-color:#fffdf9;border:1px solid #e4ddd1;border-radius:20px;padding:28px 24px;">',
    '<p style="margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#2f6b57;">Akun RADAR</p>',
    '<h1 style="margin:0 0 14px;font-size:22px;line-height:1.3;font-weight:800;color:#12211b;">Atur ulang kata sandi</h1>',
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#12211b;">Halo ${safeName},</p>`,
    '<p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#12211b;">Kami menerima permintaan untuk mengatur ulang kata sandi akun RADAR kamu. Tekan tombol di bawah ini untuk membuat kata sandi baru.</p>',
    `<p style="margin:0 0 22px;"><a href="${safeUrl}" style="display:inline-block;background-color:#153f35;color:#fffdf9;font-size:14px;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:999px;">Atur ulang kata sandi</a></p>`,
    `<p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#12211b;">Tautan ini berlaku ${RESET_TOKEN_TTL_MINUTES} menit dan hanya bisa dipakai sekali. Jika tombol tidak bisa diklik, salin dan buka tautan berikut di browser:</p>`,
    `<p style="margin:0 0 20px;font-size:12px;line-height:1.6;word-break:break-all;"><a href="${safeUrl}" style="color:#2f6b57;">${safeUrl}</a></p>`,
    '<p style="margin:0;font-size:13px;line-height:1.6;color:#5f6e67;">Abaikan email ini jika kamu tidak memintanya. Kata sandimu tidak akan berubah.</p>',
    "</div>",
    "</body>",
    "</html>",
  ].join("");
}

// ---------------------------------------------------------------------------
// Create / consume / peek
// ---------------------------------------------------------------------------

export interface CreatePasswordResetOptions {
  now?: Date;
  origin?: string;
}

export type CreatePasswordResetResult =
  | { ok: true; email: string; delivered: boolean; previewUrl?: string }
  | { ok: false; error: ApiError };

/**
 * Starts a password reset. Invalid e-mail input is returned as `{ ok: false, error }` so routes can
 * forward the 400 field error verbatim; every other outcome is a generic success so callers cannot
 * learn whether an account exists.
 */
export async function createPasswordReset(
  emailRaw: unknown,
  options: CreatePasswordResetOptions = {},
): Promise<CreatePasswordResetResult> {
  const validated = validateEmail(emailRaw);
  if (!validated.ok) return { ok: false, error: validated.error };
  const email = validated.value;
  const now = options.now ?? new Date();

  const account = await findAccountByEmail(email);
  // Unknown e-mails always look like a successful request and never trigger mail or token writes.
  if (!account) return { ok: true, email, delivered: false };

  if (!acquireRateLimitSlot(email, now.getTime())) {
    // Rate-limited requests still answer generically so the limit cannot be used to probe accounts.
    return { ok: true, email, delivered: false };
  }

  const rawToken = randomBytes(RESET_TOKEN_BYTES).toString("base64url");
  const tokenHash = hashResetToken(rawToken);
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + RESET_TOKEN_TTL_MINUTES * 60 * 1000).toISOString();
  const pruneBeforeMs = now.getTime() - EXPIRED_TOKEN_RETENTION_MS;
  const { userId } = account;

  await withStoreTransaction((data) => {
    // Drop leftovers that have been expired for more than a day, then invalidate every other
    // unused token of this user so only the newest link works.
    data.passwordResetTokens = data.passwordResetTokens.filter((token) => {
      const expiry = Date.parse(token.expiresAt);
      return Number.isFinite(expiry) && expiry >= pruneBeforeMs;
    });
    for (const token of data.passwordResetTokens) {
      if (token.userId === userId && token.usedAt === null) token.usedAt = createdAt;
    }
    data.passwordResetTokens.push({
      id: randomUUID(),
      userId,
      tokenHash,
      createdAt,
      expiresAt,
      usedAt: null,
    });
  });

  const resetUrl = buildResetUrl(rawToken, options.origin);
  const name = account.name.replace(/[\r\n]+/g, " ").trim() || "Pengguna RADAR";
  const delivery = await sendEmail({
    to: account.email,
    subject: RESET_EMAIL_SUBJECT,
    text: buildResetText(name, resetUrl),
    html: buildResetHtml(name, resetUrl),
  });
  const delivered = delivery.sent;
  // Preview links exist only for local/preview environments without a mail provider.
  const previewUrl = !delivered && isEmailPreviewEnabled() ? resetUrl : undefined;
  return previewUrl
    ? { ok: true, email, delivered, previewUrl }
    : { ok: true, email, delivered };
}

export interface ConsumePasswordResetOptions {
  now?: Date;
}

export type ConsumePasswordResetResult = { ok: true; user: PublicUser };

/**
 * Applies the new password. Throws an ApiError on any invalid, used or expired token (always the
 * same 400 RESET_TOKEN_INVALID error) and on password validation failures.
 */
export async function consumePasswordReset(
  rawToken: unknown,
  newPassword: unknown,
  options: ConsumePasswordResetOptions = {},
): Promise<ConsumePasswordResetResult> {
  if (!isValidResetTokenFormat(rawToken)) throw invalidResetTokenError();
  const validated = validatePassword(newPassword);
  if (!validated.ok) throw validated.error;

  const passwordHash = await hashPassword(validated.value);
  const now = options.now ?? new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const candidateHash = hashResetToken(rawToken);

  const storedUser = await withStoreTransaction((data) => {
    const token = data.passwordResetTokens.find((entry) =>
      hashesMatch(entry.tokenHash, candidateHash),
    );
    if (!token || token.usedAt !== null) throw invalidResetTokenError();
    const expiresAtMs = Date.parse(token.expiresAt);
    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) throw invalidResetTokenError();
    const user = data.users.find((candidate) => candidate.id === token.userId);
    if (!user) throw invalidResetTokenError();

    user.passwordHash = passwordHash;
    token.usedAt = nowIso;
    for (const other of data.passwordResetTokens) {
      if (other.userId === token.userId && other.id !== token.id && other.usedAt === null) {
        other.usedAt = nowIso;
      }
    }
    return user;
  });

  return { ok: true, user: toPublicUser(storedUser) };
}

/** True only when an unused, unexpired token matches. Used for the reset page's early check. */
export async function peekPasswordResetToken(
  rawToken: unknown,
  now: Date = new Date(),
): Promise<boolean> {
  if (!isValidResetTokenFormat(rawToken)) return false;
  const nowMs = now.getTime();
  const candidateHash = hashResetToken(rawToken);
  const data = await readStoreData();
  return data.passwordResetTokens.some((token: StoredPasswordResetToken) => {
    if (token.usedAt !== null) return false;
    if (!hashesMatch(token.tokenHash, candidateHash)) return false;
    const expiresAtMs = Date.parse(token.expiresAt);
    return Number.isFinite(expiresAtMs) && expiresAtMs > nowMs;
  });
}
