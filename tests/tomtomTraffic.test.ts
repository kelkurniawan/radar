import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  TOMTOM_BBOX,
  TOMTOM_INCIDENT_BBOXES,
  getTomtomTraffic,
  isValidTomtomTile,
  parseTomtomIncidents,
  resetTomtomTrafficCacheForTests,
  tomtomFlowTileUrl,
  tomtomIncidentUrl,
  type TomtomFetch,
} from "@/lib/server/tomtomTraffic";
import { getMonitorSnapshot } from "@/lib/server/monitor";
import {
  TOMTOM_FLOW_COLORS,
  TOMTOM_SOURCE_LABEL,
  trafficLegendRows,
} from "@/lib/softmap/network";
import { GET as tomtomTileGET } from "@/app/api/traffic/tomtom/[z]/[x]/[y]/route";

const NOW = new Date("2026-12-16T08:00:00.000Z");

function properties(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "inc-1",
    iconCategory: 1,
    magnitudeOfDelay: 3,
    events: [{ description: "Kecelakaan", code: 401, iconCategory: 1 }],
    startTime: "2026-12-16T07:30:00+07:00",
    endTime: "2026-12-16T09:00:00+07:00",
    from: "Jl. MH Thamrin",
    to: "Jl. Medan Merdeka",
    length: 250,
    delay: 600,
    roadNumbers: ["2"],
    timeValidity: "present",
    lastReportTime: "2026-12-16T08:55:00+07:00",
    ...overrides,
  };
}

function incident(overrides: Record<string, unknown> = {}, propOverrides: Record<string, unknown> = {}) {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: [106.8229, -6.2088] },
    properties: properties(propOverrides),
    ...overrides,
  };
}

