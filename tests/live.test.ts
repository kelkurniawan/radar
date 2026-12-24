import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RouteSearchError } from "@/lib/engine/search";
import { searchRoutesLive } from "@/lib/engine/live";
import { GET as locationsGet } from "@/app/api/locations/search/route";
import {
  decodePolyline6,
  fetchRoadRoute,
  simplifyPath,
} from "@/lib/server/roadRouting";
import {
  geocodeQuery,
  inIndonesia,
  inJabodetabek,
  locationFromPlaceInput,
  matchesQuery,
  searchPlacesRemote,
} from "@/lib/server/geocode";
import { resetTomtomSearchStateForTests } from "@/lib/server/tomtomSearch";
import type { RouteSearchRequest, RouteSearchResponse } from "@/types/commute";

const NOW = new Date("2026-12-15T02:00:00Z");

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function photonFeature(
  name: string,
  lat: number,
  lng: number,
  extra: Record<string, unknown> = {},
) {
  return {
    geometry: { coordinates: [lng, lat] },
    properties: { name, city: "Jakarta", countrycode: "ID", osm_id: 1, osm_type: "N", ...extra },
  };
}

/** Parses the two "lng,lat" pairs out of an OSRM route URL. */
function osrmEndpoints(url: string): Array<[number, number]> {
  const match = /driving\/([^?]+)/.exec(url);
  if (!match) throw new Error(`Unexpected OSRM url: ${url}`);
  return match[1].split(";").map((pair) => {
    const [lng, lat] = pair.split(",").map(Number);
    return [lng, lat] as [number, number];
  });
}

function osrmPayload(url: string, distanceMeters: number, durationSeconds: number) {
  const [from, to] = osrmEndpoints(url);
  // Offset the midpoint sideways so the shape survives path simplification.
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.hypot(dx, dy) || 1;
  const mid: [number, number] = [
    (from[0] + to[0]) / 2 + (dy / length) * 0.01,
    (from[1] + to[1]) / 2 - (dx / length) * 0.01,
  ];
  return {
    code: "Ok",
    routes: [
      {
        distance: distanceMeters,
        duration: durationSeconds,
        geometry: { coordinates: [from, mid, to] },
      },
    ],
  };
}

