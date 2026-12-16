import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { POST as signupPOST } from "@/app/api/auth/signup/route";
import { GET as scheduledGET, POST as scheduledPOST } from "@/app/api/scheduled/route";
import {
  DELETE as scheduledDELETE,
  PATCH as scheduledPATCH,
} from "@/app/api/scheduled/[id]/route";
import {
  REMINDER_GRACE_MS,
  dueReminders,
  formatDepartureWib,
  formatReminderLead,
  nextHalfHourSlotWib,
  nextReminderAt,
  parseInstant,
  parseScheduledTrip,
  wibInputToIso,
} from "@/lib/scheduled/reminders";
import { StoreCorruptError, readStoreData } from "@/lib/server/store";
import type { PublicUser } from "@/types/auth";
import type { ScheduledTrip } from "@/types/scheduled";

const TEST_SECRET = "scheduled-unit-test-secret-0123456789abcdef";
const MINUTE_MS = 60 * 1000;

let workDir: string;
let dataFile: string;

beforeEach(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), "rutekita-scheduled-"));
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
}

function makeRequest(pathname: string, options: RequestOptions = {}): Request {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.cookie) headers.cookie = options.cookie;
  return new Request(`http://localhost${pathname}`, {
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

function deleteRequest(pathname: string, cookie?: string): Request {
  return makeRequest(pathname, { method: "DELETE", cookie });
}

function routeContext(id: string): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id }) };
}

function cookiePair(response: Response): string {
  return (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

interface Session {
  cookie: string;
  user: PublicUser;
}

let emailCounter = 0;

async function register(name: string): Promise<Session> {
  emailCounter += 1;
  const response = await signupPOST(
    postJson("/api/auth/signup", {
      name,
      email: `scheduled-${emailCounter}@example.com`,
      password: "rahasia123",
      homeArea: "Bekasi Barat",
    }),
  );
  expect(response.status).toBe(201);
  const body = (await response.json()) as { user: PublicUser };
  return { cookie: cookiePair(response), user: body.user };
}

function validTrip(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    originId: "bekasi-barat",
    originName: "Bekasi Barat",
    destinationId: "sudirman",
    destinationName: "Sudirman",
    routeId: "route-krl",
    routeTitle: "KRL Commuter Line",
    departureAt: new Date(Date.now() + 3 * 60 * MINUTE_MS).toISOString(),
    reminderLeadMin: 30,
    note: "Berangkat tepat waktu",
    ...overrides,
  };
}

async function createTrip(cookie: string, overrides: Record<string, unknown> = {}): Promise<ScheduledTrip> {
  const response = await scheduledPOST(postJson("/api/scheduled", validTrip(overrides), cookie));
  if (response.status !== 201) {
    throw new Error(`Expected 201, got ${response.status}: ${await response.text()}`);
  }
  const body = (await response.json()) as { trip: ScheduledTrip };
  return body.trip;
}

async function listTrips(cookie: string): Promise<ScheduledTrip[]> {
  const response = await scheduledGET(makeRequest("/api/scheduled", { cookie }));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const body = (await response.json()) as { trips: ScheduledTrip[] };
  return body.trips;
}

async function errorBody(response: Response): Promise<{ code: string; message: string; field?: string }> {
  const payload = (await response.json()) as { error: { code: string; message: string; field?: string } };
  expect(response.headers.get("cache-control")).toBe("no-store");
  return payload.error;
}

async function readRawStore(): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(dataFile, "utf8")) as Record<string, unknown>;
}

const BASE_TRIP: ScheduledTrip = {
  id: "trip-1",
  userId: "user-1",
  originId: "bekasi-barat",
  originName: "Bekasi Barat",
  destinationId: "sudirman",
  destinationName: "Sudirman",
  routeId: "route-krl",
  routeTitle: "KRL Commuter Line",
  departureAt: "2031-05-20T01:15:00.000Z",
  reminderLeadMin: 30,
  note: "",
  status: "upcoming",
  createdAt: "2031-05-01T00:00:00.000Z",
  notifiedAt: null,
};

function trip(overrides: Partial<ScheduledTrip> = {}): ScheduledTrip {
  return { ...BASE_TRIP, ...overrides };
}

const BASE_DEPARTURE_MS = Date.parse(BASE_TRIP.departureAt);
const BASE_REMIND_AT = BASE_DEPARTURE_MS - 30 * MINUTE_MS;

