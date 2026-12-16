import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getWazeTraffic,
  parseWazeJams,
  resetWazeTrafficCacheForTests,
  type WazeFetch,
} from "@/lib/server/wazeTraffic";

const NOW = new Date("2026-12-16T08:00:00.000Z");

function rawPayload() {
  return {
    jams: [
      {
        uuid: "raw-1",
        level: 3,
        street: "Jl. Sudirman",
        city: "Jakarta Selatan",
        delay: 240,
        speed: 9.5,
        line: [
          { x: 106.81, y: -6.23 },
          { x: 106.82, y: -6.22 },
          { x: 106.83, y: -6.21 },
        ],
      },
      {
        uuid: "raw-outside",
        level: 5,
        street: "Jl. Merdeka",
        city: "Bandung",
        line: [
          { x: 107.6, y: -6.9 },
          { x: 107.61, y: -6.91 },
        ],
      },
    ],
  };
}

function geoJsonPayload() {
  return {
    jams: {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates: [
              [106.8229, -6.2088],
              [106.83, -6.21],
            ],
          },
          properties: {
            uuid: "geo-1",
            level: 4,
            street: "Jl. MH Thamrin",
            city: "Jakarta Pusat",
            delay: 610,
            speed: 4,
          },
        },
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [106.82, -6.2] },
          properties: { uuid: "geo-point", level: 5 },
        },
      ],
    },
  };
}

describe("parseWazeJams", () => {
  it("parses the raw Waze shape and drops jams outside Jabodetabek", () => {
    const jams = parseWazeJams(rawPayload());
    expect(jams).toHaveLength(1);
    expect(jams[0]).toMatchObject({
      id: "waze-jam-raw-1",
      level: 3,
      street: "Jl. Sudirman",
      city: "Jakarta Selatan",
      delaySec: 240,
      speedKmh: 9.5,
    });
    expect(jams[0].line).toEqual([
      [106.81, -6.23],
      [106.82, -6.22],
      [106.83, -6.21],
    ]);
  });

  it("parses the GeoJSON shape and skips non-line features", () => {
    const jams = parseWazeJams(geoJsonPayload());
    expect(jams).toHaveLength(1);
    expect(jams[0]).toMatchObject({
      id: "waze-jam-geo-1",
      level: 4,
      street: "Jl. MH Thamrin",
      city: "Jakarta Pusat",
      delaySec: 610,
      speedKmh: 4,
    });
    expect(jams[0].line).toEqual([
      [106.8229, -6.2088],
      [106.83, -6.21],
    ]);
  });

  it("normalizes levels (0 becomes 1, values above 5 clamp) and orders worst last", () => {
    const jams = parseWazeJams({
      jams: [
        { uuid: "a", level: 0, line: [{ x: 106.8, y: -6.2 }, { x: 106.81, y: -6.21 }] },
        { uuid: "b", level: 9, line: [{ x: 106.8, y: -6.2 }, { x: 106.81, y: -6.21 }] },
        { uuid: "c", level: 2, line: [{ x: 106.8, y: -6.2 }, { x: 106.81, y: -6.21 }] },
      ],
    });
    expect(jams.map((jam) => jam.level)).toEqual([1, 2, 5]);
    expect(jams.map((jam) => jam.id)).toEqual(["waze-jam-a", "waze-jam-c", "waze-jam-b"]);
  });

  it("caps jams at 150 and points per line at 200", () => {
    const longLine = Array.from({ length: 500 }, (_, index) => ({
      x: 106.7 + index * 0.0002,
      y: -6.2,
    }));
    const jams = parseWazeJams({
      jams: Array.from({ length: 200 }, (_, index) => ({
        uuid: `jam-${index}`,
        level: (index % 5) + 1,
        line: longLine,
      })),
    });
    expect(jams).toHaveLength(150);
    for (const jam of jams) {
      expect(jam.line).toHaveLength(200);
      expect(jam.line[0]).toEqual([longLine[0].x, longLine[0].y]);
      expect(jam.line[199]).toEqual([longLine[499].x, longLine[499].y]);
    }
  });

  it("keeps the worst jams when the feed exceeds the cap", () => {
    const line = [
      { x: 106.8, y: -6.2 },
      { x: 106.81, y: -6.21 },
    ];
    const jams = parseWazeJams({
      jams: Array.from({ length: 160 }, (_, index) => ({
        uuid: `jam-${index}`,
        level: index < 10 ? 5 : 1,
        line,
      })),
    });
    expect(jams).toHaveLength(150);
    expect(jams.filter((jam) => jam.level === 5)).toHaveLength(10);
  });

  it("rejects payloads that are not Waze feeds", () => {
    expect(() => parseWazeJams(null)).toThrow();
    expect(() => parseWazeJams({})).toThrow();
    expect(() => parseWazeJams({ jams: "nope" })).toThrow();
  });
});

