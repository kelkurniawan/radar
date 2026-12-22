import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { POST as forgotPOST } from "@/app/api/auth/forgot-password/route";
import { GET as resetGET, POST as resetPOST } from "@/app/api/auth/reset-password/route";
import {
  authenticateUser,
  findAccountByEmail,
  signUpUser,
} from "@/lib/server/auth";
import { ApiError } from "@/lib/server/http";
import { isEmailConfigured, isEmailPreviewEnabled, sendEmail } from "@/lib/server/mail";
import {
  MAX_TOKENS_PER_HOUR,
  RESET_TOKEN_TTL_MINUTES,
  consumePasswordReset,
  createPasswordReset,
  peekPasswordResetToken,
} from "@/lib/server/passwordReset";
import { readStoreData, withStoreTransaction } from "@/lib/server/store";

const TEST_SECRET = "password-reset-unit-test-secret-0123456789abcdef";
const ORIGIN = "https://radar.example";
const T0 = new Date("2026-03-01T08:00:00.000Z");
const RESET_INVALID_MESSAGE = "Tautan reset tidak valid atau sudah kedaluwarsa.";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

let workDir: string;
let dataFile: string;
let emailCounter = 0;

beforeEach(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), "radar-password-reset-"));
  dataFile = path.join(workDir, "store.json");
  process.env.RADAR_DATA_FILE = dataFile;
  process.env.AUTH_SECRET = TEST_SECRET;
  process.env.RADAR_STORE_BACKEND = "file";
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;
  delete process.env.RADAR_EMAIL_PREVIEW;
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  delete process.env.RADAR_DATA_FILE;
  delete process.env.AUTH_SECRET;
  delete process.env.RADAR_STORE_BACKEND;
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;
  delete process.env.RADAR_EMAIL_PREVIEW;
  await rm(workDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function uniqueEmail(prefix: string): string {
  emailCounter += 1;
  return `${prefix}-${emailCounter}@example.com`;
}

async function registerUser(prefix: string): Promise<{ email: string; name: string; password: string }> {
  const email = uniqueEmail(prefix);
  const name = "Rani Pratama";
  const password = "rahasia123";
  const user = await signUpUser({ name, email, password, homeArea: "Bekasi Barat" });
  return { email: user.email, name: user.name, password };
}

type FetchHandler = (input: RequestInfo | URL, init?: RequestInit) => Response | Promise<Response>;

function stubFetch(handler?: FetchHandler) {
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (handler) return handler(input, init);
    return new Response(JSON.stringify({ id: "email_test_123" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

interface ResendPayload {
  from: string;
  to: string[];
  subject: string;
  text: string;
  html: string;
}

function resendPayload(mock: ReturnType<typeof stubFetch>, index = 0) {
  const call = mock.mock.calls[index];
  if (!call) throw new Error(`Expected fetch call #${index}`);
  const [input, init] = call;
  expect(urlOf(input)).toBe("https://api.resend.com/emails");
  expect(init?.method).toBe("POST");
  const headers = new Headers(init?.headers);
  const body = JSON.parse(String(init?.body)) as ResendPayload;
  return { headers, body };
}

function tokenFromLink(link: string): string {
  const url = new URL(link, ORIGIN);
  expect(url.pathname).toBe("/reset-password");
  const token = url.searchParams.get("token");
  if (!token) throw new Error("Reset link has no token");
  return token;
}

function resetLinkFromFetch(mock: ReturnType<typeof stubFetch>, index = 0): string {
  const { body } = resendPayload(mock, index);
  const match = body.text.match(/https?:\/\/[^\s]+\/reset-password\?token=[A-Za-z0-9_-]+/);
  if (!match) throw new Error("Reset link missing from e-mail text");
  return match[0];
}

function watchConsole() {
  return (["log", "info", "warn", "error", "debug"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => undefined),
  );
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function expectNoLogLeak(spies: ReturnType<typeof watchConsole>, secrets: string[]): void {
  for (const spy of spies) {
    for (const call of spy.mock.calls) {
      const serialized = call
        .map((arg) => (typeof arg === "string" ? arg : safeStringify(arg)))
        .join(" ");
      for (const secret of secrets) {
        expect(serialized).not.toContain(secret);
      }
    }
  }
}

function jsonRequest(pathname: string, body: unknown, method = "POST"): Request {
  return new Request(`http://localhost${pathname}`, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

// ---------------------------------------------------------------------------
// mail.ts
// ---------------------------------------------------------------------------

describe("mail", () => {
  it("detects configuration and preview mode from the environment", () => {
    expect(isEmailConfigured()).toBe(false);
    // Vitest runs with NODE_ENV=test, so preview is on without a key.
    expect(isEmailPreviewEnabled()).toBe(true);

    vi.stubEnv("NODE_ENV", "production");
    expect(isEmailPreviewEnabled()).toBe(false);

    vi.stubEnv("RADAR_EMAIL_PREVIEW", "1");
    expect(isEmailPreviewEnabled()).toBe(true);

    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("RESEND_API_KEY", "re_config_key");
    expect(isEmailConfigured()).toBe(true);
    expect(isEmailPreviewEnabled()).toBe(false);
  });

  it("returns unconfigured without calling fetch when RESEND_API_KEY is absent", async () => {
    const fetchImpl = vi.fn();
    const result = await sendEmail(
      { to: "rani@example.com", subject: "Halo", text: "Teks", html: "<p>Teks</p>" },
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    expect(result).toEqual({ sent: false, reason: "unconfigured" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("POSTs JSON to Resend with the bearer key and never logs secrets", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_secret_key_123");
    vi.stubEnv("EMAIL_FROM", "RADAR <reset@radar.example>");
    const spies = watchConsole();
    const fetchMock = stubFetch();

    const result = await sendEmail({
      to: "rani@example.com",
      subject: "Atur ulang kata sandi RADAR",
      text: "Halo Rani",
      html: "<p>Halo Rani</p>",
    });
    expect(result).toEqual({ sent: true });

    const { headers, body } = resendPayload(fetchMock);
    expect(headers.get("authorization")).toBe("Bearer re_secret_key_123");
    expect(headers.get("content-type")).toBe("application/json");
    expect(body).toEqual({
      from: "RADAR <reset@radar.example>",
      to: ["rani@example.com"],
      subject: "Atur ulang kata sandi RADAR",
      text: "Halo Rani",
      html: "<p>Halo Rani</p>",
    });
    expectNoLogLeak(spies, ["re_secret_key_123", "Halo Rani"]);
  });

  it("falls back to the Resend onboarding sender when EMAIL_FROM is unset", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_default_from_key");
    const fetchMock = stubFetch();
    const result = await sendEmail({
      to: "rani@example.com",
      subject: "Halo",
      text: "Teks",
      html: "<p>Teks</p>",
    }, { fetchImpl: fetchMock as unknown as typeof fetch });
    expect(result).toEqual({ sent: true });
    expect(resendPayload(fetchMock).body.from).toBe("RADAR <onboarding@resend.dev>");
  });

  it("returns provider-error on HTTP failure or network rejection without throwing or logging bodies", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_fail_secret_key");
    const spies = watchConsole();

    stubFetch(
      () =>
        new Response(JSON.stringify({ message: "invalid key re_fail_secret_key" }), {
          status: 500,
          headers: { "content-type": "application/json" },
        }),
    );
    expect(
      await sendEmail({ to: "a@example.com", subject: "s", text: "t", html: "h" }),
    ).toEqual({ sent: false, reason: "provider-error" });

    stubFetch(() => {
      throw new Error("network down");
    });
    expect(
      await sendEmail({ to: "a@example.com", subject: "s", text: "t", html: "h" }),
    ).toEqual({ sent: false, reason: "provider-error" });

    expectNoLogLeak(spies, ["re_fail_secret_key", "invalid key"]);
  });
});

// ---------------------------------------------------------------------------
// createPasswordReset / consumePasswordReset / peekPasswordResetToken
// ---------------------------------------------------------------------------

describe("password reset core flow", () => {
  it("creates a hashed single-use token, e-mails the link, and swaps the password", async () => {
    const user = await registerUser("happy");
    vi.stubEnv("RESEND_API_KEY", "re_happy_key");
    const spies = watchConsole();
    const fetchMock = stubFetch();

    const created = await createPasswordReset(user.email.toUpperCase(), { now: T0, origin: ORIGIN });
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error("expected ok");
    expect(created.email).toBe(user.email);
    expect(created.delivered).toBe(true);
    expect("previewUrl" in created).toBe(false);

    const { headers, body } = resendPayload(fetchMock);
    expect(headers.get("authorization")).toBe("Bearer re_happy_key");
    expect(body.from).toBe("RADAR <onboarding@resend.dev>");
    expect(body.to).toEqual([user.email]);
    expect(body.subject).toBe("Atur ulang kata sandi RADAR");
    expect(body.text).toContain(user.name);
    expect(body.html).toContain(user.name);
    for (const content of [body.text, body.html]) {
      expect(content).toContain("berlaku 30 menit");
      expect(content).toContain("Abaikan email ini jika kamu tidak memintanya.");
      expect(content).not.toContain("—");
    }
    expect(body.html).toContain("#153f35");
    expect(body.html).toContain("#fffdf9");
    expect(body.html).not.toMatch(/<img/i);

    const link = resetLinkFromFetch(fetchMock);
    expect(link.startsWith(`${ORIGIN}/reset-password?token=`)).toBe(true);
    expect(body.html).toContain(link);
    const rawToken = tokenFromLink(link);

    const store = await readStoreData();
    expect(store.passwordResetTokens).toHaveLength(1);
    const record = store.passwordResetTokens[0]!;
    expect(record.userId).toBe((await findAccountByEmail(user.email))!.userId);
    expect(record.tokenHash).toBe(createHash("sha256").update(rawToken).digest("hex"));
    expect(record.tokenHash).not.toBe(rawToken);
    expect(record.usedAt).toBeNull();
    expect(record.createdAt).toBe(T0.toISOString());
    expect(record.expiresAt).toBe(
      new Date(T0.getTime() + RESET_TOKEN_TTL_MINUTES * MINUTE).toISOString(),
    );
    const rawStoreFile = await readFile(dataFile, "utf8");
    expect(rawStoreFile).not.toContain(rawToken);

    expect(await peekPasswordResetToken(rawToken, new Date(T0.getTime() + MINUTE))).toBe(true);

    const later = new Date(T0.getTime() + 5 * MINUTE);
    const consumed = await consumePasswordReset(rawToken, "sandiBaru456", { now: later });
    expect(consumed.ok).toBe(true);
    expect(consumed.user.email).toBe(user.email);
    expect(consumed.user.name).toBe(user.name);
    expect("passwordHash" in consumed.user).toBe(false);

    await expect(
      authenticateUser({ email: user.email, password: user.password }),
    ).rejects.toMatchObject({ status: 401, code: "INVALID_CREDENTIALS" });
    const signedIn = await authenticateUser({ email: user.email, password: "sandiBaru456" });
    expect(signedIn.email).toBe(user.email);

    expect(await peekPasswordResetToken(rawToken, later)).toBe(false);
    expect((await readStoreData()).passwordResetTokens[0]!.usedAt).toBe(later.toISOString());

    // Single use: the same link cannot change the password again.
    await expect(
      consumePasswordReset(rawToken, "sandiKetiga789", { now: new Date(later.getTime() + 1000) }),
    ).rejects.toMatchObject({
      status: 400,
      code: "RESET_TOKEN_INVALID",
      message: RESET_INVALID_MESSAGE,
    });
    await expect(
      authenticateUser({ email: user.email, password: "sandiKetiga789" }),
    ).rejects.toMatchObject({ status: 401, code: "INVALID_CREDENTIALS" });
    expect((await authenticateUser({ email: user.email, password: "sandiBaru456" })).email).toBe(
      user.email,
    );

    expectNoLogLeak(spies, ["re_happy_key", rawToken]);
  });

  it("rejects an expired token and accepts one right before expiry", async () => {
    const user = await registerUser("expired");
    vi.stubEnv("RESEND_API_KEY", "re_expired_key");
    const fetchMock = stubFetch();
    const created = await createPasswordReset(user.email, { now: T0, origin: ORIGIN });
    if (!created.ok) throw new Error("expected ok");
    const rawToken = tokenFromLink(resetLinkFromFetch(fetchMock));

    const expiresAt = new Date(T0.getTime() + RESET_TOKEN_TTL_MINUTES * MINUTE);
    expect(await peekPasswordResetToken(rawToken, expiresAt)).toBe(false);
    expect(await peekPasswordResetToken(rawToken, new Date(expiresAt.getTime() - 1))).toBe(true);

    await expect(
      consumePasswordReset(rawToken, "sandiBaru456", { now: expiresAt }),
    ).rejects.toMatchObject({
      status: 400,
      code: "RESET_TOKEN_INVALID",
      message: RESET_INVALID_MESSAGE,
    });
    await expect(
      consumePasswordReset(rawToken, "sandiBaru456", {
        now: new Date(expiresAt.getTime() + 10 * MINUTE),
      }),
    ).rejects.toMatchObject({ status: 400, code: "RESET_TOKEN_INVALID" });

    // The failed attempts did not burn the token; one millisecond before expiry still works.
    await expect(
      authenticateUser({ email: user.email, password: user.password }),
    ).resolves.toMatchObject({ email: user.email });
    expect(await peekPasswordResetToken(rawToken, new Date(expiresAt.getTime() - 1))).toBe(true);
    await expect(
      consumePasswordReset(rawToken, "sandiBaru456", { now: new Date(expiresAt.getTime() - 1) }),
    ).resolves.toMatchObject({ ok: true });
  });

  it("rejects malformed, unknown and missing tokens with the generic error", async () => {
    const user = await registerUser("invalid");
    const unknownToken = randomBytes(32).toString("base64url");
    const candidates: unknown[] = [
      "",
      "terlalu-pendek",
      "a".repeat(19),
      "a".repeat(201),
      "bad token with spaces!!!!!!",
      unknownToken,
      null,
      undefined,
      12345,
    ];
    for (const candidate of candidates) {
      await expect(consumePasswordReset(candidate, "sandiBaru456", { now: T0 })).rejects.toMatchObject({
        status: 400,
        code: "RESET_TOKEN_INVALID",
        message: RESET_INVALID_MESSAGE,
      });
    }
    const caught = await consumePasswordReset(unknownToken, "sandiBaru456", { now: T0 }).catch(
      (error: unknown) => error,
    );
    expect(caught).toBeInstanceOf(ApiError);

    expect(await peekPasswordResetToken(unknownToken, T0)).toBe(false);
    expect(await peekPasswordResetToken("terlalu-pendek", T0)).toBe(false);
    expect(await peekPasswordResetToken(undefined, T0)).toBe(false);
    await expect(
      authenticateUser({ email: user.email, password: user.password }),
    ).resolves.toMatchObject({ email: user.email });
  });

  it("rejects a short or missing password without consuming the token", async () => {
    const user = await registerUser("short");
    vi.stubEnv("RESEND_API_KEY", "re_short_key");
    const fetchMock = stubFetch();
    const created = await createPasswordReset(user.email, { now: T0, origin: ORIGIN });
    if (!created.ok) throw new Error("expected ok");
    const rawToken = tokenFromLink(resetLinkFromFetch(fetchMock));

    await expect(consumePasswordReset(rawToken, "pendek", { now: T0 })).rejects.toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
      field: "password",
      message: "Kata sandi harus 8–200 karakter.",
    });
    await expect(consumePasswordReset(rawToken, undefined, { now: T0 })).rejects.toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
      field: "password",
    });
    expect(await peekPasswordResetToken(rawToken, T0)).toBe(true);

    await expect(consumePasswordReset(rawToken, "cukupPanjang8", { now: T0 })).resolves.toMatchObject({
      ok: true,
    });
  });

  it("returns the email validation error for invalid addresses", async () => {
    const fetchMock = stubFetch();
    const missing = await createPasswordReset(undefined, { now: T0, origin: ORIGIN });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.error).toBeInstanceOf(ApiError);
      expect(missing.error).toMatchObject({
        status: 400,
        code: "VALIDATION_ERROR",
        field: "email",
        message: "Email wajib diisi.",
      });
    }
    const malformed = await createPasswordReset("bukan-email", { now: T0, origin: ORIGIN });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.error).toMatchObject({
        status: 400,
        code: "VALIDATION_ERROR",
        field: "email",
        message: "Masukkan alamat email yang valid.",
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await readStoreData()).passwordResetTokens).toHaveLength(0);
  });

  it("answers generic success for unknown e-mails without sending mail or storing tokens", async () => {
    const user = await registerUser("known");
    const fetchMock = stubFetch();

    const unknown = await createPasswordReset("tidak-terdaftar@example.com", {
      now: T0,
      origin: ORIGIN,
    });
    expect(unknown).toEqual({ ok: true, email: "tidak-terdaftar@example.com", delivered: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await readStoreData()).passwordResetTokens).toHaveLength(0);

    // Preview mode is active here, yet unknown addresses never receive a link.
    const known = await createPasswordReset(user.email, { now: T0, origin: ORIGIN });
    if (!known.ok) throw new Error("expected ok");
    expect(known.delivered).toBe(false);
    expect(known.previewUrl).toMatch(/^https:\/\/radar\.example\/reset-password\?token=/);
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await readStoreData()).passwordResetTokens).toHaveLength(1);

    // In production without a key both known and unknown answers are identical and link-free.
    vi.stubEnv("NODE_ENV", "production");
    const unknownProd = await createPasswordReset("hantu@example.com", {
      now: new Date(T0.getTime() + 1000),
      origin: ORIGIN,
    });
    const knownProdEmail = await registerUser("known-prod");
    const knownProd = await createPasswordReset(knownProdEmail.email, {
      now: new Date(T0.getTime() + 1000),
      origin: ORIGIN,
    });
    expect(unknownProd).toEqual({ ok: true, email: "hantu@example.com", delivered: false });
    expect(knownProd).toEqual({ ok: true, email: knownProdEmail.email, delivered: false });
  });

  it("only returns previewUrl when mail is unconfigured and preview is allowed", async () => {
    // Non-production, no key: preview link.
    const devUser = await registerUser("preview-dev");
    const dev = await createPasswordReset(devUser.email, { now: T0, origin: ORIGIN });
    if (!dev.ok) throw new Error("expected ok");
    expect(dev.delivered).toBe(false);
    expect(dev.previewUrl).toMatch(/^https:\/\/radar\.example\/reset-password\?token=/);

    // Production, no key: honest delivered=false, never a token.
    vi.stubEnv("NODE_ENV", "production");
    const prodUser = await registerUser("preview-prod");
    const prod = await createPasswordReset(prodUser.email, { now: T0, origin: ORIGIN });
    if (!prod.ok) throw new Error("expected ok");
    expect(prod.delivered).toBe(false);
    expect("previewUrl" in prod).toBe(false);

    // Production with the explicit Radar preview flag: preview allowed again.
    vi.stubEnv("RADAR_EMAIL_PREVIEW", "1");
    const flagged = await createPasswordReset(prodUser.email, {
      now: new Date(T0.getTime() + 1000),
      origin: ORIGIN,
    });
    if (!flagged.ok) throw new Error("expected ok");
    expect(flagged.previewUrl).toMatch(/^https:\/\/radar\.example\/reset-password\?token=/);

    // Configured provider: delivery wins and no preview link is ever returned.
    vi.stubEnv("RESEND_API_KEY", "re_preview_key");
    const fetchMock = stubFetch();
    const configured = await createPasswordReset(devUser.email, { now: T0, origin: ORIGIN });
    if (!configured.ok) throw new Error("expected ok");
    expect(configured.delivered).toBe(true);
    expect("previewUrl" in configured).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("builds a relative link when no origin is supplied", async () => {
    const user = await registerUser("no-origin");
    vi.stubEnv("RESEND_API_KEY", "re_origin_key");
    const fetchMock = stubFetch();
    const created = await createPasswordReset(user.email, { now: T0 });
    if (!created.ok) throw new Error("expected ok");
    expect(created.delivered).toBe(true);
    const { body } = resendPayload(fetchMock);
    expect(body.text).toContain("/reset-password?token=");
    expect(body.text).not.toContain("https://");
  });

  it("caps token creation at MAX_TOKENS_PER_HOUR per e-mail without revealing the limit", async () => {
    const user = await registerUser("ratelimit");
    vi.stubEnv("RESEND_API_KEY", "re_rate_key");
    const fetchMock = stubFetch();

    for (let index = 0; index < MAX_TOKENS_PER_HOUR; index += 1) {
      const result = await createPasswordReset(user.email, {
        now: new Date(T0.getTime() + index * 1000),
        origin: ORIGIN,
      });
      expect(result).toMatchObject({ ok: true, email: user.email, delivered: true });
    }
    expect(fetchMock).toHaveBeenCalledTimes(MAX_TOKENS_PER_HOUR);
    const tokensBefore = (await readStoreData()).passwordResetTokens;
    expect(tokensBefore).toHaveLength(MAX_TOKENS_PER_HOUR);
    expect(tokensBefore.filter((token) => token.usedAt === null)).toHaveLength(1);
    expect(tokensBefore.filter((token) => token.usedAt !== null)).toHaveLength(
      MAX_TOKENS_PER_HOUR - 1,
    );

    const limitedAt = new Date(T0.getTime() + 10 * MINUTE);
    const limited = await createPasswordReset(user.email, { now: limitedAt, origin: ORIGIN });
    expect(limited).toEqual({ ok: true, email: user.email, delivered: false });
    expect(fetchMock).toHaveBeenCalledTimes(MAX_TOKENS_PER_HOUR);
    expect((await readStoreData()).passwordResetTokens).toHaveLength(MAX_TOKENS_PER_HOUR);

    // Once the one-hour window passes a new token is issued and invalidates the older one.
    const later = new Date(T0.getTime() + 61 * MINUTE);
    const afterWindow = await createPasswordReset(user.email, { now: later, origin: ORIGIN });
    expect(afterWindow).toMatchObject({ ok: true, email: user.email, delivered: true });
    expect(fetchMock).toHaveBeenCalledTimes(MAX_TOKENS_PER_HOUR + 1);
    const tokensAfter = (await readStoreData()).passwordResetTokens;
    expect(tokensAfter).toHaveLength(MAX_TOKENS_PER_HOUR + 1);
    expect(tokensAfter.filter((token) => token.usedAt === null)).toHaveLength(1);
  });

  it("invalidates earlier links on re-request and prunes tokens expired for more than a day", async () => {
    const user = await registerUser("rotate");
    vi.stubEnv("RESEND_API_KEY", "re_rotate_key");
    const fetchMock = stubFetch();

    const first = await createPasswordReset(user.email, { now: T0, origin: ORIGIN });
    if (!first.ok) throw new Error("expected ok");
    const firstToken = tokenFromLink(resetLinkFromFetch(fetchMock, 0));

    const staleExpiry = new Date(T0.getTime() - 2 * DAY);
    await withStoreTransaction((data) => {
      data.passwordResetTokens.push({
        id: "stale-token",
        userId: "someone-else",
        tokenHash: createHash("sha256").update("stale").digest("hex"),
        createdAt: new Date(T0.getTime() - 3 * DAY).toISOString(),
        expiresAt: staleExpiry.toISOString(),
        usedAt: null,
      });
    });

    const secondAt = new Date(T0.getTime() + 2000);
    const second = await createPasswordReset(user.email, { now: secondAt, origin: ORIGIN });
    if (!second.ok) throw new Error("expected ok");
    const secondToken = tokenFromLink(resetLinkFromFetch(fetchMock, 1));
    expect(secondToken).not.toBe(firstToken);

    const store = await readStoreData();
    expect(store.passwordResetTokens.some((token) => token.id === "stale-token")).toBe(false);
    expect(store.passwordResetTokens).toHaveLength(2);
    expect(await peekPasswordResetToken(firstToken, secondAt)).toBe(false);
    expect(await peekPasswordResetToken(secondToken, secondAt)).toBe(true);

    await expect(consumePasswordReset(firstToken, "sandiBaru456", { now: secondAt })).rejects.toMatchObject({
      status: 400,
      code: "RESET_TOKEN_INVALID",
    });
    await expect(consumePasswordReset(secondToken, "sandiBaru456", { now: secondAt })).resolves.toMatchObject({
      ok: true,
    });
  });
});

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

describe("forgot-password and reset-password routes", () => {
  it("validates e-mail input with a 400 field error", async () => {
    const missing = await forgotPOST(jsonRequest("/api/auth/forgot-password", {}));
    expect(missing.status).toBe(400);
    expect(missing.headers.get("cache-control")).toBe("no-store");
    expect(await missing.json()).toEqual({
      error: { code: "VALIDATION_ERROR", message: "Email wajib diisi.", field: "email" },
    });

    const malformed = await forgotPOST(
      jsonRequest("/api/auth/forgot-password", { email: "salah" }),
    );
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({
      error: {
        code: "VALIDATION_ERROR",
        message: "Masukkan alamat email yang valid.",
        field: "email",
      },
    });

    const badJson = await forgotPOST(
      new Request("http://localhost/api/auth/forgot-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{oops",
      }),
    );
    expect(badJson.status).toBe(400);
    expect(((await badJson.json()) as { error: { code: string } }).error.code).toBe("INVALID_JSON");
  });

  it("runs the full forgot -> peek -> reset flow against the route handlers", async () => {
    const user = await registerUser("routes");
    const forgot = await forgotPOST(jsonRequest("/api/auth/forgot-password", { email: user.email }));
    expect(forgot.status).toBe(200);
    expect(forgot.headers.get("cache-control")).toBe("no-store");
    const forgotBody = (await forgot.json()) as {
      ok: boolean;
      delivered: boolean;
      emailConfigured: boolean;
      previewUrl?: string;
    };
    expect(forgotBody.ok).toBe(true);
    expect(forgotBody.delivered).toBe(false);
    expect(forgotBody.emailConfigured).toBe(false);
    expect(forgotBody.previewUrl).toMatch(/^http:\/\/localhost\/reset-password\?token=/);
    const rawToken = tokenFromLink(forgotBody.previewUrl!);

    const peekValid = await resetGET(
      new Request(`http://localhost/api/auth/reset-password?token=${rawToken}`),
    );
    expect(peekValid.status).toBe(200);
    expect(await peekValid.json()).toEqual({ valid: true });

    const peekUnknown = await resetGET(
      new Request("http://localhost/api/auth/reset-password?token=tidak-ada-token-yang-cocok"),
    );
    expect(await peekUnknown.json()).toEqual({ valid: false });

    const peekMissing = await resetGET(
      new Request("http://localhost/api/auth/reset-password"),
    );
    expect(await peekMissing.json()).toEqual({ valid: false });

    const tooShort = await resetPOST(
      jsonRequest("/api/auth/reset-password", { token: rawToken, password: "pendek" }),
    );
    expect(tooShort.status).toBe(400);
    expect(await tooShort.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR", field: "password" },
    });

    const reset = await resetPOST(
      jsonRequest("/api/auth/reset-password", { token: rawToken, password: "sandiBaru456" }),
    );
    expect(reset.status).toBe(200);
    expect(reset.headers.get("set-cookie")).toBeNull();
    expect(await reset.json()).toEqual({ ok: true });

    const peekUsed = await resetGET(
      new Request(`http://localhost/api/auth/reset-password?token=${rawToken}`),
    );
    expect(await peekUsed.json()).toEqual({ valid: false });

    const replay = await resetPOST(
      jsonRequest("/api/auth/reset-password", { token: rawToken, password: "sandiLain789" }),
    );
    expect(replay.status).toBe(400);
    expect(await replay.json()).toEqual({
      error: { code: "RESET_TOKEN_INVALID", message: RESET_INVALID_MESSAGE },
    });

    expect((await authenticateUser({ email: user.email, password: "sandiBaru456" })).email).toBe(
      user.email,
    );
  });

  it("keeps unknown e-mails generic at the route level", async () => {
    const response = await forgotPOST(
      jsonRequest("/api/auth/forgot-password", { email: "hantu@example.com" }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({ ok: true, delivered: false, emailConfigured: false });
    expect("previewUrl" in body).toBe(false);
  });

  it("reports delivered true and omits the preview link when Resend is configured", async () => {
    const user = await registerUser("routes-mail");
    vi.stubEnv("RESEND_API_KEY", "re_route_key");
    const spies = watchConsole();
    const fetchMock = stubFetch();

    const response = await forgotPOST(jsonRequest("/api/auth/forgot-password", { email: user.email }));
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({ ok: true, delivered: true, emailConfigured: true });
    expect("previewUrl" in body).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const { body: payload } = resendPayload(fetchMock);
    expect(payload.text).toContain("http://localhost/reset-password?token=");
    const rawToken = tokenFromLink(resetLinkFromFetch(fetchMock));
    expectNoLogLeak(spies, ["re_route_key", rawToken]);
  });

  it("returns delivered false without a preview link when the mail provider fails", async () => {
    const user = await registerUser("routes-fail");
    vi.stubEnv("RESEND_API_KEY", "re_fail_route_key");
    const spies = watchConsole();
    stubFetch(
      () =>
        new Response(JSON.stringify({ message: "provider exploded re_fail_route_key" }), {
          status: 502,
          headers: { "content-type": "application/json" },
        }),
    );

    const response = await forgotPOST(jsonRequest("/api/auth/forgot-password", { email: user.email }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, delivered: false, emailConfigured: true });
    expectNoLogLeak(spies, ["re_fail_route_key", "provider exploded"]);
  });

  it("returns RESET_TOKEN_INVALID JSON for malformed reset bodies", async () => {
    const unauthenticated = await resetPOST(
      jsonRequest("/api/auth/reset-password", { token: "pendek", password: "sandiBaru456" }),
    );
    expect(unauthenticated.status).toBe(400);
    expect(await unauthenticated.json()).toEqual({
      error: { code: "RESET_TOKEN_INVALID", message: RESET_INVALID_MESSAGE },
    });

    const missingPassword = await resetPOST(
      jsonRequest("/api/auth/reset-password", { token: randomBytes(32).toString("base64url") }),
    );
    expect(missingPassword.status).toBe(400);
    expect(await missingPassword.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR", field: "password" },
    });
  });
});
