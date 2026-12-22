import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { POST as signupPOST } from "@/app/api/auth/signup/route";
import { POST as loginPOST } from "@/app/api/auth/login/route";
import { POST as logoutPOST } from "@/app/api/auth/logout/route";
import { GET as meGET } from "@/app/api/auth/me/route";
import { createSessionToken, toFallbackPublicUser, verifySessionToken } from "@/lib/server/auth";
import { readStoreData } from "@/lib/server/store";
import type { PublicUser } from "@/types/auth";

const TEST_SECRET = "pass3-unit-test-secret-0123456789abcdef";

let workDir: string;
let dataFile: string;

beforeEach(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), "radar-pass3-"));
  dataFile = path.join(workDir, "store.json");
  process.env.RADAR_DATA_FILE = dataFile;
  process.env.AUTH_SECRET = TEST_SECRET;
});

afterEach(async () => {
  delete process.env.RADAR_DATA_FILE;
  delete process.env.AUTH_SECRET;
  await rm(workDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface RequestOptions {
  method?: string;
  body?: string;
  cookie?: string;
  url?: string;
}

function makeRequest(pathname: string, options: RequestOptions = {}): Request {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.cookie) headers.cookie = options.cookie;
  return new Request(options.url ?? `http://localhost${pathname}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body,
  });
}

function postJson(pathname: string, body: unknown, cookie?: string): Request {
  return makeRequest(pathname, { method: "POST", body: JSON.stringify(body), cookie });
}

function cookiePair(response: Response): string {
  const header = response.headers.get("set-cookie") ?? "";
  return header.split(";")[0] ?? "";
}

interface Session {
  cookie: string;
  user: PublicUser;
}

let emailCounter = 0;
function uniqueEmail(prefix: string): string {
  emailCounter += 1;
  return `${prefix}-${emailCounter}@example.com`;
}

async function register(
  name: string,
  email: string,
  options: { password?: string; homeArea?: string } = {},
): Promise<Session> {
  const response = await signupPOST(
    postJson("/api/auth/signup", {
      name,
      email,
      password: options.password ?? "rahasia123",
      homeArea: options.homeArea ?? "Bekasi Barat",
    }),
  );
  expect(response.status).toBe(201);
  const body = (await response.json()) as { user: PublicUser };
  return { cookie: cookiePair(response), user: body.user };
}

async function readRawStore(): Promise<{
  users: Array<Record<string, unknown>>;
  monitorReports?: Array<Record<string, unknown>>;
  scheduledTrips?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}> {
  return JSON.parse(await readFile(dataFile, "utf8"));
}

async function errorBody(response: Response): Promise<{ code: string; message: string; field?: string }> {
  const payload = (await response.json()) as { error: { code: string; message: string; field?: string } };
  expect(response.headers.get("cache-control")).toBe("no-store");
  return payload.error;
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

describe("auth API", () => {
  it("rejects malformed JSON, non-object bodies, and invalid fields without writing to the store", async () => {
    const malformed = await signupPOST(makeRequest("/api/auth/signup", { method: "POST", body: "{not-json" }));
    expect(malformed.status).toBe(400);
    expect((await errorBody(malformed)).code).toBe("INVALID_JSON");

    for (const raw of ["[]", "null", '"text"', "42"]) {
      const nonObject = await signupPOST(makeRequest("/api/auth/signup", { method: "POST", body: raw }));
      expect(nonObject.status).toBe(400);
      expect((await errorBody(nonObject)).code).toBe("INVALID_REQUEST");
    }

    const emptyBody = await signupPOST(makeRequest("/api/auth/signup", { method: "POST" }));
    expect(emptyBody.status).toBe(400);
    expect((await errorBody(emptyBody)).code).toBe("INVALID_JSON");

    const base = { name: "Rani Pratama", email: "rani@example.com", password: "rahasia123", homeArea: "Bekasi Barat" };
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ ...base, name: undefined }, "name"],
      [{ ...base, name: "A" }, "name"],
      [{ ...base, name: "x".repeat(81) }, "name"],
      [{ ...base, name: 42 }, "name"],
      [{ ...base, email: undefined }, "email"],
      [{ ...base, email: "not-an-email" }, "email"],
      [{ ...base, email: "a@b" }, "email"],
      [{ ...base, email: "x".repeat(250) + "@example.com" }, "email"],
      [{ ...base, password: undefined }, "password"],
      [{ ...base, password: "short7" }, "password"],
      [{ ...base, password: "p".repeat(201) }, "password"],
      [{ ...base, password: 12345678 }, "password"],
      [{ ...base, homeArea: undefined }, "homeArea"],
      [{ ...base, homeArea: "B" }, "homeArea"],
      [{ ...base, homeArea: "h".repeat(81) }, "homeArea"],
    ];
    for (const [payload, field] of cases) {
      const response = await signupPOST(postJson("/api/auth/signup", payload));
      expect(response.status, `field ${field}`).toBe(400);
      const error = await errorBody(response);
      expect(error.field, `field ${field}`).toBe(field);
      expect(error.code).toBe("VALIDATION_ERROR");
      expect(error.message.length).toBeGreaterThan(0);
    }

    await expect(readFile(dataFile, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("signs up with scrypt-hashed password, sets an HttpOnly Lax cookie, and never returns passwordHash", async () => {
    const response = await signupPOST(
      postJson("/api/auth/signup", {
        name: "  Rani Pratama  ",
        email: "  Rani.Pratama@Example.COM ",
        password: "rahasia123",
        homeArea: "  Bekasi Barat ",
      }),
    );
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");

    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/^radar_session=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+;/);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).toContain("Max-Age=604800");
    expect(setCookie).not.toContain("Secure");

    const body = (await response.json()) as { user: Record<string, unknown> };
    expect(Object.keys(body.user).sort()).toEqual([
      "alertRadiusKm",
      "birthDate",
      "createdAt",
      "email",
      "home",
      "homeArea",
      "id",
      "name",
      "phone",
      "userCode",
      "work",
    ]);
    expect(body.user.userCode).toMatch(/^RDR-[A-HJ-NP-Z2-9]{6}$/);
    expect(body.user.phone).toBeNull();
    expect(body.user.birthDate).toBeNull();
    expect(body.user.name).toBe("Rani Pratama");
    expect(body.user.email).toBe("rani.pratama@example.com");
    expect(body.user.homeArea).toBe("Bekasi Barat");
    expect(body.user).not.toHaveProperty("passwordHash");
    expect(JSON.stringify(body)).not.toContain("rahasia123");
    expect(JSON.stringify(body)).not.toContain("scrypt$");

    // HTTPS requests get the Secure attribute; plain http does not.
    const secureResponse = await signupPOST(
      makeRequest("/api/auth/signup", {
        url: "https://localhost/api/auth/signup",
        method: "POST",
        body: JSON.stringify({ name: "Budi Santoso", email: "budi@example.com", password: "rahasia456", homeArea: "Depok" }),
      }),
    );
    expect(secureResponse.status).toBe(201);
    expect(secureResponse.headers.get("set-cookie")).toContain("; Secure");

    const rawFile = await readFile(dataFile, "utf8");
    expect(rawFile).not.toContain("rahasia123");
    expect(rawFile).not.toContain("rahasia456");
    const store = await readRawStore();
    expect(store.users).toHaveLength(2);
    const stored = store.users[0];
    expect(typeof stored.passwordHash).toBe("string");
    expect(stored.passwordHash as string).toMatch(/^scrypt\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    const [scheme, salt, hash] = (stored.passwordHash as string).split("$");
    expect(scheme).toBe("scrypt");
    expect(Buffer.from(salt, "base64")).toHaveLength(16);
    expect(Buffer.from(hash, "base64")).toHaveLength(64);
  });

  it("rejects duplicate emails case-insensitively with 409 EMAIL_TAKEN", async () => {
    await register("Rani Pratama", "rani@example.com");
    const duplicate = await signupPOST(
      postJson("/api/auth/signup", {
        name: "Rani Lain",
        email: "RANI@Example.com",
        password: "rahasia999",
        homeArea: "Depok",
      }),
    );
    expect(duplicate.status).toBe(409);
    const error = await errorBody(duplicate);
    expect(error.code).toBe("EMAIL_TAKEN");
    expect(error.field).toBe("email");
    const store = await readRawStore();
    expect(store.users).toHaveLength(1);
  });

  it("logs in with generic 401 errors, supports /me, survives a module reload, and logs out", async () => {
    const session = await register("Rani Pratama", "rani@example.com", { password: "rahasia123" });

    const unauthMe = await meGET(makeRequest("/api/auth/me"));
    expect(unauthMe.status).toBe(401);
    expect((await errorBody(unauthMe)).code).toBe("UNAUTHENTICATED");

    const forgedMe = await meGET(makeRequest("/api/auth/me", { cookie: "radar_session=abc.def" }));
    expect(forgedMe.status).toBe(401);

    const okMe = await meGET(makeRequest("/api/auth/me", { cookie: session.cookie }));
    expect(okMe.status).toBe(200);
    expect(okMe.headers.get("cache-control")).toBe("no-store");
    const meBody = (await okMe.json()) as { user: Record<string, unknown> };
    expect(meBody.user.id).toBe(session.user.id);
    expect(meBody.user).not.toHaveProperty("passwordHash");

    // Wrong password and unknown email return the exact same generic error.
    const wrongPassword = await loginPOST(postJson("/api/auth/login", { email: "rani@example.com", password: "salah-sekali" }));
    const unknownEmail = await loginPOST(postJson("/api/auth/login", { email: "nobody@example.com", password: "rahasia123" }));
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    const wrongError = await errorBody(wrongPassword);
    const unknownError = await errorBody(unknownEmail);
    expect(wrongError.code).toBe("INVALID_CREDENTIALS");
    expect(unknownError.code).toBe("INVALID_CREDENTIALS");
    expect(wrongError.message).toBe(unknownError.message);
    // The message is deliberately generic: it must not reveal whether the email exists.
    expect(wrongError.message).not.toMatch(/tidak terdaftar|tidak ditemukan|unknown|not found/i);
    expect(wrongError.message).not.toContain("salah-sekali");
    expect(wrongError.message).not.toContain("rahasia123");

    const missingPassword = await loginPOST(postJson("/api/auth/login", { email: "rani@example.com" }));
    expect(missingPassword.status).toBe(400);
    expect((await errorBody(missingPassword)).field).toBe("password");

    // Login normalises the email case and issues a working cookie.
    const login = await loginPOST(postJson("/api/auth/login", { email: "  RANI@Example.com ", password: "rahasia123" }));
    expect(login.status).toBe(200);
    const loginBody = (await login.json()) as { user: PublicUser };
    expect(loginBody.user.id).toBe(session.user.id);
    expect(loginBody.user).not.toHaveProperty("passwordHash");
    const loginCookie = cookiePair(login);
    expect(loginCookie).toContain("radar_session=");

    const meAfterLogin = await meGET(makeRequest("/api/auth/me", { cookie: loginCookie }));
    expect(meAfterLogin.status).toBe(200);

    // A brand-new module instance (simulating a server restart) still resolves the session from disk.
    vi.resetModules();
    const freshMe = await import("@/app/api/auth/me/route");
    const freshResponse = await freshMe.GET(makeRequest("/api/auth/me", { cookie: loginCookie }));
    expect(freshResponse.status).toBe(200);
    const freshBody = (await freshResponse.json()) as { user: PublicUser };
    expect(freshBody.user.email).toBe("rani@example.com");

    // Tampering with the signature invalidates the cookie.
    const [name, token] = loginCookie.split("=");
    const tamperedSignature = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
    const tampered = await meGET(makeRequest("/api/auth/me", { cookie: `${name}=${tamperedSignature}` }));
    expect(tampered.status).toBe(401);

    // Logout clears the cookie.
    const logout = await logoutPOST(makeRequest("/api/auth/logout", { method: "POST", cookie: loginCookie }));
    expect(logout.status).toBe(200);
    expect(logout.headers.get("cache-control")).toBe("no-store");
    expect(await logout.json()).toEqual({ ok: true });
    const clearCookie = logout.headers.get("set-cookie") ?? "";
    expect(clearCookie).toMatch(/^radar_session=;/);
    expect(clearCookie).toContain("Max-Age=0");
    expect(clearCookie).toContain("HttpOnly");
    expect(clearCookie).toContain("SameSite=Lax");
    expect(clearCookie).toContain("Path=/");
  });

  it("generates and persists an auth secret in the data directory when AUTH_SECRET is unset", async () => {
    delete process.env.AUTH_SECRET;
    const session = await register("Rani Pratama", "rani@example.com");
    expect(session.cookie).toContain("radar_session=");

    const secretFile = path.join(path.dirname(dataFile), "auth-secret");
    const secret = (await readFile(secretFile, "utf8")).trim();
    expect(secret.length).toBeGreaterThanOrEqual(32);
    const info = await stat(secretFile);
    expect(info.mode & 0o777).toBe(0o600);

    const me = await meGET(makeRequest("/api/auth/me", { cookie: session.cookie }));
    expect(me.status).toBe(200);

    // A second secret read reuses the file instead of generating a new one.
    vi.resetModules();
    const freshMe = await import("@/app/api/auth/me/route");
    const fresh = await freshMe.GET(makeRequest("/api/auth/me", { cookie: session.cookie }));
    expect(fresh.status).toBe(200);
    expect((await readFile(secretFile, "utf8")).trim()).toBe(secret);
  });

  it("does not create an auth-secret file when AUTH_SECRET is configured", async () => {
    await register("Rani Pratama", "rani@example.com");
    await expect(stat(path.join(path.dirname(dataFile), "auth-secret"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
});

// ---------------------------------------------------------------------------
// Store safety
// ---------------------------------------------------------------------------

describe("file-backed store safety", () => {
  it("creates nested data directories lazily and never writes at import time", async () => {
    await expect(readFile(dataFile, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    const nested = path.join(workDir, "nested", "deeper", "store.json");
    process.env.RADAR_DATA_FILE = nested;

    const session = await register("Rani Pratama", uniqueEmail("author"));
    const store = JSON.parse(await readFile(nested, "utf8")) as {
      users: unknown[];
      monitorReports?: unknown[];
      scheduledTrips?: unknown[];
      [key: string]: unknown;
    };
    expect(store.users).toHaveLength(1);
    expect(store.monitorReports).toEqual([]);
    expect(store.scheduledTrips).toEqual([]);
    expect(store).not.toHaveProperty("posts");
    expect(store).not.toHaveProperty("requests");

    const me = await meGET(makeRequest("/api/auth/me", { cookie: session.cookie }));
    expect(me.status).toBe(200);
  });

  it("ignores legacy removed-feature keys and safely fills missing collections", async () => {
    await writeFile(
      dataFile,
      JSON.stringify({
        users: [],
        posts: [{ id: "legacy-post" }],
        requests: [{ id: "legacy-request" }],
        monitorReports: [],
      }),
      "utf8",
    );
    const data = await readStoreData();
    expect(data).toEqual({
      users: [],
      monitorReports: [],
      scheduledTrips: [],
      guideRatings: [],
      passwordResetTokens: [],
    });
  });

  it("surfaces a corrupt store as a 500 without overwriting the file", async () => {
    const author = await register("Rani Pratama", uniqueEmail("author"));
    const corruptContent = "{ this is not valid json";
    await writeFile(dataFile, corruptContent, "utf8");

    const me = await meGET(makeRequest("/api/auth/me", { cookie: author.cookie }));
    expect(me.status).toBe(500);
    expect((await errorBody(me)).code).toBe("STORE_UNAVAILABLE");

    const login = await loginPOST(
      postJson("/api/auth/login", { email: author.user.email, password: "rahasia123" }),
    );
    expect(login.status).toBe(500);
    expect((await errorBody(login)).code).toBe("STORE_UNAVAILABLE");

    const signup = await signupPOST(
      postJson("/api/auth/signup", { name: "Orang Baru", email: "baru@example.com", password: "rahasia123", homeArea: "Depok" }),
    );
    expect(signup.status).toBe(500);
    expect((await errorBody(signup)).code).toBe("STORE_UNAVAILABLE");

    // The corrupt file is preserved byte-for-byte for manual recovery.
    expect(await readFile(dataFile, "utf8")).toBe(corruptContent);

    // Structurally wrong JSON is also treated as corrupt instead of silently reset.
    const wrongShape = JSON.stringify({ users: "nope", monitorReports: [] });
    await writeFile(dataFile, wrongShape, "utf8");
    const wrongShapeMe = await meGET(makeRequest("/api/auth/me", { cookie: author.cookie }));
    expect(wrongShapeMe.status).toBe(500);
    expect(await readFile(dataFile, "utf8")).toBe(wrongShape);

    // Restoring valid content brings auth back, even with legacy extra top-level keys.
    await writeFile(dataFile, JSON.stringify({ users: [], posts: [], requests: [] }), "utf8");
    const recovered = await signupPOST(
      postJson("/api/auth/signup", { name: "Orang Baru", email: "baru@example.com", password: "rahasia123", homeArea: "Depok" }),
    );
    expect(recovered.status).toBe(201);
    const rewritten = await readRawStore();
    expect(rewritten.users).toHaveLength(1);
    expect(rewritten).not.toHaveProperty("posts");
    expect(rewritten).not.toHaveProperty("requests");
  });

  it("keeps session cookies valid across store reloads while the same secret is used", async () => {
    const author = await register("Rani Pratama", uniqueEmail("author"));

    vi.resetModules();
    const freshMe = await import("@/app/api/auth/me/route");
    const response = await freshMe.GET(makeRequest("/api/auth/me", { cookie: author.cookie }));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { user: PublicUser };
    expect(body.user.id).toBe(author.user.id);
    expect(body.user.email).toBe(author.user.email);
  });

  it("embeds display claims in the signed session token for serverless guidebook fallback", async () => {
    const token = await createSessionToken("user-123", Date.now(), {
      name: "Rani Pratama",
      homeArea: "Bekasi Barat",
    });
    const payload = await verifySessionToken(token);
    expect(payload).toMatchObject({
      sub: "user-123",
      name: "Rani Pratama",
      homeArea: "Bekasi Barat",
    });
    const fallback = toFallbackPublicUser(payload!);
    expect(fallback).toMatchObject({
      id: "user-123",
      name: "Rani Pratama",
      email: "",
      homeArea: "Bekasi Barat",
      createdAt: "",
      home: null,
      work: null,
      alertRadiusKm: 5,
      phone: null,
      birthDate: null,
    });
    expect(fallback?.userCode).toMatch(/^RDR-[A-HJ-NP-Z2-9]{6}$/);

    const legacy = await createSessionToken("user-456");
    const legacyPayload = await verifySessionToken(legacy);
    expect(legacyPayload?.sub).toBe("user-456");
    expect(toFallbackPublicUser(legacyPayload!)).toBeNull();

    const [, signature] = token.split(".");
    const tamperedPayload = Buffer.from(
      JSON.stringify({ ...payload, name: "Orang Lain" }),
      "utf8",
    ).toString("base64url");
    expect(await verifySessionToken(`${tamperedPayload}.${signature}`)).toBeNull();
  });
});