// ---------------------------------------------------------------------------
// Pure reminder helpers
// ---------------------------------------------------------------------------

describe("scheduled trip parsing", () => {
  it("normalises a complete record and keeps optional fields", () => {
    const parsed = parseScheduledTrip({
      ...BASE_TRIP,
      originId: "  bekasi-barat  ",
      note: "  bawa payung  ",
      notifiedAt: "2031-05-20T00:45:00.000Z",
    });
    expect(parsed).toEqual({
      ...BASE_TRIP,
      originId: "bekasi-barat",
      note: "bawa payung",
      notifiedAt: "2031-05-20T00:45:00.000Z",
    });
  });

  it("defaults optional fields and accepts a naive WIB departure", () => {
    const parsed = parseScheduledTrip({
      id: "trip-2",
      originName: "Bekasi Barat",
      destinationName: "Sudirman",
      routeId: "route-krl",
      routeTitle: "KRL",
      departureAt: "2031-05-20T08:15",
      reminderLeadMin: 15,
      status: "upcoming",
      createdAt: "2031-05-01T00:00:00.000Z",
    });
    expect(parsed?.departureAt).toBe("2031-05-20T01:15:00.000Z");
    expect(parsed?.originId).toBeNull();
    expect(parsed?.destinationId).toBeNull();
    expect(parsed?.notifiedAt).toBeNull();
    expect(parsed?.note).toBe("");
    expect(parsed?.userId).toBe("");
  });

  it("rejects malformed records instead of throwing", () => {
    const cases: Array<Record<string, unknown>> = [
      { ...BASE_TRIP, id: "" },
      { ...BASE_TRIP, originName: "   " },
      { ...BASE_TRIP, destinationName: undefined },
      { ...BASE_TRIP, routeId: 42 },
      { ...BASE_TRIP, routeTitle: "x".repeat(161) },
      { ...BASE_TRIP, departureAt: "besok pagi" },
      { ...BASE_TRIP, departureAt: "2031-02-31T08:15" },
      { ...BASE_TRIP, departureAt: "2031-05-20T25:00" },
      { ...BASE_TRIP, createdAt: "nope" },
      { ...BASE_TRIP, reminderLeadMin: 4 },
      { ...BASE_TRIP, reminderLeadMin: 1441 },
      { ...BASE_TRIP, reminderLeadMin: 30.5 },
      { ...BASE_TRIP, reminderLeadMin: "30" },
      { ...BASE_TRIP, status: "maybe" },
      { ...BASE_TRIP, originId: 12 },
      { ...BASE_TRIP, notifiedAt: "kemarin" },
    ];
    for (const raw of cases) {
      expect(parseScheduledTrip(raw), JSON.stringify(raw).slice(0, 90)).toBeNull();
    }
    expect(parseScheduledTrip(null)).toBeNull();
    expect(parseScheduledTrip("trip")).toBeNull();
    expect(parseScheduledTrip([])).toBeNull();
  });
});

describe("reminder timing", () => {
  it("computes the reminder moment only for upcoming trips", () => {
    expect(nextReminderAt(trip())).toBe(BASE_REMIND_AT);
    expect(nextReminderAt(trip({ reminderLeadMin: 60 }))).toBe(BASE_DEPARTURE_MS - 60 * MINUTE_MS);
    expect(nextReminderAt(trip({ status: "done" }))).toBeNull();
    expect(nextReminderAt(trip({ status: "cancelled" }))).toBeNull();
    expect(nextReminderAt(trip({ departureAt: "bukan waktu" }))).toBeNull();
  });

  it("fires inside the reminder window and inside the grace period only", () => {
    const none = new Set<string>();
    expect(dueReminders([trip()], BASE_REMIND_AT - 1, none)).toEqual([]);
    expect(dueReminders([trip()], BASE_REMIND_AT, none)).toHaveLength(1);
    expect(dueReminders([trip()], BASE_DEPARTURE_MS, none)).toHaveLength(1);
    expect(dueReminders([trip()], BASE_DEPARTURE_MS + REMINDER_GRACE_MS, none)).toHaveLength(1);
    expect(dueReminders([trip()], BASE_DEPARTURE_MS + REMINDER_GRACE_MS + 1, none)).toEqual([]);
  });

  it("never repeats a reminder and ignores closed trips", () => {
    const none = new Set<string>();
    expect(dueReminders([trip()], BASE_DEPARTURE_MS, new Set(["trip-1"]))).toEqual([]);
    expect(dueReminders([trip({ notifiedAt: "2031-05-20T00:45:00.000Z" })], BASE_DEPARTURE_MS, none)).toEqual([]);
    expect(dueReminders([trip({ status: "done" })], BASE_DEPARTURE_MS, none)).toEqual([]);
    expect(dueReminders([trip({ status: "cancelled" })], BASE_DEPARTURE_MS, none)).toEqual([]);
  });

  it("returns due trips ordered by departure", () => {
    const later = trip({ id: "trip-2", departureAt: "2031-05-20T01:30:00.000Z" });
    const earlier = trip({ id: "trip-0", departureAt: "2031-05-20T01:00:00.000Z" });
    const due = dueReminders([later, earlier], BASE_DEPARTURE_MS, new Set());
    expect(due.map((item) => item.id)).toEqual(["trip-0", "trip-2"]);
  });
});

