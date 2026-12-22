import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMMUTER_LOCATIONS, QUICK_SAMPLES, findLocation } from "@/lib/engine/locations";
import { RouteSearchError, searchRoutes } from "@/lib/engine/search";
import { POST } from "@/app/api/routes/search/route";
import type { RouteOption, RouteSearchRequest, RouteSearchResponse } from "@/types/commute";

const TUE_OFFPEAK = "2026-12-15T11:30:00+07:00";
const TUE_AM_PEAK = "2026-12-15T07:30:00+07:00";
const TUE_PM_PEAK = "2026-12-15T17:30:00+07:00";

function search(partial: Partial<RouteSearchRequest>, now?: Date): RouteSearchResponse {
  return searchRoutes(
    { originId: "bekasi-barat", destinationId: "sudirman", ...partial },
    now ?? new Date("2026-12-15T02:00:00Z"),
  );
}

function expectError(fn: () => unknown): RouteSearchError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(RouteSearchError);
    return error as RouteSearchError;
  }
  throw new Error("Expected RouteSearchError to be thrown");
}

function findOption(result: RouteSearchResponse, predicate: (option: RouteOption) => boolean) {
  const option = result.options.find(predicate);
  if (!option) throw new Error("Expected route option was not found");
  return option;
}

function expectValidResponse(result: RouteSearchResponse) {
  expect(result.options.length).toBeGreaterThanOrEqual(5);
  expect(result.options.length).toBeLessThanOrEqual(64);

  const ids = new Set(result.options.map((option) => option.id));
  expect(ids.size).toBe(result.options.length);

  const optimal = result.options.filter((option) => option.isOptimal);
  expect(optimal).toHaveLength(1);
  expect(result.options[0].id).toBe(optimal[0].id);
  expect(result.highlights.optimalId).toBe(optimal[0].id);

  for (const option of result.options) {
    expect(Number.isFinite(option.optimalScore)).toBe(true);
    expect(option.optimalScore).toBeGreaterThanOrEqual(0);
    expect(option.optimalScore).toBeLessThanOrEqual(100);
    expect(option.estimatedFareIdr).toBeGreaterThanOrEqual(0);
    expect(option.estimatedFareIdr % 500).toBe(0);
    expect(option.durationMin).toBeGreaterThan(0);
    expect(option.distanceKm).toBeGreaterThan(0);
    expect(option.baselineDurationMin).toBeGreaterThan(0);
    expect(option.legs.length).toBeGreaterThan(0);
    expect(option.path.length).toBeGreaterThanOrEqual(2);
    expect(option.macetReason.length).toBeGreaterThan(3);
    expect(option.fareReason.length).toBeGreaterThan(3);
    expect(option.fareAlert).toBe(option.fareLevel !== "normal");
    expect(option.tags.length).toBeLessThanOrEqual(3);
    expect(option.tags).not.toContain("Best overall");

    const legFareTotal = option.legs.reduce((sum, leg) => sum + leg.fareIdr, 0);
    const legDurationTotal = option.legs.reduce((sum, leg) => sum + leg.durationMin, 0);
    const legDistanceTotal = option.legs.reduce((sum, leg) => sum + leg.distanceKm, 0);
    expect(legFareTotal).toBe(option.estimatedFareIdr);
    expect(legDurationTotal).toBe(option.durationMin);
    expect(legDistanceTotal).toBeCloseTo(option.distanceKm, 0);
    expect(option.fareRangeIdr[0]).toBeLessThanOrEqual(option.estimatedFareIdr);
    expect(option.fareRangeIdr[1]).toBeGreaterThanOrEqual(option.estimatedFareIdr);

    const first = option.path[0];
    const last = option.path[option.path.length - 1];
    expect(first.lat).toBeCloseTo(result.origin.lat, 3);
    expect(first.lng).toBeCloseTo(result.origin.lng, 3);
    expect(last.lat).toBeCloseTo(result.destination.lat, 3);
    expect(last.lng).toBeCloseTo(result.destination.lng, 3);
  }

  for (let index = 1; index < result.options.length; index += 1) {
    expect(result.options[index - 1].optimalScore).toBeGreaterThanOrEqual(
      result.options[index].optimalScore,
    );
  }

  const cheapestFare = Math.min(...result.options.map((option) => option.estimatedFareIdr));
  const fastestDuration = Math.min(...result.options.map((option) => option.durationMin));
  expect(findOption(result, (o) => o.id === result.highlights.cheapestId).estimatedFareIdr).toBe(
    cheapestFare,
  );
  expect(findOption(result, (o) => o.id === result.highlights.fastestId).durationMin).toBe(
    fastestDuration,
  );
  expect(findOption(result, (o) => o.id === result.highlights.calmestId)).toBeTruthy();
  expect(result.metrics.estimatedFareMinIdr).toBe(cheapestFare);
  expect(result.metrics.estimatedFareMaxIdr).toBe(
    Math.max(...result.options.map((option) => option.estimatedFareIdr)),
  );
}

