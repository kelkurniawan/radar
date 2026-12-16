import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { POST as signupPOST } from "@/app/api/auth/signup/route";
import { GET as monitorGET } from "@/app/api/monitor/route";
import { POST as reportPOST } from "@/app/api/monitor/reports/route";
import { PATCH as reportPATCH } from "@/app/api/monitor/reports/[id]/route";
import {
  REPORT_TTL_MS,
  createMonitorReport,
  getMonitorSnapshot,
  getWazeFeed,
  parseWazeFeed,
  resetMonitorWazeCacheForTests,
} from "@/lib/server/monitor";
import { resetNewsFeedCacheForTests } from "@/lib/server/newsFeeds";
import { resetPetabencanaCacheForTests } from "@/lib/server/petabencana";
import type { PublicUser } from "@/types/auth";
import type { MonitorAutoAlert, MonitorReport, MonitorSnapshot } from "@/types/monitor";

const TEST_SECRET = "pass4-unit-test-secret-0123456789abcdef";

let workDir: string;
let dataFile: string;

beforeEach(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), "rutekita-pass4-"));
  dataFile = path.join(workDir, "store.json");
  process.env.RUTEKITA_DATA_FILE = dataFile;
  process.env.AUTH_SECRET = TEST_SECRET;
  delete process.env.WAZE_FEED_URL;
  delete process.env.WAZE_FEED_TOKEN;
  delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  resetMonitorWazeCacheForTests();
  resetPetabencanaCacheForTests();
  resetNewsFeedCacheForTests();
  // External feeds must never be reached from unit tests; individual tests stub
  // fetch explicitly when they exercise a feed.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new Error("Unexpected network call in unit test");
    }),
  );
});

