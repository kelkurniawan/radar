import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { POST as signupPOST } from "@/app/api/auth/signup/route";
import { POST as loginPOST } from "@/app/api/auth/login/route";
import { POST as logoutPOST } from "@/app/api/auth/logout/route";
import { GET as meGET } from "@/app/api/auth/me/route";
import { GET as corideGET, POST as coridePOST } from "@/app/api/coride/route";
import { POST as requestPOST, PATCH as requestPATCH } from "@/app/api/coride/[id]/request/route";
import { wibDateString } from "@/lib/server/coride";
import { createSessionToken, toFallbackPublicUser, verifySessionToken } from "@/lib/server/auth";
import type { PublicUser } from "@/types/auth";
import type {
  CoRideBrowsePost,
  CoRideIncomingRequest,
  CoRideListResponse,
  CoRideMyRequest,
  CoRideOwnerPost,
  CoRideSentRequest,
} from "@/types/coride";

const TEST_SECRET = "pass3-unit-test-secret-0123456789abcdef";
const DAY_MS = 24 * 60 * 60 * 1000;
const PICKUP_SECRET = "Jl. Melati No. 12 RT 03/RW 05, kode PICKUP-RAHASIA-77";
const DROPOFF_SECRET = "Lobi Menara Sudirman lantai 5, kode DROPOFF-RAHASIA-88";

let workDir: string;
let dataFile: string;

beforeEach(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), "rutekita-pass3-"));
  dataFile = path.join(workDir, "store.json");
  process.env.RUTEKITA_DATA_FILE = dataFile;
  process.env.AUTH_SECRET = TEST_SECRET;
});

afterEach(async () => {
  delete process.env.RUTEKITA_DATA_FILE;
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

function patchJson(pathname: string, body: unknown, cookie?: string): Request {
  return makeRequest(pathname, { method: "PATCH", body: JSON.stringify(body), cookie });
}

function routeContext(id: string): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id }) };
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