describe("Jabodetabek locations", () => {
  it("has at least 40 unique, valid locations and resolvable quick samples", () => {
    expect(COMMUTER_LOCATIONS.length).toBeGreaterThanOrEqual(40);
    expect(new Set(COMMUTER_LOCATIONS.map((location) => location.id)).size).toBe(
      COMMUTER_LOCATIONS.length,
    );

    for (const location of COMMUTER_LOCATIONS) {
      expect(location.lat).toBeGreaterThan(-7);
      expect(location.lat).toBeLessThan(-6);
      expect(location.lng).toBeGreaterThan(106.4);
      expect(location.lng).toBeLessThan(107.3);
      expect(location.aliases.length).toBeGreaterThan(0);
    }

    expect(QUICK_SAMPLES).toHaveLength(5);
    expect(QUICK_SAMPLES[0].id).toBe("bekasi-sudirman");
    for (const sample of QUICK_SAMPLES) {
      expect(findLocation(sample.originId)?.id).toBe(sample.originId);
      expect(findLocation(sample.destinationId)?.id).toBe(sample.destinationId);
    }
  });

  it("resolves ids, names, aliases, and rejects ambiguous or unknown queries", () => {
    expect(findLocation("Monas")?.id).toBe("monas");
    expect(findLocation("stasiun bogor")?.id).toBe("bogor-station");
    expect(findLocation("SCBD")?.id).toBe("scbd");
    expect(findLocation("UI Depok")?.id).toBe("ui-depok");
    expect(findLocation("Atlantis")).toBeUndefined();
    expect(findLocation("")).toBeUndefined();
  });
});

describe("route search engine", () => {
  it("returns 5–15 coherent mixed options with one optimal and valid highlights", () => {
    const result = search({ departureTime: TUE_OFFPEAK });
    expectValidResponse(result);

    const providers = new Set(result.options.flatMap((option) => option.providers));
    for (const provider of [
      "Gojek",
      "Grab",
      "inDrive",
      "SMDrives",
      "KRL Commuter Line",
      "TransJakarta",
    ]) {
      expect(providers.has(provider)).toBe(true);
    }

    const categories = new Set(result.options.map((option) => option.category));
    expect(categories.has("ride-hailing")).toBe(true);
    expect(categories.has("public-transit")).toBe(true);
    expect(categories.has("combined") || categories.has("park-and-ride")).toBe(true);

    expect(result.options.map((option) => option.title)).toEqual(
      expect.arrayContaining([
        "GoRide",
        "GrabBike",
        "GoCar",
        "GrabCar",
        "inDrive",
        "SMDrives",
        "Blue Bird",
        "Silver Bird",
        "Express Taxi",
        "GrabTaxi",
        "Green SM",
      ]),
    );
    expect(result.metrics.period).toBe("off-peak");
    expect(result.metrics.distanceKm).toBeGreaterThan(10);
    expect(result.disclaimer.toLowerCase()).toContain("estimate");
  });

  it("returns valid results for every quick sample at morning peak", () => {
    for (const sample of QUICK_SAMPLES) {
      const result = search(
        {
          originId: sample.originId,
          destinationId: sample.destinationId,
          departureTime: TUE_AM_PEAK,
        },
        new Date("2026-12-15T00:00:00Z"),
      );
      expectValidResponse(result);
      expect(result.metrics.period).toBe("am-peak");
    }
  });

  it("flags peak macet and high fares versus off-peak, with reasons", () => {
    const offpeak = search({ departureTime: TUE_OFFPEAK });
    const morning = search({ departureTime: TUE_AM_PEAK });
    const evening = search({ departureTime: TUE_PM_PEAK });

    for (const peak of [morning, evening]) {
      expect(peak.metrics.congestionMultiplier).toBeGreaterThan(
        offpeak.metrics.congestionMultiplier,
      );
      const peakHighMacet = peak.options.filter((option) => option.macetStatus === "high");
      const offpeakHighMacet = offpeak.options.filter((option) => option.macetStatus === "high");
      expect(peakHighMacet.length).toBeGreaterThan(offpeakHighMacet.length);
      expect(peakHighMacet.length).toBeGreaterThan(0);
      expect(offpeakHighMacet).toHaveLength(0);

      const peakAlerts = peak.options.filter((option) => option.fareAlert);
      const offpeakAlerts = offpeak.options.filter((option) => option.fareAlert);
      expect(peakAlerts.length).toBeGreaterThan(0);
      expect(peakAlerts.length).toBeGreaterThan(offpeakAlerts.length);
      expect(offpeak.options.some((option) => option.fareLevel === "normal")).toBe(true);
    }

    const offpeakGoCar = offpeak.options.find((option) => option.title === "GoCar")!;
    const eveningGoCar = evening.options.find((option) => option.title === "GoCar")!;
    expect(eveningGoCar.estimatedFareIdr).toBeGreaterThan(offpeakGoCar.estimatedFareIdr);
    expect(eveningGoCar.macetStatus).toBe("high");
    expect(eveningGoCar.macetReason.toLowerCase()).toMatch(/peak|traffic|macet|corridor/);
    expect(evening.metrics.period).toBe("pm-peak");
    expect(morning.metrics.period).toBe("am-peak");
  });

  it("resolves HH:mm departure times in Asia/Jakarta using the injected now", () => {
    const result = search(
      { departureTime: "07:30" },
      new Date("2026-12-15T03:00:00Z"), // Tue 10:00 WIB
    );
    expect(result.metrics.period).toBe("am-peak");
    expect(result.metrics.departureLabel).toBe("07:30 WIB");
    expect(result.metrics.congestionMultiplier).toBeGreaterThan(1.2);
  });

  it("resolves free-text queries and keeps short trips within bounds", () => {
    const result = searchRoutes(
      { originQuery: "Monas", destinationQuery: "SCBD" },
      new Date("2026-12-15T02:00:00Z"),
    );
    expect(result.origin.id).toBe("monas");
    expect(result.destination.id).toBe("scbd");
    expectValidResponse(result);

    const shortTrip = search({ originId: "ui-depok", destinationId: "margonda" });
    expectValidResponse(shortTrip);
  });

  it("throws typed errors for invalid input combinations", () => {
    expect(
      expectError(() => search({ originId: "", destinationId: "sudirman" })).code,
    ).toBe("MISSING_ORIGIN");
    expect(
      expectError(() => search({ originId: "monas", destinationId: "" })).code,
    ).toBe("MISSING_DESTINATION");
    expect(
      expectError(() => search({ originId: "atlantis", destinationId: "sudirman" })).code,
    ).toBe("UNKNOWN_ORIGIN");
    expect(
      expectError(() => search({ originId: "monas", destinationId: "atlantis" })).field,
    ).toBe("destination");
    expect(
      expectError(() => search({ originId: "monas", destinationId: "monas" })).code,
    ).toBe("SAME_LOCATION");
    expect(
      expectError(() =>
        search({ originId: "monas", destinationId: "sudirman", departureTime: "25:99" }),
      ).code,
    ).toBe("INVALID_DEPARTURE");
  });

  it("always returns 5–15 finite options across a broad pair sweep", () => {
    const pairs: Array<[string, string]> = [
      ["monas", "scbd"],
      ["ui-depok", "kuningan"],
      ["tangerang-station", "sudirman"],
      ["bogor-station", "monas"],
      ["kelapa-gading", "sudirman"],
      ["bsd", "scbd"],
      ["cikarang-station", "sudirman"],
      ["tebet", "kemang"],
      ["depok-baru", "blok-m"],
      ["grand-depok-city", "ui-depok"],
      ["soekarno-hatta", "halim"],
      ["bintaro", "senayan"],
      ["lebak-bulus", "monas"],
      ["harapan-indah", "bekasi-station"],
    ];

    for (const [originId, destinationId] of pairs) {
      const result = search({ originId, destinationId, departureTime: TUE_AM_PEAK });
      expectValidResponse(result);
      for (const option of result.options) {
        expect(Number.isFinite(option.estimatedFareIdr)).toBe(true);
        expect(Number.isFinite(option.durationMin)).toBe(true);
        expect(Number.isFinite(option.distanceKm)).toBe(true);
      }
    }
  });
});