afterEach(async () => {
  vi.unstubAllGlobals();
  delete process.env.RUTEKITA_DATA_FILE;
  delete process.env.AUTH_SECRET;
  delete process.env.WAZE_FEED_URL;
  delete process.env.WAZE_FEED_TOKEN;
  delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  resetMonitorWazeCacheForTests();
  resetPetabencanaCacheForTests();
  resetNewsFeedCacheForTests();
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

async function register(name: string): Promise<Session> {
  const response = await signupPOST(
    postJson("/api/auth/signup", {
      name,
      email: uniqueEmail("pass4"),
      password: "rahasia123",
      homeArea: "Bekasi Barat",
    }),
  );
  expect(response.status).toBe(201);
  const body = (await response.json()) as { user: PublicUser };
  return { cookie: cookiePair(response), user: body.user };
}

async function errorBody(response: Response): Promise<{ code?: string; field?: string; message?: string }> {
  const body = (await response.json()) as {
    error?: { code?: string; field?: string; message?: string };
  };
  return body.error ?? {};
}

function validReport(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "macet",
    severity: "high",
    locationId: "sudirman",
    landmark: "Dekat flyover",
    description: "Antrean kendaraan mengular sekitar 500 meter.",
    ...overrides,
  };
}

async function createReportResponse(cookie: string | undefined, body: unknown): Promise<Response> {
  return reportPOST(postJson("/api/monitor/reports", body, cookie));
}

async function createReportOk(cookie: string, body: unknown = validReport()): Promise<MonitorReport> {
  const response = await createReportResponse(cookie, body);
  if (response.status !== 201) {
    throw new Error(`Expected 201 creating report, got ${response.status}: ${await response.text()}`);
  }
  const payload = (await response.json()) as { report: MonitorReport };
  return payload.report;
}

async function resolveReport(
  cookie: string,
  id: string,
  body: Record<string, unknown> = { action: "resolve" },
): Promise<Response> {
  return reportPATCH(
    patchJson(`/api/monitor/reports/${id}`, body, cookie),
    routeContext(id),
  );
}

async function getSnapshot(cookie?: string): Promise<MonitorSnapshot> {
  const response = await monitorGET(makeRequest("/api/monitor", { cookie }));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const body = (await response.json()) as { snapshot: MonitorSnapshot };
  return body.snapshot;
}

async function readRawStore(): Promise<string> {
  return readFile(dataFile, "utf8");
}

// ---------------------------------------------------------------------------
// Public snapshot & source configuration
// ---------------------------------------------------------------------------

describe("monitor snapshot", () => {
  it("serves a public snapshot with honest unconfigured source states", async () => {
    const snapshot = await getSnapshot();
    expect(snapshot.reports).toEqual([]);
    expect(snapshot.autoAlerts).toEqual([]);
    expect(snapshot.sources.wazeEmbed).toBe(true);
    expect(snapshot.sources.googleTrafficLayer).toBe(false);
    expect(snapshot.sources.wazeFeed).toMatchObject({
      status: "not-configured",
      configured: false,
      lastFetchedAt: null,
      count: 0,
    });
    expect(snapshot.sources.petabencana).toMatchObject({
      status: "error",
      configured: true,
      lastFetchedAt: null,
      count: 0,
    });
    expect(snapshot.sources.news).toMatchObject({
      status: "error",
      configured: true,
      lastFetchedAt: null,
      count: 0,
    });
    expect(snapshot.refreshAfterSeconds).toBeGreaterThanOrEqual(10);
    expect(snapshot.disclaimer.length).toBeGreaterThan(20);
    expect(Number.isFinite(Date.parse(snapshot.generatedAt))).toBe(true);
  });

  it("reports Google live traffic only when a Maps API key is configured", async () => {
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = "demo-key";
    const snapshot = await getSnapshot();
    expect(snapshot.sources.googleTrafficLayer).toBe(true);
  });

  it("migrates stores written before monitorReports existed", async () => {
    await writeFile(
      dataFile,
      JSON.stringify({ users: [], posts: [], requests: [] }),
      "utf8",
    );
    const snapshot = await getSnapshot();
    expect(snapshot.reports).toEqual([]);
    const session = await register("Rani");
    const created = await createReportOk(session.cookie);
    expect(created.id).toBeTruthy();
    const stored = JSON.parse(await readRawStore()) as { monitorReports: unknown[] };
    expect(stored.monitorReports).toHaveLength(1);
  });

  it("surfaces corrupt report storage without overwriting the file", async () => {
    const corrupt = JSON.stringify({
      users: [],
      posts: [],
      requests: [],
      monitorReports: [{ id: "x" }],
    });
    await writeFile(dataFile, corrupt, "utf8");
    const response = await monitorGET(makeRequest("/api/monitor"));
    expect(response.status).toBe(500);
    expect((await errorBody(response)).code).toBe("STORE_UNAVAILABLE");
    expect(await readRawStore()).toBe(corrupt);

    const notArray = JSON.stringify({ users: [], posts: [], requests: [], monitorReports: {} });
    await writeFile(dataFile, notArray, "utf8");
    const second = await monitorGET(makeRequest("/api/monitor"));
    expect(second.status).toBe(500);
    expect((await errorBody(second)).code).toBe("STORE_UNAVAILABLE");
    expect(await readRawStore()).toBe(notArray);
  });
});

// ---------------------------------------------------------------------------
// Manual reports: auth, validation, duplicate/limit
// ---------------------------------------------------------------------------

describe("monitor reports API", () => {
  it("requires authentication to create a report", async () => {
    const response = await createReportResponse(undefined, validReport());
    expect(response.status).toBe(401);
    expect((await errorBody(response)).code).toBe("UNAUTHENTICATED");
  });

  it("validates report fields with field-specific errors", async () => {
    const session = await register("Bima");
    const cases: Array<[Record<string, unknown>, string, string]> = [
      [{ type: "tsunami" }, "INVALID_TYPE", "type"],
      [{ severity: "extreme" }, "INVALID_SEVERITY", "severity"],
      [{ locationId: "atlantis" }, "INVALID_LOCATION", "locationId"],
      [{ landmark: "x".repeat(121) }, "INVALID_LANDMARK", "landmark"],
      [{ description: "abc" }, "INVALID_DESCRIPTION", "description"],
      [{ description: "x".repeat(301) }, "INVALID_DESCRIPTION", "description"],
    ];
    for (const [override, code, field] of cases) {
      const response = await createReportResponse(session.cookie, validReport(override));
      expect(response.status).toBe(400);
      const error = await errorBody(response);
      expect(error.code).toBe(code);
      expect(error.field).toBe(field);
    }
  });

  it("creates a report, persists it, and exposes reporter name without private fields", async () => {
    const owner = await register("Sari");
    const other = await register("Dimas");
    const created = await createReportOk(owner.cookie);
    expect(created).toMatchObject({
      type: "macet",
      severity: "high",
      locationId: "sudirman",
      landmark: "Dekat flyover",
      description: "Antrean kendaraan mengular sekitar 500 meter.",
      status: "active",
      resolvedAt: null,
      reporterName: "Sari",
      isOwner: true,
    });
    expect(Number.isFinite(created.lat) && Number.isFinite(created.lng)).toBe(true);
    expect(Date.parse(created.expiresAt) - Date.parse(created.createdAt)).toBe(REPORT_TTL_MS);
    expect(JSON.stringify(created)).not.toContain(owner.user.email);
    expect(JSON.stringify(created)).not.toContain(owner.user.id);

    const ownerSnapshot = await getSnapshot(owner.cookie);
    expect(ownerSnapshot.reports).toHaveLength(1);
    expect(ownerSnapshot.reports[0].isOwner).toBe(true);

    const publicSnapshot = await getSnapshot();
    expect(publicSnapshot.reports).toHaveLength(1);
    expect(publicSnapshot.reports[0].isOwner).toBe(false);
    expect(publicSnapshot.reports[0].reporterName).toBe("Sari");
    expect(JSON.stringify(publicSnapshot)).not.toContain(owner.user.email);

    const otherSnapshot = await getSnapshot(other.cookie);
    expect(otherSnapshot.reports[0].isOwner).toBe(false);
  });

  it("rejects duplicate active reports for the same reporter, type, and location", async () => {
    const session = await register("Tono");
    await createReportOk(session.cookie);
    const duplicate = await createReportResponse(session.cookie, validReport());
    expect(duplicate.status).toBe(409);
    expect((await errorBody(duplicate)).code).toBe("DUPLICATE_REPORT");

    const otherType = await createReportResponse(
      session.cookie,
      validReport({ type: "banjir" }),
    );
    expect(otherType.status).toBe(201);

    const otherLocation = await createReportResponse(
      session.cookie,
      validReport({ locationId: "kota-tua" }),
    );
    expect(otherLocation.status).toBe(201);
  });

  it("caps reporters at five active reports", async () => {
    const session = await register("Yuni");
    const locations = ["sudirman", "kota-tua", "kemang", "bekasi-barat", "depok-baru"];
    for (const locationId of locations) {
      await createReportOk(session.cookie, validReport({ locationId }));
    }
    const sixth = await createReportResponse(
      session.cookie,
      validReport({ locationId: "bogor-station" }),
    );
    expect(sixth.status).toBe(409);
    expect((await errorBody(sixth)).code).toBe("TOO_MANY_REPORTS");
  });
});

// ---------------------------------------------------------------------------
// Resolve + expiry
// ---------------------------------------------------------------------------

describe("monitor report resolution and expiry", () => {
  it("lets only the owner resolve a report and removes it from the active snapshot", async () => {
    const owner = await register("Lina");
    const other = await register("Bayu");
    const report = await createReportOk(owner.cookie);

    const forbidden = await resolveReport(other.cookie, report.id);
    expect(forbidden.status).toBe(403);
    expect((await errorBody(forbidden)).code).toBe("FORBIDDEN");

    const invalidAction = await resolveReport(owner.cookie, report.id, { action: "delete" });
    expect(invalidAction.status).toBe(400);
    expect((await errorBody(invalidAction)).code).toBe("INVALID_ACTION");

    const missing = await resolveReport(owner.cookie, "missing-id");
    expect(missing.status).toBe(404);
    expect((await errorBody(missing)).code).toBe("REPORT_NOT_FOUND");

    const resolved = await resolveReport(owner.cookie, report.id);
    expect(resolved.status).toBe(200);
    const body = (await resolved.json()) as { report: MonitorReport };
    expect(body.report.status).toBe("resolved");
    expect(body.report.resolvedAt).toBeTruthy();
    expect(body.report.isOwner).toBe(true);

    const again = await resolveReport(owner.cookie, report.id);
    expect(again.status).toBe(409);
    expect((await errorBody(again)).code).toBe("REPORT_ALREADY_RESOLVED");

    expect((await getSnapshot(owner.cookie)).reports).toEqual([]);
  });

  it("requires authentication to resolve", async () => {
    const owner = await register("Maya");
    const report = await createReportOk(owner.cookie);
    const response = await reportPATCH(
      patchJson(`/api/monitor/reports/${report.id}`, { action: "resolve" }),
      routeContext(report.id),
    );
    expect(response.status).toBe(401);
    expect((await errorBody(response)).code).toBe("UNAUTHENTICATED");
  });

  it("hides expired reports from the active snapshot and allows new reports again", async () => {
    const session = await register("Fajar");
    const start = new Date("2026-12-16T08:00:00.000Z");
    const created = await createMonitorReport(session.user.id, validReport(), start);
    expect(created.status).toBe("active");

    const beforeExpiry = await getMonitorSnapshot(session.user.id, new Date(start.getTime() + REPORT_TTL_MS - 1000));
    expect(beforeExpiry.reports.map((report) => report.id)).toEqual([created.id]);

    const afterExpiry = await getMonitorSnapshot(session.user.id, new Date(start.getTime() + REPORT_TTL_MS + 1000));
    expect(afterExpiry.reports).toEqual([]);

    const replacement = await createMonitorReport(
      session.user.id,
      validReport(),
      new Date(start.getTime() + REPORT_TTL_MS + 2000),
    );
    expect(replacement.id).not.toBe(created.id);
    const snapshot = await getMonitorSnapshot(
      session.user.id,
      new Date(start.getTime() + REPORT_TTL_MS + 3000),
    );
    expect(snapshot.reports.map((report) => report.id)).toEqual([replacement.id]);
  });

  it("prunes reports older than seven days during the next mutation", async () => {
    const session = await register("Nadia");
    const ancient = new Date("2026-12-01T08:00:00.000Z");
    await createMonitorReport(session.user.id, validReport(), ancient);
    const later = new Date("2026-12-16T08:00:00.000Z");
    await createMonitorReport(session.user.id, validReport({ locationId: "kemang" }), later);
    const stored = JSON.parse(await readRawStore()) as { monitorReports: Array<{ locationId: string }> };
    expect(stored.monitorReports).toHaveLength(1);
    expect(stored.monitorReports[0].locationId).toBe("kemang");
  });
});

// ---------------------------------------------------------------------------
// Waze feed adapter
// ---------------------------------------------------------------------------

function sampleWazePayload() {
  const pubMillis = Date.parse("2026-12-16T07:30:00.000Z");
  return {
    alerts: {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [106.8229, -6.2088] },
          properties: {
            uuid: "alert-accident",
            type: "ACCIDENT",
            subtype: "ACCIDENT_MAJOR",
            reliability: 9,
            street: "Jl. MH Thamrin",
            city: "Jakarta Pusat",
            pubMillis,
          },
        },
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [106.75, -6.3] },
          properties: {
            uuid: "alert-flood",
            type: "HAZARD",
            subtype: "HAZARD_FLOOD",
            street: "Jl. Fatmawati",
            city: "Jakarta Selatan",
            pubMillis,
          },
        },
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [106.9, -6.25] },
          properties: {
            uuid: "alert-closed",
            type: "ROAD_CLOSED",
            subtype: "ROAD_CLOSED_EVENT",
            street: "Jl. Casablanca",
            city: "Jakarta Timur",
            pubMillis,
          },
        },
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [110.4, -7.0] },
          properties: {
            uuid: "alert-outside",
            type: "ACCIDENT",
            street: "Jl. Jauh",
            city: "Semarang",
            pubMillis,
          },
        },
      ],
    },
    jams: {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates: [
              [106.8, -6.22],
              [106.81, -6.23],
              [106.82, -6.24],
            ],
          },
          properties: {
            uuid: "jam-1",
            street: "Jl. Sudirman",
            city: "Jakarta Pusat",
            level: 5,
            pubMillis,
          },
        },
      ],
    },
  };
}