function isoIn(ms: number): string {
  return new Date(Date.now() + ms).toISOString();
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** `YYYY-MM-DDTHH:mm` in Asia/Jakarta for an instant `ms` from now. */
function naiveWibIn(ms: number): string {
  const shifted = new Date(Date.now() + ms + 7 * 60 * 60 * 1000);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}T${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`;
}

function validPostPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    originId: "bekasi-barat",
    destinationId: "sudirman",
    departureTime: isoIn(2 * DAY_MS),
    seatsAvailable: 2,
    exactPickup: PICKUP_SECRET,
    exactDropoff: DROPOFF_SECRET,
    notes: "Berangkat tepat waktu",
    ...overrides,
  };
}

async function createPostResponse(
  cookie: string,
  overrides: Record<string, unknown> = {},
): Promise<Response> {
  return coridePOST(postJson("/api/coride", validPostPayload(overrides), cookie));
}

async function createPost(cookie: string, overrides: Record<string, unknown> = {}): Promise<CoRideOwnerPost> {
  const response = await createPostResponse(cookie, overrides);
  if (response.status !== 201) {
    throw new Error(`Expected 201 creating post, got ${response.status}: ${await response.text()}`);
  }
  const body = (await response.json()) as { post: CoRideOwnerPost };
  return body.post;
}

async function listFor(cookie: string, query = ""): Promise<CoRideListResponse> {
  const response = await corideGET(makeRequest(`/api/coride${query}`, { cookie }));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  return (await response.json()) as CoRideListResponse;
}

async function sendRequest(
  cookie: string,
  postId: string,
  body: Record<string, unknown> = {},
): Promise<Response> {
  return requestPOST(postJson(`/api/coride/${postId}/request`, body, cookie), routeContext(postId));
}

async function sendRequestOk(
  cookie: string,
  postId: string,
  body: Record<string, unknown> = {},
): Promise<CoRideSentRequest> {
  const response = await sendRequest(cookie, postId, body);
  if (response.status !== 201) {
    throw new Error(`Expected 201 sending request, got ${response.status}: ${await response.text()}`);
  }
  const payload = (await response.json()) as { request: CoRideSentRequest };
  return payload.request;
}

async function respond(
  cookie: string,
  postId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  return requestPATCH(patchJson(`/api/coride/${postId}/request`, body, cookie), routeContext(postId));
}

async function readRawStore(): Promise<{
  users: Array<Record<string, unknown>>;
  posts: Array<Record<string, unknown>>;
  requests: Array<Record<string, unknown>>;
}> {
  return JSON.parse(await readFile(dataFile, "utf8"));
}

async function writeRawStore(store: unknown): Promise<void> {
  await writeFile(dataFile, JSON.stringify(store, null, 2), "utf8");
}

async function errorBody(response: Response): Promise<{ code: string; message: string; field?: string }> {
  const payload = (await response.json()) as { error: { code: string; message: string; field?: string } };
  expect(response.headers.get("cache-control")).toBe("no-store");
  return payload.error;
}

function findPost(list: CoRideListResponse, postId: string): CoRideBrowsePost {
  const post = list.posts.find((candidate) => candidate.id === postId);
  if (!post) throw new Error(`Post ${postId} missing from browse list`);
  return post;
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
    expect(setCookie).toMatch(/^rutekita_session=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+;/);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).toContain("Max-Age=604800");
    expect(setCookie).not.toContain("Secure");

    const body = (await response.json()) as { user: Record<string, unknown> };
    expect(Object.keys(body.user).sort()).toEqual(["createdAt", "email", "homeArea", "id", "name"]);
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

    const forgedMe = await meGET(makeRequest("/api/auth/me", { cookie: "rutekita_session=abc.def" }));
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
    expect(loginCookie).toContain("rutekita_session=");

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
    expect(clearCookie).toMatch(/^rutekita_session=;/);
    expect(clearCookie).toContain("Max-Age=0");
    expect(clearCookie).toContain("HttpOnly");
    expect(clearCookie).toContain("SameSite=Lax");
    expect(clearCookie).toContain("Path=/");
  });

  it("generates and persists an auth secret in the data directory when AUTH_SECRET is unset", async () => {
    delete process.env.AUTH_SECRET;
    const session = await register("Rani Pratama", "rani@example.com");
    expect(session.cookie).toContain("rutekita_session=");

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
// Co-ride authorization and creation
// ---------------------------------------------------------------------------

describe("co-ride creation API", () => {
  it("requires authentication for every co-ride endpoint and writes nothing", async () => {
    const list = await corideGET(makeRequest("/api/coride"));
    expect(list.status).toBe(401);
    expect((await errorBody(list)).code).toBe("UNAUTHENTICATED");

    const create = await coridePOST(postJson("/api/coride", validPostPayload()));
    expect(create.status).toBe(401);
    expect((await errorBody(create)).code).toBe("UNAUTHENTICATED");

    const request = await requestPOST(postJson("/api/coride/some-post/request", {}, undefined), routeContext("some-post"));
    expect(request.status).toBe(401);
    expect((await errorBody(request)).code).toBe("UNAUTHENTICATED");

    const respondReq = await requestPATCH(
      patchJson("/api/coride/some-post/request", { requestId: "r1", action: "accept" }),
      routeContext("some-post"),
    );
    expect(respondReq.status).toBe(401);
    expect((await errorBody(respondReq)).code).toBe("UNAUTHENTICATED");

    const badCookie = await corideGET(makeRequest("/api/coride", { cookie: "rutekita_session=bogus.token" }));
    expect(badCookie.status).toBe(401);

    await expect(readFile(dataFile, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("validates every create field and persists nothing on failure", async () => {
    const author = await register("Rani Pratama", uniqueEmail("author"));

    const malformed = await coridePOST(
      makeRequest("/api/coride", { method: "POST", body: "{oops", cookie: author.cookie }),
    );
    expect(malformed.status).toBe(400);
    expect((await errorBody(malformed)).code).toBe("INVALID_JSON");

    const cases: Array<[Record<string, unknown>, string, string?]> = [
      [{ originId: "atlantis" }, "originId", "INVALID_ORIGIN"],
      [{ originId: 42 }, "originId", "INVALID_REQUEST"],
      [{ originId: undefined }, "originId", "INVALID_REQUEST"],
      [{ destinationId: "atlantis" }, "destinationId", "INVALID_DESTINATION"],
      [{ destinationId: "bekasi-barat" }, "destinationId", "SAME_LOCATION"],
      // Calendar rollover trap: 31 February must not silently become March.
      [{ departureTime: "2031-02-31T10:00" }, "departureTime", "INVALID_DEPARTURE"],
      [{ departureTime: "2031-05-20T25:00" }, "departureTime", "INVALID_DEPARTURE"],
      [{ departureTime: "besok pagi" }, "departureTime", "INVALID_DEPARTURE"],
      [{ departureTime: "2031-05-20" }, "departureTime", "INVALID_DEPARTURE"],
      [{ departureTime: new Date(Date.now() - 60 * 60 * 1000).toISOString() }, "departureTime", "INVALID_DEPARTURE"],
      [{ departureTime: 12345 }, "departureTime", "INVALID_DEPARTURE"],
      [{ seatsAvailable: 0 }, "seatsAvailable", "INVALID_SEATS"],
      [{ seatsAvailable: 7 }, "seatsAvailable", "INVALID_SEATS"],
      [{ seatsAvailable: 1.5 }, "seatsAvailable", "INVALID_SEATS"],
      [{ seatsAvailable: "2" }, "seatsAvailable", "INVALID_SEATS"],
      [{ seatsAvailable: undefined }, "seatsAvailable", "INVALID_SEATS"],
      [{ exactPickup: undefined }, "exactPickup", "INVALID_REQUEST"],
      [{ exactPickup: "ab" }, "exactPickup", "INVALID_REQUEST"],
      [{ exactPickup: "x".repeat(201) }, "exactPickup", "INVALID_REQUEST"],
      [{ exactPickup: 12 }, "exactPickup", "INVALID_REQUEST"],
      [{ exactDropoff: undefined }, "exactDropoff", "INVALID_REQUEST"],
      [{ exactDropoff: "  " }, "exactDropoff", "INVALID_REQUEST"],
      [{ exactDropoff: "y".repeat(201) }, "exactDropoff", "INVALID_REQUEST"],
      [{ notes: "n".repeat(301) }, "notes", "INVALID_NOTES"],
      [{ notes: 42 }, "notes", "INVALID_REQUEST"],
    ];

    for (const [overrides, field, code] of cases) {
      const response = await createPostResponse(author.cookie, overrides);
      expect(response.status, `expected 400 for ${JSON.stringify(overrides).slice(0, 80)}`).toBe(400);
      const error = await errorBody(response);
      expect(error.field, JSON.stringify(overrides).slice(0, 80)).toBe(field);
      if (code) expect(error.code).toBe(code);
    }

    // Past times from the naive WIB format are rejected as well.
    const pastNaive = await createPostResponse(author.cookie, { departureTime: naiveWibIn(-2 * 60 * 60 * 1000) });
    expect(pastNaive.status).toBe(400);
    expect((await errorBody(pastNaive)).field).toBe("departureTime");

    const store = await readRawStore();
    expect(store.posts).toHaveLength(0);
  });

  it("interprets naive departure times as Asia/Jakarta (WIB) and accepts ISO datetimes", async () => {
    const author = await register("Rani Pratama", uniqueEmail("author"));

    const naive = await createPost(author.cookie, { departureTime: "2031-05-20T08:15" });
    expect(naive.departureTime).toBe("2031-05-20T01:15:00.000Z");

    const offset = await createPost(author.cookie, { departureTime: "2031-05-20T08:15:00+07:00" });
    expect(offset.departureTime).toBe("2031-05-20T01:15:00.000Z");

    const utc = await createPost(author.cookie, { departureTime: "2031-05-20T01:15:00.000Z" });
    expect(utc.departureTime).toBe("2031-05-20T01:15:00.000Z");

    const otherOffset = await createPost(author.cookie, { departureTime: "2031-05-20T03:15:00+09:00" });
    expect(otherOffset.departureTime).toBe("2031-05-19T18:15:00.000Z");

    // 00:30 WIB is still the previous day in UTC; the WIB date helper has to agree.
    const midnightWib = await createPost(author.cookie, { departureTime: "2031-05-20T00:30" });
    expect(midnightWib.departureTime).toBe("2031-05-19T17:30:00.000Z");
    expect(wibDateString(new Date(midnightWib.departureTime))).toBe("2031-05-20");

    // Right around now the naive WIB formatter must still round-trip to the same minute.
    const soon = await createPost(author.cookie, { departureTime: naiveWibIn(3 * 60 * 60 * 1000) });
    expect(new Date(soon.departureTime).getTime()).toBeGreaterThan(Date.now());
  });

  it("creates a post with owner view (exact fields, empty requests) and trims text fields", async () => {
    const author = await register("Rani Pratama", uniqueEmail("author"), { homeArea: "Bekasi Barat" });
    const response = await createPostResponse(author.cookie, {
      seatsAvailable: 3,
      exactPickup: `  ${PICKUP_SECRET}  `,
      exactDropoff: `  ${DROPOFF_SECRET}  `,
      notes: "  Berangkat tepat waktu  ",
    });
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const { post } = (await response.json()) as { post: CoRideOwnerPost };

    expect(post.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(post.originId).toBe("bekasi-barat");
    expect(post.originArea).toBe("Bekasi Barat");
    expect(post.destinationId).toBe("sudirman");
    expect(post.destinationArea).toBe("Sudirman");
    expect(post.seatsAvailable).toBe(3);
    expect(post.status).toBe("open");
    expect(post.exactPickup).toBe(PICKUP_SECRET);
    expect(post.exactDropoff).toBe(DROPOFF_SECRET);
    expect(post.notes).toBe("Berangkat tepat waktu");
    expect(post.isOwner).toBe(true);
    expect(post.requests).toEqual([]);

    const noNotes = await createPost(author.cookie, { notes: undefined });
    expect(noNotes.notes).toBe("");

    const store = await readRawStore();
    expect(store.posts).toHaveLength(2);
    expect(store.posts[0].authorId).toBe(author.user.id);
    expect(store.posts[0].status).toBe("open");
  });
});

// ---------------------------------------------------------------------------
// Browse, request, accept, privacy
// ---------------------------------------------------------------------------

describe("co-ride privacy and request lifecycle", () => {
  it("keeps exact pickup/dropoff private until a request is accepted, then reveals it only to that requester", async () => {
    const author = await register("Rani Author", uniqueEmail("author"), { homeArea: "Bekasi Barat" });
    const requester = await register("Budi Requester", uniqueEmail("requester"), { homeArea: "Depok" });
    const third = await register("Sari Ketiga", uniqueEmail("third"), { homeArea: "Tangerang" });

    const post = await createPost(author.cookie, {
      departureTime: isoIn(2 * DAY_MS),
      seatsAvailable: 2,
      notes: "Postingan unik PASS3-PRIVACY",
    });

    // Author sees their own post under myPosts with exact fields, never as a browse post.
    const authorList = await listFor(author.cookie);
    expect(authorList.posts.some((candidate) => candidate.id === post.id)).toBe(false);
    const authorOwn = authorList.myPosts.find((candidate) => candidate.id === post.id);
    expect(authorOwn).toBeTruthy();
    expect(authorOwn?.exactPickup).toBe(PICKUP_SECRET);
    expect(authorOwn?.exactDropoff).toBe(DROPOFF_SECRET);
    expect(authorOwn?.requests).toEqual([]);
    expect(authorList.myRequests).toEqual([]);

    // Requester browse view: no exact keys at all, no author email, no password hash.
    const before = await listFor(requester.cookie);
    const browseBefore = findPost(before, post.id);
    expect("exactPickup" in browseBefore).toBe(false);
    expect("exactDropoff" in browseBefore).toBe(false);
    expect(browseBefore.viewerRequestStatus).toBeNull();
    expect(browseBefore.canRequest).toBe(true);
    expect(browseBefore.isOwner).toBe(false);
    expect(browseBefore.seatsAvailable).toBe(2);
    expect(browseBefore.status).toBe("open");
    expect(browseBefore.author).toMatchObject({ name: "Rani Author", homeArea: "Bekasi Barat" });
    expect(browseBefore.author).not.toHaveProperty("email");
    expect(browseBefore.author).not.toHaveProperty("passwordHash");
    expect(browseBefore.notes).toBe("Postingan unik PASS3-PRIVACY");
    const browseJson = JSON.stringify(before);
    expect(browseJson).not.toContain(PICKUP_SECRET);
    expect(browseJson).not.toContain(DROPOFF_SECRET);
    expect(browseJson).not.toContain(author.user.email);
    expect(browseJson).not.toContain("passwordHash");
    expect(browseJson).not.toContain("scrypt$");

    // Filters.
    expect(findPost(await listFor(requester.cookie, "?originId=bekasi-barat"), post.id).id).toBe(post.id);
    expect(findPost(await listFor(requester.cookie, "?destinationId=sudirman"), post.id).id).toBe(post.id);
    expect(
      findPost(await listFor(requester.cookie, "?originId=bekasi-barat&destinationId=sudirman"), post.id).id,
    ).toBe(post.id);
    expect((await listFor(requester.cookie, "?originId=bekasi-barat&destinationId=scbd")).posts.some((p) => p.id === post.id)).toBe(false);
    expect((await listFor(requester.cookie, "?originId=monas")).posts.some((p) => p.id === post.id)).toBe(false);
    expect((await listFor(requester.cookie, "?destinationId=monas")).posts.some((p) => p.id === post.id)).toBe(false);
    const postDate = wibDateString(new Date(post.departureTime));
    expect(findPost(await listFor(requester.cookie, `?date=${postDate}`), post.id).id).toBe(post.id);
    const otherDate = wibDateString(new Date(new Date(post.departureTime).getTime() + 5 * DAY_MS));
    expect((await listFor(requester.cookie, `?date=${otherDate}`)).posts.some((p) => p.id === post.id)).toBe(false);
    // Empty query values mean "no filter".
    expect(findPost(await listFor(requester.cookie, "?originId=&destinationId=&date="), post.id).id).toBe(post.id);

    for (const [query, field] of [
      ["?originId=atlantis", "originId"],
      ["?destinationId=atlantis", "destinationId"],
      ["?date=2031-02-31", "date"],
      ["?date=besok", "date"],
    ] as const) {
      const bad = await corideGET(makeRequest(`/api/coride${query}`, { cookie: requester.cookie }));
      expect(bad.status).toBe(400);
      const error = await errorBody(bad);
      expect(error.code).toBe("INVALID_FILTER");
      expect(error.field).toBe(field);
    }

    // Author cannot request their own post.
    const ownRequest = await sendRequest(author.cookie, post.id);
    expect(ownRequest.status).toBe(400);
    expect((await errorBody(ownRequest)).code).toBe("OWN_POST");

    // Unknown post / unknown id handling.
    const missingPost = await sendRequest(requester.cookie, "00000000-0000-4000-8000-000000000000");
    expect(missingPost.status).toBe(404);
    expect((await errorBody(missingPost)).code).toBe("POST_NOT_FOUND");

    // Requester sends a request (with whitespace-trimmed message).
    const requestResponse = await sendRequest(requester.cookie, post.id, { message: "  Bisa ikut dari Bekasi?  " });
    expect(requestResponse.status).toBe(201);
    expect(requestResponse.headers.get("cache-control")).toBe("no-store");
    const sentBody = (await requestResponse.json()) as { request: CoRideSentRequest };
    expect(sentBody.request.status).toBe("pending");
    expect(sentBody.request.message).toBe("Bisa ikut dari Bekasi?");
    expect(sentBody.request.postId).toBe(post.id);
    expect(sentBody.request.requesterId).toBe(requester.user.id);
    expect(JSON.stringify(sentBody)).not.toContain(PICKUP_SECRET);
    expect(JSON.stringify(sentBody)).not.toContain(DROPOFF_SECRET);
    expect("exactPickup" in sentBody.request).toBe(false);
    expect("exactDropoff" in sentBody.request).toBe(false);

    // Duplicate request from the same requester is always rejected.
    const duplicate = await sendRequest(requester.cookie, post.id, { message: "Sekali lagi" });
    expect(duplicate.status).toBe(409);
    expect((await errorBody(duplicate)).code).toBe("DUPLICATE_REQUEST");

    // Overlong and wrong-typed messages are rejected.
    expect((await sendRequest(third.cookie, post.id, { message: "m".repeat(301) })).status).toBe(400);
    expect((await sendRequest(third.cookie, post.id, { message: 123 })).status).toBe(400);

    // Pending state: still no exact fields anywhere for the requester.
    const pendingList = await listFor(requester.cookie);
    const pendingBrowse = findPost(pendingList, post.id);
    expect(pendingBrowse.viewerRequestStatus).toBe("pending");
    expect(pendingBrowse.canRequest).toBe(false);
    expect("exactPickup" in pendingBrowse).toBe(false);
    expect("exactDropoff" in pendingBrowse).toBe(false);
    expect(pendingList.myRequests).toHaveLength(1);
    const pendingRequest = pendingList.myRequests[0];
    expect(pendingRequest.status).toBe("pending");
    expect(pendingRequest.post).toEqual({
      postId: post.id,
      authorName: "Rani Author",
      originArea: "Bekasi Barat",
      destinationArea: "Sudirman",
      departureTime: post.departureTime,
      status: "open",
    });
    expect("exactPickup" in pendingRequest).toBe(false);
    expect("exactDropoff" in pendingRequest).toBe(false);
    const pendingJson = JSON.stringify(pendingList);
    expect(pendingJson).not.toContain(PICKUP_SECRET);
    expect(pendingJson).not.toContain(DROPOFF_SECRET);
    expect(pendingJson).not.toContain("passwordHash");
    expect(pendingJson).not.toContain(author.user.email);

    // Author sees the incoming request with requester summary, but not requester email/hash.
    const authorPending = await listFor(author.cookie);
    const ownPending = authorPending.myPosts.find((candidate) => candidate.id === post.id);
    expect(ownPending?.requests).toHaveLength(1);
    const incoming = ownPending?.requests[0] as CoRideIncomingRequest;
    expect(incoming.status).toBe("pending");
    expect(incoming.message).toBe("Bisa ikut dari Bekasi?");
    expect(incoming.respondedAt).toBeNull();
    expect(incoming.requester).toMatchObject({ id: requester.user.id, name: "Budi Requester", homeArea: "Depok" });
    expect(incoming.requester).not.toHaveProperty("email");
    const authorJson = JSON.stringify(authorPending);
    expect(authorJson).not.toContain(requester.user.email);
    expect(authorJson).not.toContain("passwordHash");
    expect(authorJson).not.toContain("scrypt$");

    // Third user also requests (for the decline path).
    const thirdRequest = await sendRequestOk(third.cookie, post.id);

    // Invalid respond payloads.
    const badAction = await respond(author.cookie, post.id, { requestId: sentBody.request.id, action: "maybe" });
    expect(badAction.status).toBe(400);
    expect((await errorBody(badAction)).code).toBe("INVALID_ACTION");
    const missingRequestId = await respond(author.cookie, post.id, { action: "accept" });
    expect(missingRequestId.status).toBe(400);
    expect((await errorBody(missingRequestId)).field).toBe("requestId");
    const unknownRequest = await respond(author.cookie, post.id, { requestId: "nope", action: "accept" });
    expect(unknownRequest.status).toBe(404);
    expect((await errorBody(unknownRequest)).code).toBe("REQUEST_NOT_FOUND");
    const malformedPatch = await requestPATCH(
      makeRequest(`/api/coride/${post.id}/request`, { method: "PATCH", body: "{bad", cookie: author.cookie }),
      routeContext(post.id),
    );
    expect(malformedPatch.status).toBe(400);
    expect((await errorBody(malformedPatch)).code).toBe("INVALID_JSON");

    // A non-author can never accept or decline.
    const forbidden = await respond(third.cookie, post.id, { requestId: sentBody.request.id, action: "accept" });
    expect(forbidden.status).toBe(403);
    const forbiddenError = await errorBody(forbidden);
    expect(forbiddenError.code).toBe("FORBIDDEN");
    expect(forbiddenError.message).not.toContain(PICKUP_SECRET);
    // Requester also cannot self-accept.
    const selfAccept = await respond(requester.cookie, post.id, { requestId: sentBody.request.id, action: "accept" });
    expect(selfAccept.status).toBe(403);

    // Still private after the forbidden attempts.
    expect(JSON.stringify(await listFor(requester.cookie))).not.toContain(PICKUP_SECRET);

    // Author accepts the first request.
    const accept = await respond(author.cookie, post.id, { requestId: sentBody.request.id, action: "accept" });
    expect(accept.status).toBe(200);
    expect(accept.headers.get("cache-control")).toBe("no-store");
    const acceptBody = (await accept.json()) as { request: CoRideIncomingRequest; post: CoRideOwnerPost };
    expect(acceptBody.request.id).toBe(sentBody.request.id);
    expect(acceptBody.request.status).toBe("accepted");
    expect(typeof acceptBody.request.respondedAt).toBe("string");
    expect(acceptBody.request.requester).toMatchObject({ name: "Budi Requester", homeArea: "Depok" });
    expect(acceptBody.post.id).toBe(post.id);
    expect(acceptBody.post.seatsAvailable).toBe(1);
    expect(acceptBody.post.status).toBe("open");
    expect(acceptBody.post.exactPickup).toBe(PICKUP_SECRET);
    expect(acceptBody.post.requests.map((r) => r.status).sort()).toEqual(["accepted", "pending"]);

    // Responding twice is a conflict.
    const again = await respond(author.cookie, post.id, { requestId: sentBody.request.id, action: "accept" });
    expect(again.status).toBe(409);
    expect((await errorBody(again)).code).toBe("REQUEST_NOT_PENDING");

    // Accepted requester now sees exact details in myRequests and on the browse post.
    const accepted = await listFor(requester.cookie);
    expect(accepted.myRequests).toHaveLength(1);
    const acceptedRequest = accepted.myRequests[0];
    expect(acceptedRequest.status).toBe("accepted");
    expect(acceptedRequest.exactPickup).toBe(PICKUP_SECRET);
    expect(acceptedRequest.exactDropoff).toBe(DROPOFF_SECRET);
    expect(acceptedRequest.post.status).toBe("open");
    expect(typeof acceptedRequest.respondedAt).toBe("string");
    const acceptedBrowse = findPost(accepted, post.id);
    expect(acceptedBrowse.viewerRequestStatus).toBe("accepted");
    expect(acceptedBrowse.canRequest).toBe(false);
    expect(acceptedBrowse.seatsAvailable).toBe(1);
    expect(acceptedBrowse.exactPickup).toBe(PICKUP_SECRET);
    expect(acceptedBrowse.exactDropoff).toBe(DROPOFF_SECRET);

    // Third user (still pending, then declined) never sees the exact fields.
    const thirdPending = await listFor(third.cookie);
    const thirdBrowsePending = findPost(thirdPending, post.id);
    expect(thirdBrowsePending.viewerRequestStatus).toBe("pending");
    expect("exactPickup" in thirdBrowsePending).toBe(false);
    expect("exactDropoff" in thirdBrowsePending).toBe(false);
    expect("exactPickup" in thirdPending.myRequests[0]).toBe(false);
    expect(JSON.stringify(thirdPending)).not.toContain(PICKUP_SECRET);
    expect(JSON.stringify(thirdPending)).not.toContain(DROPOFF_SECRET);

    const decline = await respond(author.cookie, post.id, { requestId: thirdRequest.id, action: "decline" });
    expect(decline.status).toBe(200);
    const declineBody = (await decline.json()) as { request: CoRideIncomingRequest; post: CoRideOwnerPost };
    expect(declineBody.request.status).toBe("declined");
    expect(declineBody.post.seatsAvailable).toBe(1);
    expect(declineBody.post.status).toBe("open");

    const thirdAfter = await listFor(third.cookie);
    expect(thirdAfter.myRequests[0].status).toBe("declined");
    expect("exactPickup" in thirdAfter.myRequests[0]).toBe(false);
    expect("exactDropoff" in thirdAfter.myRequests[0]).toBe(false);
    expect(findPost(thirdAfter, post.id).viewerRequestStatus).toBe("declined");
    expect(findPost(thirdAfter, post.id).canRequest).toBe(false);
    expect("exactPickup" in findPost(thirdAfter, post.id)).toBe(false);
    const thirdJson = JSON.stringify(thirdAfter);
    expect(thirdJson).not.toContain(PICKUP_SECRET);
    expect(thirdJson).not.toContain(DROPOFF_SECRET);
    expect(thirdJson).not.toContain(author.user.email);
    expect(thirdJson).not.toContain(requester.user.email);
    expect(thirdJson).not.toContain("passwordHash");

    // Declined requesters cannot simply re-request.
    const retryAfterDecline = await sendRequest(third.cookie, post.id);
    expect(retryAfterDecline.status).toBe(409);
    expect((await errorBody(retryAfterDecline)).code).toBe("DUPLICATE_REQUEST");

    // Requester accepting a decline of someone else's request is forbidden; author can still decline/accept only pending ones.
    const acceptDeclined = await respond(author.cookie, post.id, { requestId: thirdRequest.id, action: "accept" });
    expect(acceptDeclined.status).toBe(409);
    expect((await errorBody(acceptDeclined)).code).toBe("REQUEST_NOT_PENDING");
  });

  it("marks a post full when the last seat is taken and blocks further requests", async () => {
    const author = await register("Rani Author", uniqueEmail("author"));
    const first = await register("Budi Pertama", uniqueEmail("first"));
    const second = await register("Sari Kedua", uniqueEmail("second"));
    const viewer = await register("Tono Penonton", uniqueEmail("viewer"));

    const post = await createPost(author.cookie, { seatsAvailable: 1 });
    const request = await sendRequestOk(first.cookie, post.id);

    // Second requester may queue while the seat is still open.
    const secondRequest = await sendRequestOk(second.cookie, post.id);

    const accept = await respond(author.cookie, post.id, { requestId: request.id, action: "accept" });
    expect(accept.status).toBe(200);
    const acceptedBody = (await accept.json()) as { request: CoRideIncomingRequest; post: CoRideOwnerPost };
    expect(acceptedBody.post.seatsAvailable).toBe(0);
    expect(acceptedBody.post.status).toBe("full");

    // Accepting the queued request now conflicts: no overbooking.
    const overbook = await respond(author.cookie, post.id, { requestId: secondRequest.id, action: "accept" });
    expect(overbook.status).toBe(409);
    expect((await errorBody(overbook)).code).toBe("POST_FULL");

    // Full posts disappear from browse, but stay visible to the author and as myRequests.
    const viewerList = await listFor(viewer.cookie);
    expect(viewerList.posts.some((candidate) => candidate.id === post.id)).toBe(false);
    const newRequest = await sendRequest(viewer.cookie, post.id);
    expect(newRequest.status).toBe(409);
    expect((await errorBody(newRequest)).code).toBe("POST_FULL");

    const authorList = await listFor(author.cookie);
    const own = authorList.myPosts.find((candidate) => candidate.id === post.id);
    expect(own?.status).toBe("full");
    expect(own?.seatsAvailable).toBe(0);
    expect(own?.requests.map((r) => r.status).sort()).toEqual(["accepted", "pending"]);

    const firstList = await listFor(first.cookie);
    expect(firstList.posts.some((candidate) => candidate.id === post.id)).toBe(false);
    expect(firstList.myRequests[0].status).toBe("accepted");
    expect(firstList.myRequests[0].exactPickup).toBe(PICKUP_SECRET);
    expect(firstList.myRequests[0].post.status).toBe("full");

    const secondList = await listFor(second.cookie);
    expect(secondList.myRequests[0].status).toBe("pending");
    expect("exactPickup" in secondList.myRequests[0]).toBe(false);
    expect(JSON.stringify(secondList)).not.toContain(PICKUP_SECRET);

    // The remaining pending request can still be declined after the post is full.
    const decline = await respond(author.cookie, post.id, { requestId: secondRequest.id, action: "decline" });
    expect(decline.status).toBe(200);
    const declinedBody = (await decline.json()) as { request: CoRideIncomingRequest; post: CoRideOwnerPost };
    expect(declinedBody.request.status).toBe("declined");
    expect(declinedBody.post.seatsAvailable).toBe(0);
    expect(declinedBody.post.status).toBe("full");

    const secondAfter = await listFor(second.cookie);
    expect(secondAfter.myRequests[0].status).toBe("declined");
    expect("exactPickup" in secondAfter.myRequests[0]).toBe(false);
    expect(JSON.stringify(secondAfter)).not.toContain(PICKUP_SECRET);
  });

  it("excludes expired posts from browse and myPosts and refuses new requests on them", async () => {
    const author = await register("Rani Author", uniqueEmail("author"));
    const viewer = await register("Tono Penonton", uniqueEmail("viewer"));

    const expired = await createPost(author.cookie, { notes: "Akan kedaluwarsa" });
    const active = await createPost(author.cookie, { notes: "Masih aktif" });

    // Simulate time passing by rewriting the stored departure time into the past.
    const store = await readRawStore();
    for (const stored of store.posts) {
      if (stored.id === expired.id) {
        stored.departureTime = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      }
    }
    await writeRawStore(store);

    const viewerList = await listFor(viewer.cookie);
    expect(viewerList.posts.some((candidate) => candidate.id === expired.id)).toBe(false);
    expect(viewerList.posts.some((candidate) => candidate.id === active.id)).toBe(true);

    const authorList = await listFor(author.cookie);
    expect(authorList.myPosts.some((candidate) => candidate.id === expired.id)).toBe(false);
    expect(authorList.myPosts.some((candidate) => candidate.id === active.id)).toBe(true);

    const expiredRequest = await sendRequest(viewer.cookie, expired.id);
    expect(expiredRequest.status).toBe(409);
    expect((await errorBody(expiredRequest)).code).toBe("POST_EXPIRED");

    const acceptExpired = await respond(author.cookie, expired.id, { requestId: "whatever", action: "accept" });
    expect(acceptExpired.status).toBe(404);
  });

  it("serialises concurrent requests and accepts without overbooking", async () => {
    const author = await register("Rani Author", uniqueEmail("author"));
    const members = await Promise.all(
      Array.from({ length: 5 }, (_, index) => register(`Anggota ${index + 1}`, uniqueEmail(`member${index + 1}`))),
    );

    // Concurrent duplicate requests from one user: exactly one wins.
    const dupPost = await createPost(author.cookie, { seatsAvailable: 2 });
    const dupAttempts = await Promise.all([
      sendRequest(members[0].cookie, dupPost.id),
      sendRequest(members[0].cookie, dupPost.id),
      sendRequest(members[0].cookie, dupPost.id),
    ]);
    expect(dupAttempts.map((response) => response.status).sort()).toEqual([201, 409, 409]);

    // Five different users request the same 2-seat post concurrently: all pending requests are accepted.
    const post = await createPost(author.cookie, { seatsAvailable: 2 });
    const requestResponses = await Promise.all(
      members.map((member) => sendRequest(member.cookie, post.id)),
    );
    expect(requestResponses.every((response) => response.status === 201)).toBe(true);
    const sentRequests = await Promise.all(
      requestResponses.map(async (response) => ((await response.json()) as { request: CoRideSentRequest }).request),
    );
    expect(new Set(sentRequests.map((request) => request.id)).size).toBe(5);

    // Three accepts race for two seats: exactly two succeed, the third is rejected as full.
    const acceptResponses = await Promise.all(
      sentRequests.slice(0, 3).map((request) =>
        respond(author.cookie, post.id, { requestId: request.id, action: "accept" }),
      ),
    );
    const statuses = acceptResponses.map((response) => response.status).sort();
    expect(statuses).toEqual([200, 200, 409]);
    const failure = acceptResponses.find((response) => response.status === 409);
    if (failure) expect((await errorBody(failure)).code).toBe("POST_FULL");

    const store = await readRawStore();
    const storedPost = store.posts.find((candidate) => candidate.id === post.id) as Record<string, unknown>;
    expect(storedPost.seatsAvailable).toBe(0);
    expect(storedPost.status).toBe("full");
    const acceptedForPost = store.requests.filter(
      (request) => request.postId === post.id && request.status === "accepted",
    );
    expect(acceptedForPost).toHaveLength(2);
    const pendingForPost = store.requests.filter(
      (request) => request.postId === post.id && request.status === "pending",
    );
    expect(pendingForPost).toHaveLength(3);

    // Only the two accepted users can see exact details; the other three cannot.
    const lists = await Promise.all(members.map((member) => listFor(member.cookie)));
    let revealed = 0;
    for (const list of lists) {
      const mine = list.myRequests.find((request) => request.postId === post.id);
      expect(mine).toBeTruthy();
      if (mine?.status === "accepted") {
        revealed += 1;
        expect(mine.exactPickup).toBe(PICKUP_SECRET);
        expect(mine.exactDropoff).toBe(DROPOFF_SECRET);
      } else {
        expect("exactPickup" in (mine as CoRideMyRequest)).toBe(false);
        expect(JSON.stringify(list)).not.toContain(PICKUP_SECRET);
      }
    }
    expect(revealed).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Store safety
// ---------------------------------------------------------------------------

describe("file-backed store safety", () => {
  it("creates nested data directories lazily and never writes at import time", async () => {
    await expect(readFile(dataFile, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    const nested = path.join(workDir, "nested", "deeper", "store.json");
    process.env.RUTEKITA_DATA_FILE = nested;

    const session = await register("Rani Pratama", uniqueEmail("author"));
    const store = JSON.parse(await readFile(nested, "utf8")) as { users: unknown[] };
    expect(store.users).toHaveLength(1);
    const live = await listFor(session.cookie);
    expect(live.posts).toEqual([]);
    expect(live.myPosts).toEqual([]);
    expect(live.myRequests).toEqual([]);
  });

  it("surfaces a corrupt store as a 500 without overwriting the file", async () => {
    const author = await register("Rani Pratama", uniqueEmail("author"));
    const corruptContent = "{ this is not valid json";
    await writeFile(dataFile, corruptContent, "utf8");

    const list = await corideGET(makeRequest("/api/coride", { cookie: author.cookie }));
    expect(list.status).toBe(500);
    expect((await errorBody(list)).code).toBe("STORE_UNAVAILABLE");

    const create = await createPostResponse(author.cookie);
    expect(create.status).toBe(500);
    expect((await errorBody(create)).code).toBe("STORE_UNAVAILABLE");

    const signup = await signupPOST(
      postJson("/api/auth/signup", { name: "Orang Baru", email: "baru@example.com", password: "rahasia123", homeArea: "Depok" }),
    );
    expect(signup.status).toBe(500);
    expect((await errorBody(signup)).code).toBe("STORE_UNAVAILABLE");

    // The corrupt file is preserved byte-for-byte for manual recovery.
    expect(await readFile(dataFile, "utf8")).toBe(corruptContent);

    // Structurally wrong JSON is also treated as corrupt instead of silently reset.
    const wrongShape = JSON.stringify({ users: [], posts: "nope", requests: [] });
    await writeFile(dataFile, wrongShape, "utf8");
    const wrongShapeList = await corideGET(makeRequest("/api/coride", { cookie: author.cookie }));
    expect(wrongShapeList.status).toBe(500);
    expect(await readFile(dataFile, "utf8")).toBe(wrongShape);

    // Restoring valid content brings the API back with the original user intact.
    await writeFile(dataFile, JSON.stringify({ users: [], posts: [], requests: [] }), "utf8");
    const recovered = await signupPOST(
      postJson("/api/auth/signup", { name: "Orang Baru", email: "baru@example.com", password: "rahasia123", homeArea: "Depok" }),
    );
    expect(recovered.status).toBe(201);
  });

  it("keeps session cookies valid across store reloads while the same secret is used", async () => {
    const author = await register("Rani Pratama", uniqueEmail("author"));
    const post = await createPost(author.cookie, { departureTime: "2031-05-20T08:15" });

    vi.resetModules();
    const freshCoride = await import("@/app/api/coride/route");
    const response = await freshCoride.GET(makeRequest("/api/coride", { cookie: author.cookie }));
    expect(response.status).toBe(200);
    const body = (await response.json()) as CoRideListResponse;
    expect(body.myPosts[0].id).toBe(post.id);
    expect(body.myPosts[0].departureTime).toBe("2031-05-20T01:15:00.000Z");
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
    expect(toFallbackPublicUser(payload!)).toEqual({
      id: "user-123",
      name: "Rani Pratama",
      email: "",
      homeArea: "Bekasi Barat",
      createdAt: "",
    });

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