describe("getWazeTraffic", () => {
  beforeEach(() => {
    delete process.env.WAZE_FEED_URL;
    delete process.env.WAZE_FEED_TOKEN;
    resetWazeTrafficCacheForTests();
  });

  afterEach(() => {
    delete process.env.WAZE_FEED_URL;
    delete process.env.WAZE_FEED_TOKEN;
    resetWazeTrafficCacheForTests();
    vi.restoreAllMocks();
  });

  it("stays idle and makes no request when WAZE_FEED_URL is unset", async () => {
    const fetchImpl = vi.fn<WazeFetch>(async () => new Response("{}"));
    const result = await getWazeTraffic({ now: NOW, fetchImpl });
    expect(result).toMatchObject({ status: "not-configured", configured: false, fetchedAt: null });
    expect(result.jams).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends the bearer token, caches for two minutes, then refetches", async () => {
    process.env.WAZE_FEED_URL = "https://example.test/waze/feed.json";
    process.env.WAZE_FEED_TOKEN = "token-abc";
    const fetchImpl = vi.fn<WazeFetch>(async (_url, init) => {
      expect(init?.headers).toMatchObject({ Authorization: "Bearer token-abc" });
      return new Response(JSON.stringify(rawPayload()), { status: 200 });
    });

    const first = await getWazeTraffic({ now: NOW, fetchImpl });
    expect(first.status).toBe("active");
    expect(first.configured).toBe(true);
    expect(first.fetchedAt).toBe(NOW.toISOString());
    expect(first.jams).toHaveLength(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const cached = await getWazeTraffic({ now: new Date(NOW.getTime() + 60_000), fetchImpl });
    expect(cached.status).toBe("active");
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const refreshed = await getWazeTraffic({ now: new Date(NOW.getTime() + 130_000), fetchImpl });
    expect(refreshed.status).toBe("active");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("keeps the last good jams and reports status error when a refresh fails", async () => {
    process.env.WAZE_FEED_URL = "https://example.test/waze/stale.json";
    let mode: "ok" | "fail" = "ok";
    const fetchImpl = vi.fn<WazeFetch>(async () =>
      mode === "ok"
        ? new Response(JSON.stringify(rawPayload()), { status: 200 })
        : new Response("upstream down", { status: 503 }),
    );

    const first = await getWazeTraffic({ now: NOW, fetchImpl });
    expect(first.jams).toHaveLength(1);

    mode = "fail";
    const failed = await getWazeTraffic({ now: new Date(NOW.getTime() + 130_000), fetchImpl });
    expect(failed.status).toBe("error");
    expect(failed.configured).toBe(true);
    expect(failed.fetchedAt).toBe(NOW.toISOString());
    expect(failed.jams).toHaveLength(1);
    expect(failed.message).toContain("data terakhir");
  });

  it("reports an error without jams when the first fetch fails or returns bad JSON", async () => {
    process.env.WAZE_FEED_URL = "https://example.test/waze/broken.json";
    const fetchImpl = vi.fn<WazeFetch>(async () => new Response("not-json", { status: 200 }));
    const result = await getWazeTraffic({ now: NOW, fetchImpl });
    expect(result).toMatchObject({ status: "error", configured: true, fetchedAt: null });
    expect(result.jams).toEqual([]);
    expect(result.message).toContain("gagal dimuat");
  });

  it("never throws when the fetch implementation rejects", async () => {
    process.env.WAZE_FEED_URL = "https://example.test/waze/throws.json";
    const fetchImpl = vi.fn<WazeFetch>(async () => {
      throw new Error("network down");
    });
    const result = await getWazeTraffic({ now: NOW, fetchImpl });
    expect(result.status).toBe("error");
    expect(result.jams).toEqual([]);
  });
});