function payload(incidents: unknown[] = [incident()]) {
  return { incidents };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("parseTomtomIncidents", () => {
  it("maps a point accident to a high-severity monitor alert", () => {
    const alerts = parseTomtomIncidents(payload(), NOW);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      id: "tomtom-inc-1",
      source: "tomtom",
      sourceLabel: "TomTom Traffic",
      type: "kecelakaan",
      severity: "high",
      lat: -6.2088,
      lng: 106.8229,
      city: "",
      street: "Jl. MH Thamrin → Jl. Medan Merdeka",
      description: "Data lalu lintas mencatat kecelakaan: Jl. MH Thamrin → Jl. Medan Merdeka.",
      occurredAt: "2026-12-16T01:55:00.000Z",
      roadFrom: "Jl. MH Thamrin",
      roadTo: "Jl. Medan Merdeka",
      roadNumbers: "2",
      eventDetail: "Kecelakaan",
      delayMinutes: 10,
      lengthKm: 0.3,
    });
  });

  it("moves a bracketed route code out of the road name", () => {
    const alerts = parseTomtomIncidents(
      payload([incident({}, { id: "padalarang", from: "Tagogapu", to: "Padalarang [122]", roadNumbers: [] })]),
      NOW,
    );
    expect(alerts[0]).toMatchObject({
      street: "Tagogapu → Padalarang",
      roadFrom: "Tagogapu",
      roadTo: "Padalarang",
      roadNumbers: "122",
    });
  });

  it("uses the middle vertex of a LineString and adds a delay note for jams", () => {
    const alerts = parseTomtomIncidents(
      payload([
        incident(
          {
            geometry: {
              type: "LineString",
              coordinates: [
                [106.8, -6.2],
                [106.82, -6.22],
                [106.84, -6.24],
              ],
            },
          },
          { id: "jam-line", iconCategory: 6, magnitudeOfDelay: 2, from: "", to: "", roadNumbers: ["AH2", "2"] },
        ),
      ]),
      NOW,
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      id: "tomtom-jam-line",
      type: "macet",
      severity: "medium",
      lat: -6.22,
      lng: 106.82,
      street: "AH2, 2",
      path: [
        [106.8, -6.2],
        [106.82, -6.22],
        [106.84, -6.24],
      ],
    });
    expect(alerts[0].description).toContain("Estimasi tundaan 10 menit.");
  });

  it("maps the TomTom icon categories and delay magnitudes honestly", () => {
    const alerts = parseTomtomIncidents(
      payload([
        incident({}, { id: "closed", iconCategory: 8, magnitudeOfDelay: 4 }),
        incident({}, { id: "lane", iconCategory: 7, magnitudeOfDelay: 1 }),
        incident({}, { id: "works", iconCategory: 9, magnitudeOfDelay: 2 }),
        incident({}, { id: "flood", iconCategory: 11, magnitudeOfDelay: 2 }),
        incident({}, { id: "mystery", iconCategory: 0, magnitudeOfDelay: 0 }),
      ]),
      NOW,
    );
    const byId = new Map(alerts.map((alert) => [alert.id, alert]));
    expect(byId.get("tomtom-closed")).toMatchObject({ type: "penutupan", severity: "high" });
    expect(byId.get("tomtom-lane")).toMatchObject({ type: "penutupan", severity: "low" });
    expect(byId.get("tomtom-works")).toMatchObject({ type: "penutupan", severity: "medium" });
    expect(byId.get("tomtom-flood")).toMatchObject({ type: "banjir", severity: "medium" });
    expect(byId.get("tomtom-mystery")).toMatchObject({ type: "lainnya", severity: "medium" });
  });

  it("drops incidents outside Jabodetabek and malformed geometries", () => {
    const alerts = parseTomtomIncidents(
      payload([
        incident({}, { id: "inside" }),
        incident({ geometry: { type: "Point", coordinates: [107.6, -6.9] } }, { id: "bandung" }),
        incident({ geometry: { type: "Point", coordinates: ["x", -6.2] } }, { id: "broken" }),
        incident({ geometry: { type: "Polygon", coordinates: [[[106.8, -6.2]]] } }, { id: "poly" }),
        null,
      ]),
      NOW,
    );
    expect(alerts.map((alert) => alert.id)).toEqual(["tomtom-inside"]);
  });

  it("sorts newest first, dedupes ids, and caps the list at 150", () => {
    const incidents = Array.from({ length: 170 }, (_, index) =>
      incident(
        {},
        {
          id: `inc-${index}`,
          lastReportTime: new Date(NOW.getTime() - index * 60_000).toISOString(),
        },
      ),
    );
    incidents.push(incident({}, { id: "inc-0" }));
    const alerts = parseTomtomIncidents(payload(incidents), NOW);
    expect(alerts).toHaveLength(150);
    expect(new Set(alerts.map((alert) => alert.id)).size).toBe(150);
    expect(alerts[0].id).toBe("tomtom-inc-0");
    expect(alerts[0].occurredAt).toBe(NOW.toISOString());
    for (let i = 1; i < alerts.length; i += 1) {
      expect(alerts[i - 1].occurredAt >= alerts[i].occurredAt).toBe(true);
    }
  });

  it("falls back to the current time when timestamps are missing and rejects non-incident payloads", () => {
    const alerts = parseTomtomIncidents(
      payload([incident({}, { lastReportTime: undefined, startTime: "not-a-date", id: "" })]),
      NOW,
    );
    expect(alerts[0].occurredAt).toBe(NOW.toISOString());
    expect(alerts[0].id).toBe("tomtom-index-0");

    expect(() => parseTomtomIncidents(null)).toThrow();
    expect(() => parseTomtomIncidents({})).toThrow();
    expect(() => parseTomtomIncidents({ incidents: "nope" })).toThrow();
  });
});