describe("WIB formatting and input conversion", () => {
  it("formats explicit instants in Asia/Jakarta regardless of the host timezone", () => {
    expect(formatDepartureWib("2031-05-20T01:15:00.000Z")).toBe("Sel, 20 Mei 2031 · 08:15 WIB");
    // 00:30 WIB is still the previous day in UTC.
    expect(formatDepartureWib("2031-05-19T17:30:00.000Z")).toBe("Sel, 20 Mei 2031 · 00:30 WIB");
    expect(formatDepartureWib("2031-01-01T00:00:00.000Z")).toBe("Rab, 1 Jan 2031 · 07:00 WIB");
    expect(formatDepartureWib("bukan waktu")).toBe("Waktu tidak valid");
  });

  it("reads datetime-local values as WIB wall time", () => {
    expect(wibInputToIso("2031-05-20T08:15")).toBe("2031-05-20T01:15:00.000Z");
    expect(wibInputToIso("2031-05-20T08:15:30")).toBe("2031-05-20T01:15:30.000Z");
    expect(wibInputToIso("2031-05-20T08:15:00+07:00")).toBe("2031-05-20T01:15:00.000Z");
    expect(wibInputToIso("2031-02-31T08:15")).toBeNull();
    expect(wibInputToIso("")).toBeNull();
    expect(parseInstant("2031-05-20T08:15")).toBe(Date.parse("2031-05-20T01:15:00.000Z"));
  });

  it("defaults to the next half-hour slot that is still ahead", () => {
    const nowMs = Date.parse("2031-05-20T01:07:00.000Z");
    expect(nextHalfHourSlotWib(nowMs)).toBe("2031-05-20T08:30");
    const onSlot = Date.parse("2031-05-20T01:30:00.000Z");
    expect(nextHalfHourSlotWib(onSlot)).toBe("2031-05-20T09:00");
    const slotMs = parseInstant(nextHalfHourSlotWib(nowMs));
    expect(slotMs).not.toBeNull();
    expect((slotMs as number) % (30 * MINUTE_MS)).toBe(0);
    expect(slotMs as number).toBeGreaterThan(nowMs);
  });

  it("labels reminder lead times", () => {
    expect(formatReminderLead(15)).toBe("15 menit sebelum");
    expect(formatReminderLead(60)).toBe("1 jam sebelum");
    expect(formatReminderLead(90)).toBe("1 jam 30 menit sebelum");
    expect(formatReminderLead(0)).toBe("Tanpa pengingat");
  });
});

// ---------------------------------------------------------------------------
// API + store
// ---------------------------------------------------------------------------