const NOW = new Date("2026-12-16T08:00:00.000Z");

describe("Waze feed parsing", () => {
  it("maps alerts and jams into monitor alerts inside the Jabodetabek box", () => {
    const alerts = parseWazeFeed(sampleWazePayload(), NOW);
    expect(alerts).toHaveLength(4);

    const accident = alerts.find((alert) => alert.id === "waze-alert-alert-accident");
    expect(accident).toMatchObject({
      source: "waze-feed",
      type: "kecelakaan",
      severity: "high",
      lat: -6.2088,
      lng: 106.8229,
      city: "Jakarta Pusat",
      street: "Jl. MH Thamrin",
      sourceLabel: "Waze",
      occurredAt: "2026-12-16T07:30:00.000Z",
    });
    expect(accident?.description).toContain("kecelakaan");
    expect(accident?.description).toContain("Jl. MH Thamrin");

    const flood = alerts.find((alert) => alert.id === "waze-alert-alert-flood");
    expect(flood?.type).toBe("banjir");
    expect(flood?.severity).toBe("medium");

    const closed = alerts.find((alert) => alert.id === "waze-alert-alert-closed");
    expect(closed?.type).toBe("penutupan");
    expect(closed?.severity).toBe("high");

    const jam = alerts.find((alert) => alert.id === "waze-jam-jam-1");
    expect(jam).toMatchObject({
      type: "macet",
      severity: "high",
      lat: -6.23,
      lng: 106.81,
      street: "Jl. Sudirman",
    });

    expect(alerts.some((alert) => alert.id.includes("outside"))).toBe(false);
    for (const alert of alerts) {
      expect(alert.lat).toBeGreaterThanOrEqual(-7.0);
      expect(alert.lat).toBeLessThanOrEqual(-5.9);
      expect(alert.lng).toBeGreaterThanOrEqual(106.25);
      expect(alert.lng).toBeLessThanOrEqual(107.55);
    }
  });

  it("rejects payloads that are not Waze feeds", () => {
    expect(() => parseWazeFeed(null, NOW)).toThrow();
    expect(() => parseWazeFeed({}, NOW)).toThrow();
    expect(() => parseWazeFeed({ alerts: { type: "FeatureCollection", features: "no" } }, NOW)).toThrow();
    expect(() => parseWazeFeed({ alerts: [] }, NOW)).toThrow();
  });
});