describe("TomTom request helpers", () => {
  it("builds the incident URL with the split Jabodetabek bbox, Indonesian language, and present filter", () => {
    const url = new URL(tomtomIncidentUrl("test-key", TOMTOM_INCIDENT_BBOXES[0]));
    expect(url.origin + url.pathname).toBe(
      "https://api.tomtom.com/traffic/services/5/incidentDetails",
    );
    expect(url.searchParams.get("key")).toBe("test-key");
    expect(url.searchParams.get("bbox")).toBe("106.25,-7,106.9,-5.9");
    expect(url.searchParams.get("language")).toBe("id-ID");
    expect(url.searchParams.get("timeValidityFilter")).toBe("present");
    expect(url.searchParams.get("fields")).toContain("incidents{");
    expect(url.searchParams.get("fields")).toContain("iconCategory");
  });

  it("covers the full Jabodetabek bbox with adjacent halves under TomTom's 10,000 km² limit", () => {
    expect(TOMTOM_INCIDENT_BBOXES.length).toBe(2);
    const [west, east] = TOMTOM_INCIDENT_BBOXES;
    expect(west).toEqual({ west: TOMTOM_BBOX.west, south: TOMTOM_BBOX.south, east: 106.9, north: TOMTOM_BBOX.north });
    expect(east).toEqual({ west: 106.9, south: TOMTOM_BBOX.south, east: TOMTOM_BBOX.east, north: TOMTOM_BBOX.north });
    for (const bbox of TOMTOM_INCIDENT_BBOXES) {
      const latKm = (bbox.north - bbox.south) * 110.6;
      const midLat = ((bbox.north + bbox.south) / 2) * (Math.PI / 180);
      const lngKm = (bbox.east - bbox.west) * 110.6 * Math.cos(midLat);
      expect(latKm * lngKm).toBeLessThan(10_000);
    }
  });

  it("builds relative0 flow tile URLs and validates XYZ ranges", () => {
    expect(tomtomFlowTileUrl(12, 2044, 1360, "a b")).toBe(
      "https://api.tomtom.com/traffic/map/4/tile/flow/relative0/12/2044/1360.png?key=a%20b&tileSize=256",
    );
    expect(isValidTomtomTile(0, 0, 0)).toBe(true);
    expect(isValidTomtomTile(22, 2 ** 22 - 1, 0)).toBe(true);
    expect(isValidTomtomTile(12, 4096, 0)).toBe(false);
    expect(isValidTomtomTile(12, 0, 4096)).toBe(false);
    expect(isValidTomtomTile(-1, 0, 0)).toBe(false);
    expect(isValidTomtomTile(23, 0, 0)).toBe(false);
    expect(isValidTomtomTile(12.5, 1, 1)).toBe(false);
    expect(isValidTomtomTile(Number.NaN, 0, 0)).toBe(false);
  });
});