describe("scheduled trips API", () => {
  it("requires a session on every endpoint and writes nothing", async () => {
    const list = await scheduledGET(makeRequest("/api/scheduled"));
    expect(list.status).toBe(401);
    expect((await errorBody(list)).code).toBe("UNAUTHENTICATED");

    const create = await scheduledPOST(postJson("/api/scheduled", validTrip()));
    expect(create.status).toBe(401);
    expect((await errorBody(create)).code).toBe("UNAUTHENTICATED");

    const patch = await scheduledPATCH(
      patchJson("/api/scheduled/trip-1", { status: "done" }),
      routeContext("trip-1"),
    );
    expect(patch.status).toBe(401);

    const remove = await scheduledDELETE(deleteRequest("/api/scheduled/trip-1"), routeContext("trip-1"));
    expect(remove.status).toBe(401);

    const forged = await scheduledGET(
      makeRequest("/api/scheduled", { cookie: "rutekita_session=bogus.token" }),
    );
    expect(forged.status).toBe(401);

    await expect(readFile(dataFile, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("validates every create field and persists nothing on failure", async () => {
    const session = await register("Rani Pratama");

    const malformed = await scheduledPOST(
      makeRequest("/api/scheduled", { method: "POST", body: "{oops", cookie: session.cookie }),
    );
    expect(malformed.status).toBe(400);
    expect((await errorBody(malformed)).code).toBe("INVALID_JSON");

    const cases: Array<[Record<string, unknown>, string]> = [
      [{ originName: undefined }, "originName"],
      [{ originName: "   " }, "originName"],
      [{ originName: "x".repeat(161) }, "originName"],
      [{ originName: 42 }, "originName"],
      [{ destinationName: "" }, "destinationName"],
      [{ destinationName: "y".repeat(161) }, "destinationName"],
      [{ routeId: "" }, "routeId"],
      [{ routeTitle: "" }, "routeTitle"],
      [{ routeTitle: "z".repeat(161) }, "routeTitle"],
      [{ originId: 42 }, "originId"],
      [{ destinationId: {} }, "destinationId"],
      [{ departureAt: "besok pagi" }, "departureAt"],
      [{ departureAt: "2031-02-31T08:15" }, "departureAt"],
      [{ departureAt: 12345 }, "departureAt"],
      [{ departureAt: undefined }, "departureAt"],
      [{ reminderLeadMin: 4 }, "reminderLeadMin"],
      [{ reminderLeadMin: 1441 }, "reminderLeadMin"],
      [{ reminderLeadMin: 30.5 }, "reminderLeadMin"],
      [{ reminderLeadMin: "30" }, "reminderLeadMin"],
      [{ reminderLeadMin: undefined }, "reminderLeadMin"],
      [{ note: "n".repeat(501) }, "note"],
      [{ note: 42 }, "note"],
    ];

    for (const [overrides, field] of cases) {
      const response = await scheduledPOST(
        postJson("/api/scheduled", validTrip(overrides), session.cookie),
      );
      expect(response.status, `expected 400 for ${field}`).toBe(400);
      const error = await errorBody(response);
      expect(error.field, field).toBe(field);
      expect(error.code).toBe("VALIDATION_ERROR");
      expect(error.message.length).toBeGreaterThan(0);
    }

    const store = await readRawStore();
    expect(store.scheduledTrips).toEqual([]);
  });

  it("creates trips, accepts past and naive WIB departures, and lists only the owner's trips", async () => {
    const owner = await register("Rani Pratama");
    const other = await register("Budi Santoso");

    const created = await scheduledPOST(
      postJson(
        "/api/scheduled",
        validTrip({ departureAt: "2031-05-20T08:15", note: "  Berangkat tepat waktu  " }),
        owner.cookie,
      ),
    );
    expect(created.status).toBe(201);
    expect(created.headers.get("cache-control")).toBe("no-store");
    const { trip: stored } = (await created.json()) as { trip: ScheduledTrip };

    expect(stored.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(stored.userId).toBe(owner.user.id);
    expect(stored.originId).toBe("bekasi-barat");
    expect(stored.originName).toBe("Bekasi Barat");
    expect(stored.destinationId).toBe("sudirman");
    expect(stored.destinationName).toBe("Sudirman");
    expect(stored.routeId).toBe("route-krl");
    expect(stored.routeTitle).toBe("KRL Commuter Line");
    expect(stored.departureAt).toBe("2031-05-20T01:15:00.000Z");
    expect(stored.reminderLeadMin).toBe(30);
    expect(stored.note).toBe("Berangkat tepat waktu");
    expect(stored.status).toBe("upcoming");
    expect(stored.notifiedAt).toBeNull();
    expect(Number.isFinite(Date.parse(stored.createdAt))).toBe(true);

    // Past departures stay allowed, and optional ids default to null.
    const past = await createTrip(owner.cookie, {
      departureAt: new Date(Date.now() - 2 * 60 * MINUTE_MS).toISOString(),
      originId: undefined,
      destinationId: undefined,
      note: undefined,
    });
    expect(past.originId).toBeNull();
    expect(past.destinationId).toBeNull();
    expect(past.note).toBe("");

    const later = await createTrip(owner.cookie, {
      departureAt: "2031-06-01T08:00",
      routeId: "route-mrt",
      routeTitle: "MRT Jakarta",
    });
    await createTrip(other.cookie, { routeTitle: "Milik Budi" });

    const mine = await listTrips(owner.cookie);
    expect(mine.map((item) => item.id)).toEqual([past.id, stored.id, later.id]);
    expect(mine.every((item) => item.userId === owner.user.id)).toBe(true);

    const theirs = await listTrips(other.cookie);
    expect(theirs).toHaveLength(1);
    expect(theirs[0].routeTitle).toBe("Milik Budi");
    expect(JSON.stringify(mine)).not.toContain("Milik Budi");

    const raw = await readRawStore();
    expect(raw.scheduledTrips).toHaveLength(4);
  });

  it("updates status and notifiedAt for the owner only", async () => {
    const owner = await register("Rani Pratama");
    const stranger = await register("Sari Ketiga");
    const created = await createTrip(owner.cookie);

    const forbidden = await scheduledPATCH(
      patchJson(`/api/scheduled/${created.id}`, { status: "done" }, stranger.cookie),
      routeContext(created.id),
    );
    expect(forbidden.status).toBe(403);
    expect((await errorBody(forbidden)).code).toBe("FORBIDDEN");

    const unknown = await scheduledPATCH(
      patchJson("/api/scheduled/00000000-0000-4000-8000-000000000000", { status: "done" }, owner.cookie),
      routeContext("00000000-0000-4000-8000-000000000000"),
    );
    expect(unknown.status).toBe(404);
    expect((await errorBody(unknown)).code).toBe("TRIP_NOT_FOUND");

    const blankId = await scheduledPATCH(
      patchJson("/api/scheduled/", { status: "done" }, owner.cookie),
      routeContext("   "),
    );
    expect(blankId.status).toBe(404);

    const invalidStatus = await scheduledPATCH(
      patchJson(`/api/scheduled/${created.id}`, { status: "maybe" }, owner.cookie),
      routeContext(created.id),
    );
    expect(invalidStatus.status).toBe(400);
    expect((await errorBody(invalidStatus)).field).toBe("status");

    const emptyPatch = await scheduledPATCH(
      patchJson(`/api/scheduled/${created.id}`, {}, owner.cookie),
      routeContext(created.id),
    );
    expect(emptyPatch.status).toBe(400);
    expect((await errorBody(emptyPatch)).code).toBe("INVALID_REQUEST");

    const malformed = await scheduledPATCH(
      makeRequest(`/api/scheduled/${created.id}`, { method: "PATCH", body: "{bad", cookie: owner.cookie }),
      routeContext(created.id),
    );
    expect(malformed.status).toBe(400);
    expect((await errorBody(malformed)).code).toBe("INVALID_JSON");

    const done = await scheduledPATCH(
      patchJson(`/api/scheduled/${created.id}`, { status: "done" }, owner.cookie),
      routeContext(created.id),
    );
    expect(done.status).toBe(200);
    expect(((await done.json()) as { trip: ScheduledTrip }).trip.status).toBe("done");

    const notified = await scheduledPATCH(
      patchJson(
        `/api/scheduled/${created.id}`,
        { notifiedAt: "2031-05-20T00:45:00.000Z" },
        owner.cookie,
      ),
      routeContext(created.id),
    );
    expect(notified.status).toBe(200);
    expect(((await notified.json()) as { trip: ScheduledTrip }).trip.notifiedAt).toBe(
      "2031-05-20T00:45:00.000Z",
    );

    const reopened = await scheduledPATCH(
      patchJson(`/api/scheduled/${created.id}`, { status: "upcoming", notifiedAt: null }, owner.cookie),
      routeContext(created.id),
    );
    expect(reopened.status).toBe(200);
    const reopenedTrip = ((await reopened.json()) as { trip: ScheduledTrip }).trip;
    expect(reopenedTrip.status).toBe("upcoming");
    expect(reopenedTrip.notifiedAt).toBeNull();

    const persisted = await listTrips(owner.cookie);
    expect(persisted[0].status).toBe("upcoming");
    expect(persisted[0].notifiedAt).toBeNull();
  });

  it("deletes only the owner's trip", async () => {
    const owner = await register("Rani Pratama");
    const stranger = await register("Sari Ketiga");
    const created = await createTrip(owner.cookie);

    const forbidden = await scheduledDELETE(
      deleteRequest(`/api/scheduled/${created.id}`, stranger.cookie),
      routeContext(created.id),
    );
    expect(forbidden.status).toBe(403);
    expect((await errorBody(forbidden)).code).toBe("FORBIDDEN");

    const unknown = await scheduledDELETE(
      deleteRequest("/api/scheduled/tidak-ada", owner.cookie),
      routeContext("tidak-ada"),
    );
    expect(unknown.status).toBe(404);

    const removed = await scheduledDELETE(
      deleteRequest(`/api/scheduled/${created.id}`, owner.cookie),
      routeContext(created.id),
    );
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ ok: true });

    expect(await listTrips(owner.cookie)).toEqual([]);
    const raw = await readRawStore();
    expect(raw.scheduledTrips).toEqual([]);
  });
});

describe("scheduled trip storage", () => {
  it("reads store files written before scheduled trips existed", async () => {
    await writeFile(
      dataFile,
      JSON.stringify({ users: [], posts: [], requests: [], monitorReports: [] }),
      "utf8",
    );
    const data = await readStoreData();
    expect(data.scheduledTrips).toEqual([]);

    const session = await register("Rani Pratama");
    const created = await createTrip(session.cookie);
    const raw = await readRawStore();
    expect(raw.scheduledTrips).toHaveLength(1);
    expect((raw.scheduledTrips as ScheduledTrip[])[0].id).toBe(created.id);
  });

  it("treats an unreadable scheduled trip collection as corrupt and preserves the file", async () => {
    const session = await register("Rani Pratama");
    await createTrip(session.cookie);

    const notArray = JSON.stringify({
      users: [],
      posts: [],
      requests: [],
      monitorReports: [],
      scheduledTrips: {},
    });
    await writeFile(dataFile, notArray, "utf8");
    await expect(readStoreData()).rejects.toBeInstanceOf(StoreCorruptError);
    const response = await scheduledGET(makeRequest("/api/scheduled", { cookie: session.cookie }));
    expect(response.status).toBe(500);
    expect((await errorBody(response)).code).toBe("STORE_UNAVAILABLE");
    expect(await readFile(dataFile, "utf8")).toBe(notArray);

    const badStatus = JSON.stringify({
      users: [],
      posts: [],
      requests: [],
      monitorReports: [],
      scheduledTrips: [{ ...BASE_TRIP, status: "maybe" }],
    });
    await writeFile(dataFile, badStatus, "utf8");
    await expect(readStoreData()).rejects.toBeInstanceOf(StoreCorruptError);

    const badLead = JSON.stringify({
      users: [],
      posts: [],
      requests: [],
      monitorReports: [],
      scheduledTrips: [{ ...BASE_TRIP, reminderLeadMin: 2 }],
    });
    await writeFile(dataFile, badLead, "utf8");
    await expect(readStoreData()).rejects.toBeInstanceOf(StoreCorruptError);
    expect(await readFile(dataFile, "utf8")).toBe(badLead);
  });

  it("normalises optional fields of records read from disk", async () => {
    const legacyRecord = {
      id: "trip-legacy",
      userId: "user-1",
      originName: "Bekasi Barat",
      destinationName: "Sudirman",
      routeId: "route-krl",
      routeTitle: "KRL",
      departureAt: "2031-05-20T01:15:00.000Z",
      reminderLeadMin: 30,
      status: "upcoming",
      createdAt: "2031-05-01T00:00:00.000Z",
    };
    await writeFile(
      dataFile,
      JSON.stringify({ users: [], posts: [], requests: [], scheduledTrips: [legacyRecord] }),
      "utf8",
    );
    const data = await readStoreData();
    expect(data.scheduledTrips).toHaveLength(1);
    expect(data.scheduledTrips[0].note).toBe("");
    expect(data.scheduledTrips[0].originId).toBeNull();
    expect(data.scheduledTrips[0].destinationId).toBeNull();
    expect(data.scheduledTrips[0].notifiedAt).toBeNull();
  });
});