function encodePolyline6(points: Array<[number, number]>): string {
  const encode = (value: number): string => {
    let v = Math.round(value * 1e6);
    v = v < 0 ? ~(v << 1) : v << 1;
    let out = "";
    while (v >= 0x20) {
      out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    return out + String.fromCharCode(v + 63);
  };

  let previousLat = 0;
  let previousLng = 0;
  let out = "";
  for (const [lat, lng] of points) {
    out += encode(lat - previousLat) + encode(lng - previousLng);
    previousLat = lat;
    previousLng = lng;
  }
  return out;
}

interface StubOptions {
  photon?: (url: string) => Response | Promise<Response>;
  osrm?: (url: string) => Response | Promise<Response>;
  valhalla?: () => Response | Promise<Response>;
  onCall?: (url: string) => void;
}

function stubFetch(options: StubOptions): typeof fetch {
  const impl = async (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input);
    options.onCall?.(url);
    if (url.includes("photon.komoot.io")) {
      if (!options.photon) throw new Error("photon offline");
      return options.photon(url);
    }
    if (url.includes("router.project-osrm.org")) {
      if (!options.osrm) throw new Error("osrm offline");
      return options.osrm(url);
    }
    if (url.includes("valhalla1.openstreetmap.de")) {
      if (!options.valhalla) throw new Error("valhalla offline");
      return options.valhalla();
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  return impl as typeof fetch;
}

function assertCoherent(result: RouteSearchResponse): void {
  const ids = new Set(result.options.map((option) => option.id));
  expect(ids.size).toBe(result.options.length);
  expect(result.options.length).toBeGreaterThanOrEqual(5);
  expect(result.options.length).toBeLessThanOrEqual(64);

  const optimal = result.options.filter((option) => option.isOptimal);
  expect(optimal).toHaveLength(1);
  expect(result.options[0].id).toBe(optimal[0].id);

  for (const option of result.options) {
    expect(option.estimatedFareIdr).toBeGreaterThanOrEqual(0);
    expect(option.estimatedFareIdr % 500).toBe(0);
    expect(option.legs.length).toBeGreaterThan(0);
    const legFare = option.legs.reduce((sum, leg) => sum + leg.fareIdr, 0);
    const legDuration = option.legs.reduce((sum, leg) => sum + leg.durationMin, 0);
    expect(legFare).toBe(option.estimatedFareIdr);
    expect(legDuration).toBe(option.durationMin);

    const first = option.path[0];
    const last = option.path[option.path.length - 1];
    expect(first.lat).toBeCloseTo(result.origin.lat, 3);
    expect(first.lng).toBeCloseTo(result.origin.lng, 3);
    expect(last.lat).toBeCloseTo(result.destination.lat, 3);
    expect(last.lng).toBeCloseTo(result.destination.lng, 3);
  }
}

async function expectSearchError(
  promise: Promise<unknown>,
  code: string,
  field?: string,
): Promise<void> {
  await expect(promise).rejects.toBeInstanceOf(RouteSearchError);
  const error = (await promise.catch((caught: unknown) => caught)) as RouteSearchError;
  expect(error.code).toBe(code);
  if (field) expect(error.field).toBe(field);
}

describe("live route search", () => {
  beforeEach(() => {
    // Keep every test hermetic even if a code path forgets to inject a fetch.
    vi.stubGlobal("fetch", async () => {
      throw new Error("network disabled in tests");
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("geocodes a free-text origin and routes on real OSRM road data", async () => {
    const calls: string[] = [];
    const fetchImpl = stubFetch({
      onCall: (url) => calls.push(url),
      photon: () =>
        json({
          features: [photonFeature("Pondok Gede", -6.2825, 106.9125, { district: "Pondok Gede" })],
        }),
      osrm: (url) => json(osrmPayload(url, 12400, 1500)),
    });

    const result = await searchRoutesLive(
      { originQuery: "Pondok Gede", destinationId: "sudirman" },
      { now: NOW, fetchImpl },
    );

    expect(result.origin.source).toBe("osm");
    expect(result.origin.name).toBe("Pondok Gede");
    expect(result.destination.id).toBe("sudirman");
    expect(result.dataSources).toMatchObject({ geocoding: "osm", routing: "osrm", live: true });
    expect(result.disclaimer.toLowerCase()).toContain("estimate");

    // 12.4 km of real road -> the full set including combined trips and transit alternatives.
    expect(result.options.length).toBeGreaterThanOrEqual(15);
    expect(result.options.length).toBeLessThanOrEqual(64);
    expect(result.options.some((option) => option.distanceKm === 12.4)).toBe(true);

    const ride = result.options.find((option) => option.category === "ride-hailing");
    expect(ride).toBeDefined();
    expect(ride?.path.length).toBeGreaterThan(2);
    assertCoherent(result);

    expect(calls.some((url) => url.includes("photon.komoot.io"))).toBe(true);
    expect(calls.some((url) => url.includes("router.project-osrm.org"))).toBe(true);
  });

  it("falls back to Valhalla when OSRM does not answer", async () => {
    const shape = encodePolyline6([
      [-6.1754, 106.8272],
      [-6.2, 106.818],
      [-6.2253, 106.809],
    ]);
    const fetchImpl = stubFetch({
      osrm: () => json({ code: "NoRoute" }, 500),
      valhalla: () =>
        json({ trip: { summary: { length: 8.5, time: 1320 }, legs: [{ shape }] } }),
    });

    const result = await searchRoutesLive(
      { originId: "monas", destinationId: "scbd" },
      { now: NOW, fetchImpl },
    );

    expect(result.dataSources?.routing).toBe("valhalla");
    expect(result.dataSources?.live).toBe(true);
    expect(result.options.some((option) => option.distanceKm === 8.5)).toBe(true);
    assertCoherent(result);
  });

  it("degrades to the offline heuristic when every remote service fails", async () => {
    const fetchImpl = stubFetch({});

    const result = await searchRoutesLive(
      { originId: "bekasi-barat", destinationId: "sudirman" },
      { now: NOW, fetchImpl },
    );

    expect(result.dataSources).toMatchObject({
      geocoding: "curated",
      routing: "heuristic",
      live: false,
    });
    assertCoherent(result);
  });

  it("uses GTFS schedules for the transit options", async () => {
    const fetchImpl = stubFetch({ osrm: (url) => json(osrmPayload(url, 21400, 2400)) });

    const result = await searchRoutesLive(
      { originId: "bekasi-barat", destinationId: "sudirman" },
      { now: NOW, fetchImpl },
    );

    expect(result.dataSources?.transit).toBe("gtfs");
    expect(result.options.some((option) => option.category === "public-transit")).toBe(true);
    assertCoherent(result);
  });

  it("accepts a client-picked place without calling the geocoder", async () => {
    const calls: string[] = [];
    const fetchImpl = stubFetch({
      onCall: (url) => calls.push(url),
      osrm: (url) => json(osrmPayload(url, 9000, 1200)),
    });

    const result = await searchRoutesLive(
      {
        originPlace: { name: "Pondok Gede", lat: -6.2825, lng: 106.9125 },
        destinationId: "sudirman",
      },
      { now: NOW, fetchImpl },
    );

    expect(result.origin.source).toBe("osm");
    expect(result.dataSources?.geocoding).toBe("osm");
    expect(calls.some((url) => url.includes("photon.komoot.io"))).toBe(false);
    assertCoherent(result);
  });

  it("rejects malformed place input and places outside Indonesia", async () => {
    const fetchImpl = stubFetch({ osrm: (url) => json(osrmPayload(url, 9000, 1200)) });

    await expectSearchError(
      searchRoutesLive(
        { originPlace: { name: "Pondok Gede" }, destinationId: "sudirman" } as RouteSearchRequest,
        { now: NOW, fetchImpl },
      ),
      "INVALID_REQUEST",
      "origin",
    );

    await expectSearchError(
      searchRoutesLive(
        { originPlace: { name: "Tokyo", lat: 35.6762, lng: 139.6503 }, destinationId: "sudirman" },
        { now: NOW, fetchImpl },
      ),
      "UNKNOWN_ORIGIN",
      "origin",
    );

    const bandung = await searchRoutesLive(
      { originPlace: { name: "Bandung", lat: -6.9175, lng: 107.6191 }, destinationId: "sudirman" },
      { now: NOW, fetchImpl },
    );
    expect(bandung.origin.name).toBe("Bandung");
    expect(bandung.origin.source).toBe("osm");
    assertCoherent(bandung);
  });

  it("never geocodes an unknown id and reports an unmatched query", async () => {
    const fetchImpl = stubFetch({
      photon: () => json({ features: [photonFeature("Atlantis", -6.2825, 106.9125)] }),
      osrm: (url) => json(osrmPayload(url, 9000, 1200)),
    });

    await expectSearchError(
      searchRoutesLive({ originId: "atlantis", destinationId: "sudirman" }, { now: NOW, fetchImpl }),
      "UNKNOWN_ORIGIN",
      "origin",
    );

    await expectSearchError(
      searchRoutesLive(
        { originQuery: "Zzzqqq Nowhere", destinationId: "sudirman" },
        { now: NOW, fetchImpl },
      ),
      "UNKNOWN_ORIGIN",
      "origin",
    );
  });
});

describe("place search", () => {
  beforeEach(() => {
    resetTomtomSearchStateForTests();
    delete process.env.TOMTOM_API_KEY;
  });

  it("keeps Indonesian hits, drops foreign ones, dedupes, and flags a degraded geocoder", async () => {
    const ok = await searchPlacesRemote(
      "Cibubur Junction",
      5,
      stubFetch({
        photon: () =>
          json({
            features: [
              photonFeature("Cibubur Junction", -6.3752, 106.8987),
              photonFeature("Cibubur Junction", -6.3753, 106.8988),
              photonFeature("Cibubur Junction Bandung", -6.9175, 107.6191),
              photonFeature("Cibubur Junction KL", 3.139, 101.6869, { countrycode: "MY" }),
            ],
          }),
      }),
    );

    expect(ok.degraded).toBe(false);
    expect(ok.results).toHaveLength(2);
    expect(ok.results[0].source).toBe("osm");
    expect(ok.results[0].id.startsWith("geo:")).toBe(true);
    expect(ok.results.map((location) => location.name)).toContain("Cibubur Junction Bandung");

    const offline = await searchPlacesRemote("Cibubur Junction Offline", 5, stubFetch({}));
    expect(offline.degraded).toBe(true);
    expect(offline.results).toEqual([]);
  });

  it("only returns places that actually match the typed text", async () => {
    const remote = await geocodeQuery(
      "Pondok Gede",
      stubFetch({
        photon: () =>
          json({ features: [photonFeature("Pondok Gede", -6.2825, 106.9125)] }),
      }),
    );
    expect(remote?.name).toBe("Pondok Gede");

    const mismatch = await geocodeQuery(
      "Pondok Gede Timur",
      stubFetch({
        photon: () =>
          json({ features: [photonFeature("Pondok Gede", -6.2825, 106.9125)] }),
      }),
    );
    expect(mismatch).toBeUndefined();
  });

  it("validates coordinates and query matching", () => {
    expect(inJabodetabek(-6.2, 106.85)).toBe(true);
    expect(inJabodetabek(-6.9175, 107.6191)).toBe(false);
    expect(inIndonesia(-6.2, 106.85)).toBe(true);
    expect(inIndonesia(-6.9175, 107.6191)).toBe(true);
    expect(inIndonesia(-7.25, 112.75)).toBe(true);
    expect(inIndonesia(35.6762, 139.6503)).toBe(false);
    expect(locationFromPlaceInput({ name: "Pondok Gede", lat: -6.2825, lng: 106.9125 })?.source).toBe(
      "osm",
    );
    expect(locationFromPlaceInput({ name: "Bandung", lat: -6.9175, lng: 107.6191 })?.source).toBe(
      "osm",
    );
    expect(
      locationFromPlaceInput({ name: "Tokyo", lat: 35.6762, lng: 139.6503 }),
    ).toBeNull();
    expect(
      locationFromPlaceInput({
        id: "geo:ttcity",
        name: "Bandung",
        area: "Bandung",
        province: "Jawa Barat",
        lat: -6.9175,
        lng: 107.6191,
      }),
    ).toMatchObject({ source: "tomtom", area: "Bandung", province: "Jawa Barat" });
    expect(
      matchesQuery(
        {
          id: "x",
          name: "Pondok Gede",
          area: "Bekasi",
          region: "Bekasi",
          category: "residential",
          lat: -6.28,
          lng: 106.91,
          aliases: [],
          description: "",
        },
        "pondok gede",
      ),
    ).toBe(true);
  });
});

describe("road routing helpers", () => {
  it("simplifies paths while preserving both endpoints", () => {
    const points = [
      { lat: -6.2, lng: 106.8 },
      { lat: -6.20001, lng: 106.80001 },
      { lat: -6.25, lng: 106.85 },
    ];
    const simplified = simplifyPath(points, 0.001);
    expect(simplified[0]).toEqual(points[0]);
    expect(simplified[simplified.length - 1]).toEqual(points[2]);
    expect(simplified.length).toBe(2);
  });

  it("decodes Valhalla polyline6 shapes", () => {
    const encoded = encodePolyline6([
      [-6.1754, 106.8272],
      [-6.2253, 106.809],
    ]);
    const decoded = decodePolyline6(encoded);
    expect(decoded).toHaveLength(2);
    expect(decoded[0].lat).toBeCloseTo(-6.1754, 5);
    expect(decoded[1].lng).toBeCloseTo(106.809, 5);
  });

  it("returns null when no routing service answers", async () => {
    // A pair that no other test routes, so the in-memory route cache cannot answer.
    const route = await fetchRoadRoute(
      { lat: -6.5945, lng: 106.7903 },
      { lat: -6.1754, lng: 106.8272 },
      stubFetch({}),
    );
    expect(route).toBeNull();
  });
});

describe("GET /api/locations/search", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("merges curated places with live OpenStreetMap results", async () => {
    vi.stubGlobal(
      "fetch",
      stubFetch({
        photon: () =>
          json({
            features: [
              photonFeature("Monas", -6.1754, 106.8272),
              photonFeature("Museum Nasional", -6.1763, 106.8206),
            ],
          }),
      }),
    );

    const response = await locationsGet(
      new Request("http://localhost/api/locations/search?q=monas&limit=6"),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("s-maxage=300");

    const body = (await response.json()) as {
      results: Array<{ id: string; name: string }>;
      degraded: boolean;
      attribution: string;
    };
    expect(body.degraded).toBe(false);
    expect(body.attribution).toContain("OpenStreetMap");
    expect(body.results[0].id).toBe("monas");
    expect(body.results.map((item) => item.name)).toContain("Museum Nasional");
    expect(body.results.filter((item) => item.name === "Monas")).toHaveLength(1);
  });

  it("reports a degraded geocoder and validates the query length", async () => {
    vi.stubGlobal("fetch", stubFetch({}));

    const degraded = await locationsGet(
      new Request("http://localhost/api/locations/search?q=monas"),
    );
    const degradedBody = (await degraded.json()) as { degraded: boolean; results: unknown[] };
    expect(degradedBody.degraded).toBe(true);
    expect(degradedBody.results.length).toBeGreaterThan(0);

    const short = await locationsGet(new Request("http://localhost/api/locations/search?q=m"));
    expect((await short.json()).results).toEqual([]);

    const tooLong = await locationsGet(
      new Request(`http://localhost/api/locations/search?q=${"a".repeat(161)}`),
    );
    expect(tooLong.status).toBe(400);
    expect((await tooLong.json()).error.code).toBe("INVALID_REQUEST");
  });
});