describe("getTomtomTraffic", () => {
  beforeEach(() => {
    delete process.env.TOMTOM_API_KEY;
    resetTomtomTrafficCacheForTests();
  });

  afterEach(() => {
    delete process.env.TOMTOM_API_KEY;
    resetTomtomTrafficCacheForTests();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("stays idle and makes no request when TOMTOM_API_KEY is unset", async () => {
    const fetchImpl = vi.fn<TomtomFetch>(async () => jsonResponse(payload()));
    const result = await getTomtomTraffic({ now: NOW, fetchImpl });
    expect(result.alerts).toEqual([]);
    expect(result.status).toMatchObject({
      status: "not-configured",
      configured: false,
      lastFetchedAt: null,
      count: 0,
    });
    expect(result.status.message).toContain("TOMTOM_API_KEY");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("queries both incident halves and merges/dedupes incidents by bbox", async () => {
    process.env.TOMTOM_API_KEY = "test-key";
    const fetchImpl = vi.fn<TomtomFetch>(async (url) => {
      const bbox = new URL(url).searchParams.get("bbox");
      if (bbox === "106.25,-7,106.9,-5.9") {
        return jsonResponse(payload([incident({}, { id: "west-1", lastReportTime: "2026-12-16T08:50:00+07:00" })]));
      }
      if (bbox === "106.9,-7,107.55,-5.9") {
        return jsonResponse(
          payload([
            incident({}, { id: "east-1", lastReportTime: "2026-12-16T08:55:00+07:00" }),
            incident({}, { id: "west-1", lastReportTime: "2026-12-16T08:50:00+07:00" }),
          ]),
        );
      }
      throw new Error(`unexpected bbox ${bbox}`);
    });

    const result = await getTomtomTraffic({ now: NOW, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.alerts.map((alert) => alert.id)).toEqual(["tomtom-east-1", "tomtom-west-1"]);
    expect(result.status).toMatchObject({ status: "active", count: 2 });
  });

  it("fetches both halves with the key, caches for two minutes, then refetches", async () => {
    process.env.TOMTOM_API_KEY = "test-key";
    const fetchImpl = vi.fn<TomtomFetch>(async (url, init) => {
      expect(url).toContain("key=test-key");
      expect(init?.headers).toMatchObject({ Accept: "application/json" });
      return jsonResponse(payload());
    });

    const first = await getTomtomTraffic({ now: NOW, fetchImpl });
    expect(first.status).toMatchObject({ status: "active", configured: true, count: 1 });
    expect(first.status.lastFetchedAt).toBe(NOW.toISOString());
    expect(first.status.message).toContain("1 insiden jalan");
    expect(first.alerts).toHaveLength(1);
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    const cached = await getTomtomTraffic({ now: new Date(NOW.getTime() + 60_000), fetchImpl });
    expect(cached.status.status).toBe("active");
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    const refreshed = await getTomtomTraffic({ now: new Date(NOW.getTime() + 130_000), fetchImpl });
    expect(refreshed.status.status).toBe("active");
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("keeps the last good alerts and reports an error when a refresh fails", async () => {
    process.env.TOMTOM_API_KEY = "stale-key";
    let mode: "ok" | "fail" = "ok";
    const fetchImpl = vi.fn<TomtomFetch>(async () =>
      mode === "ok" ? jsonResponse(payload()) : new Response("rate limited", { status: 429 }),
    );

    const first = await getTomtomTraffic({ now: NOW, fetchImpl });
    expect(first.alerts).toHaveLength(1);

    mode = "fail";
    const failed = await getTomtomTraffic({ now: new Date(NOW.getTime() + 130_000), fetchImpl });
    expect(failed.status).toMatchObject({ status: "error", configured: true, count: 1 });
    expect(failed.status.lastFetchedAt).toBe(NOW.toISOString());
    expect(failed.status.message).toContain("data terakhir");
    expect(failed.alerts).toHaveLength(1);
  });

  it("reports a clean error for bad JSON, non-incident payloads, and network throws", async () => {
    process.env.TOMTOM_API_KEY = "broken-key";

    const badJson = vi.fn<TomtomFetch>(async () => new Response("not-json", { status: 200 }));
    const invalid = vi.fn<TomtomFetch>(async () => jsonResponse({ nope: [] }));
    const throws = vi.fn<TomtomFetch>(async () => {
      throw new Error("network down");
    });

    for (const fetchImpl of [badJson, invalid, throws]) {
      resetTomtomTrafficCacheForTests();
      const result = await getTomtomTraffic({ now: NOW, fetchImpl });
      expect(result).toMatchObject({
        alerts: [],
        status: { status: "error", configured: true, lastFetchedAt: null, count: 0 },
      });
      expect(result.status.message).toContain("gagal dimuat");
    }
  });
});

describe("TomTom traffic legend row", () => {
  it("replaces the heuristic estimate row with the live TomTom row while active", () => {
    const rows = trafficLegendRows({ response: null, failed: false, tomtomActive: true });
    expect(rows.map((row) => row.key)).toEqual(["waze", "tomtom", "incident"]);
    const tomtom = rows[1];
    expect(tomtom.label).toBe(TOMTOM_SOURCE_LABEL);
    expect(tomtom.live).toBe(true);
    expect(tomtom.colors).toEqual([...TOMTOM_FLOW_COLORS]);
    expect(rows.some((row) => row.key === "estimate")).toBe(false);
    expect(rows[2].label).toBe("Ruas macet terdampak");

    const fallback = trafficLegendRows({ response: null, failed: false, tomtomActive: false });
    expect(fallback.map((row) => row.key)).toEqual(["waze", "estimate"]);
  });
});

describe("TomTom tile proxy route", () => {
  function context(z: string, x: string, y: string) {
    return { params: Promise.resolve({ z, x, y }) };
  }

  beforeEach(() => {
    delete process.env.TOMTOM_API_KEY;
  });

  afterEach(() => {
    delete process.env.TOMTOM_API_KEY;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("rejects malformed and out-of-range tiles without touching the network", async () => {
    process.env.TOMTOM_API_KEY = "tile-key";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    for (const args of [
      ["abc", "1", "1"],
      ["12", "-1", "1"],
      ["23", "0", "0"],
      ["12", "4096", "0"],
      ["12", "0", "4096"],
    ] as const) {
      const response = await tomtomTileGET(new Request("http://localhost/tile"), context(args[0], args[1], args[2]));
      expect(response.status).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("serves a transparent tile without a key and never calls upstream", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await tomtomTileGET(new Request("http://localhost/tile"), context("12", "2044", "1360"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(bytes.byteLength).toBeGreaterThan(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("proxies valid tiles through the fixed relative0 style and caches the PNG", async () => {
    process.env.TOMTOM_API_KEY = "tile-key";
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const fetchMock = vi.fn(async () =>
      new Response(pngBytes, { status: 200, headers: { "content-type": "image/png" } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await tomtomTileGET(new Request("http://localhost/tile"), context("12", "2044", "1360"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toContain("max-age=60");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(pngBytes);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const upstreamUrl = String((fetchMock.mock.calls[0] as unknown[])[0]);
    expect(upstreamUrl).toBe(
      "https://api.tomtom.com/traffic/map/4/tile/flow/relative0/12/2044/1360.png?key=tile-key&tileSize=256",
    );
  });

  it("returns 502 for upstream errors or non-PNG bodies", async () => {
    process.env.TOMTOM_API_KEY = "tile-key";

    vi.stubGlobal("fetch", vi.fn(async () => new Response("slow down", { status: 429 })));
    const rateLimited = await tomtomTileGET(new Request("http://localhost/tile"), context("12", "2044", "1360"));
    expect(rateLimited.status).toBe(502);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } })),
    );
    const notImage = await tomtomTileGET(new Request("http://localhost/tile"), context("12", "2044", "1360"));
    expect(notImage.status).toBe(502);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    const failed = await tomtomTileGET(new Request("http://localhost/tile"), context("12", "2044", "1360"));
    expect(failed.status).toBe(502);
  });
});

describe("monitor snapshot with TomTom", () => {
  let workDir = "";

  beforeEach(async () => {
    delete process.env.TOMTOM_API_KEY;
    delete process.env.WAZE_FEED_URL;
    delete process.env.WAZE_FEED_TOKEN;
    resetTomtomTrafficCacheForTests();
    workDir = await mkdtemp(path.join(tmpdir(), "radar-tomtom-"));
    process.env.RADAR_DATA_FILE = path.join(workDir, "store.json");
  });

  afterEach(async () => {
    delete process.env.TOMTOM_API_KEY;
    delete process.env.RADAR_DATA_FILE;
    resetTomtomTrafficCacheForTests();
    await rm(workDir, { recursive: true, force: true });
  });

  it("reports not-configured and leaves alerts untouched when no key is set", async () => {
    const fetchImpl = vi.fn<TomtomFetch>(async () => {
      throw new Error("other feeds unavailable");
    });
    const snapshot = await getMonitorSnapshot(null, NOW, { fetchImpl });
    expect(snapshot.sources.tomtom).toMatchObject({
      status: "not-configured",
      configured: false,
      lastFetchedAt: null,
      count: 0,
    });
    expect(snapshot.autoAlerts.some((alert) => alert.source === "tomtom")).toBe(false);
    expect(fetchImpl.mock.calls.some(([url]) => String(url).includes("tomtom.com"))).toBe(false);
  });

  it("merges TomTom incidents into autoAlerts and reports the active source", async () => {
    process.env.TOMTOM_API_KEY = "snapshot-key";
    const fetchImpl = vi.fn<TomtomFetch>(async (url) => {
      if (String(url).includes("api.tomtom.com/traffic/services/5/incidentDetails")) {
        return jsonResponse(payload());
      }
      throw new Error("other feed unavailable");
    });
    const snapshot = await getMonitorSnapshot(null, NOW, { fetchImpl });
    expect(snapshot.sources.tomtom).toMatchObject({
      status: "active",
      configured: true,
      count: 1,
    });
    expect(snapshot.sources.tomtom.lastFetchedAt).toBe(NOW.toISOString());
    const tomtom = snapshot.autoAlerts.filter((alert) => alert.source === "tomtom");
    expect(tomtom).toHaveLength(1);
    expect(tomtom[0]).toMatchObject({
      id: "tomtom-inc-1",
      sourceLabel: "TomTom Traffic",
      type: "kecelakaan",
      severity: "high",
    });
    expect(snapshot.disclaimer).toContain("TomTom Traffic");
  });
});