describe("Waze feed fetching and caching", () => {
  function mockFetch(handler: (url: string, init?: RequestInit) => Promise<Response> | Response) {
    const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      return handler(url, init);
    });
    vi.stubGlobal("fetch", fn);
    return fn;
  }

  it("stays idle and makes no requests when WAZE_FEED_URL is unset", async () => {
    const fetchMock = mockFetch(() => new Response("{}"));
    const result = await getWazeFeed(NOW);
    expect(result.status).toMatchObject({ status: "not-configured", configured: false, count: 0 });
    expect(result.alerts).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches with bearer auth, caches successes, and expires after the TTL", async () => {
    process.env.WAZE_FEED_URL = "https://example.test/waze/feed.json";
    process.env.WAZE_FEED_TOKEN = "token-abc";
    const fetchMock = mockFetch((_url, init) => {
      expect(init?.headers).toMatchObject({ Authorization: "Bearer token-abc" });
      return new Response(JSON.stringify(sampleWazePayload()), { status: 200 });
    });

    const first = await getWazeFeed(NOW);
    expect(first.status).toMatchObject({ status: "active", configured: true, count: 4 });
    expect(first.status.lastFetchedAt).toBe(NOW.toISOString());
    expect(first.alerts).toHaveLength(4);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const cached = await getWazeFeed(new Date(NOW.getTime() + 60_000));
    expect(cached.status.status).toBe("active");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const refreshed = await getWazeFeed(new Date(NOW.getTime() + 130_000));
    expect(refreshed.status.status).toBe("active");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps stale alerts when a refresh fails and retries sooner after errors", async () => {
    process.env.WAZE_FEED_URL = "https://example.test/waze/stale.json";
    let mode: "ok" | "fail" = "ok";
    const fetchMock = mockFetch(() =>
      mode === "ok"
        ? new Response(JSON.stringify(sampleWazePayload()), { status: 200 })
        : new Response("upstream down", { status: 503 }),
    );

    const first = await getWazeFeed(NOW);
    expect(first.alerts).toHaveLength(4);

    mode = "fail";
    const failed = await getWazeFeed(new Date(NOW.getTime() + 130_000));
    expect(failed.status).toMatchObject({
      status: "error",
      configured: true,
      count: 4,
      lastFetchedAt: NOW.toISOString(),
    });
    expect(failed.alerts).toHaveLength(4);
    expect(failed.status.message).toContain("data terakhir");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Error entry is cached briefly: no extra request inside the 30s error window.
    const stillCached = await getWazeFeed(new Date(NOW.getTime() + 145_000));
    expect(stillCached.status.status).toBe("error");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const retried = await getWazeFeed(new Date(NOW.getTime() + 165_000));
    expect(retried.status.status).toBe("error");
    expect(retried.alerts).toHaveLength(4);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    mode = "ok";
    const recovered = await getWazeFeed(new Date(NOW.getTime() + 200_000));
    expect(recovered.status.status).toBe("active");
    expect(recovered.status.lastFetchedAt).toBe(new Date(NOW.getTime() + 200_000).toISOString());
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("reports an error without stale data when the first fetch fails or returns bad JSON", async () => {
    process.env.WAZE_FEED_URL = "https://example.test/waze/broken.json";
    mockFetch(() => new Response("not-json", { status: 200 }));
    const result = await getWazeFeed(NOW);
    expect(result.status).toMatchObject({
      status: "error",
      configured: true,
      count: 0,
      lastFetchedAt: null,
    });
    expect(result.alerts).toEqual([]);
    expect(result.status.message).toContain("gagal dimuat");
  });

  it("includes feed alerts and status in the monitor snapshot", async () => {
    process.env.WAZE_FEED_URL = "https://example.test/waze/snapshot.json";
    mockFetch(() => new Response(JSON.stringify(sampleWazePayload()), { status: 200 }));
    const snapshot = await getSnapshot();
    expect(snapshot.autoAlerts).toHaveLength(4);
    expect(snapshot.sources.wazeFeed).toMatchObject({ status: "active", count: 4 });

    const alerts: MonitorAutoAlert[] = snapshot.autoAlerts;
    expect(alerts.map((alert) => alert.id).sort()).toEqual(
      [
        "waze-alert-alert-accident",
        "waze-alert-alert-closed",
        "waze-alert-alert-flood",
        "waze-jam-jam-1",
      ].sort(),
    );
  });
});