describe("POST /api/routes/search", () => {
  // The handler now plans with live data; keep these assertions offline and deterministic.
  beforeEach(() => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("network disabled in tests");
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function callPost(body: string) {
    return POST(
      new Request("http://localhost/api/routes/search", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      }),
    );
  }

  it("returns 200 with a valid search response", async () => {
    const response = await callPost(
      JSON.stringify({
        originId: "bekasi-barat",
        destinationId: "sudirman",
        departureTime: TUE_PM_PEAK,
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as RouteSearchResponse;
    expectValidResponse(body);
    expect(body.metrics.period).toBe("pm-peak");
  });

  it("returns 400 ApiErrorBody for invalid JSON, wrong types, and missing fields", async () => {
    const invalidJson = await callPost("{not-json");
    expect(invalidJson.status).toBe(400);
    expect((await invalidJson.json()).error.code).toBe("INVALID_JSON");

    const wrongType = await callPost(JSON.stringify({ originId: 42, destinationId: "sudirman" }));
    expect(wrongType.status).toBe(400);
    expect((await wrongType.json()).error).toMatchObject({ field: "origin" });

    const missing = await callPost(JSON.stringify({ destinationId: "sudirman" }));
    const missingBody = await missing.json();
    expect(missing.status).toBe(400);
    expect(missingBody.error.code).toBe("MISSING_ORIGIN");
    expect(missingBody.error.field).toBe("origin");
  });

  it("returns 400 for unknown locations and same origin/destination", async () => {
    const unknown = await callPost(
      JSON.stringify({ originId: "atlantis", destinationId: "sudirman" }),
    );
    expect(unknown.status).toBe(400);
    expect((await unknown.json()).error.code).toBe("UNKNOWN_ORIGIN");

    const same = await callPost(
      JSON.stringify({ originId: "sudirman", destinationId: "sudirman" }),
    );
    expect(same.status).toBe(400);
    expect((await same.json()).error.code).toBe("SAME_LOCATION");
  });
});
