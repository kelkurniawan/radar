import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMMUTER_LOCATIONS, QUICK_SAMPLES, findLocation } from "@/lib/engine/locations";
import { RouteSearchError, searchRoutes } from "@/lib/engine/search";
import { POST } from "@/app/api/routes/search/route";
import type { RouteOption, RouteSearchResponse } from "@/types/commute";

const TUE_AM_PEAK = "2026-12-15T07:30:00+07:00";
const TUE_OFFPEAK = "2026-12-15T11:30:00+07:00";
const TUE_PM_PEAK = "2026-12-15T17:30:00+07:00";
const SAT_PEAK_HOURS = "2026-12-19T07:30:00+07:00";
const SUN_EVENING = "2026-12-20T17:30:00+07:00";
const FIXED_NOW = new Date("2026-12-15T02:00:00Z");

const VALID_TITLES = new Set([
  "GoRide",
  "GrabBike",
  "GoCar",
  "GrabCar",
  "inDrive",
  "SMDrives",
  "KRL Commuter Line",
  "TransJakarta",
  "KRL + GoRide",
  "Park & Ride + KRL",
  "Blue Bird",
  "Silver Bird",
  "Express Taxi",
  "GrabTaxi",
  "Green SM",
]);
const VALID_CATEGORIES = new Set(["ride-hailing", "public-transit", "combined", "park-and-ride"]);
const VALID_PERIODS = new Set(["am-peak", "pm-peak", "off-peak"]);
const VALID_MACET = new Set(["low", "moderate", "high"]);
const VALID_FARE_LEVELS = new Set(["normal", "elevated", "high"]);

function search(
  originId: string,
  destinationId: string,
  departureTime?: string,
  now: Date = FIXED_NOW,
): RouteSearchResponse {
  return searchRoutes({ originId, destinationId, departureTime }, now);
}

function expectRouteError(fn: () => unknown, code: string, field?: string): void {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(RouteSearchError);
    const routeError = error as RouteSearchError;
    expect(routeError.code).toBe(code);
    if (field) expect(routeError.field).toBe(field);
    return;
  }
  throw new Error(`Expected RouteSearchError ${code}`);
}

function assertOptionCoherence(option: RouteOption, result: RouteSearchResponse): void {
  const live = Boolean(result.dataSources);
  expect(typeof option.id).toBe("string");
  expect(option.id.length).toBeGreaterThan(0);
  if (!live) expect(VALID_TITLES.has(option.title)).toBe(true);
  expect(option.title.trim().length).toBeGreaterThan(0);
  expect(VALID_CATEGORIES.has(option.category)).toBe(true);
  expect(VALID_MACET.has(option.macetStatus)).toBe(true);
  expect(VALID_FARE_LEVELS.has(option.fareLevel)).toBe(true);
  expect(option.accommodation.trim().length).toBeGreaterThan(0);
  expect(option.provider.trim().length).toBeGreaterThan(0);
  expect(option.providers.length).toBeGreaterThan(0);
  expect(option.summary.trim().length).toBeGreaterThan(0);
  expect(option.macetReason.trim().length).toBeGreaterThan(3);
  expect(option.fareReason.trim().length).toBeGreaterThan(3);

  expect(Number.isFinite(option.distanceKm)).toBe(true);
  expect(option.distanceKm).toBeGreaterThan(0);
  expect(Number.isFinite(option.durationMin)).toBe(true);
  expect(option.durationMin).toBeGreaterThan(0);
  expect(Number.isFinite(option.baselineDurationMin)).toBe(true);
  expect(option.baselineDurationMin).toBeGreaterThan(0);
  expect(Number.isFinite(option.estimatedFareIdr)).toBe(true);
  expect(option.estimatedFareIdr).toBeGreaterThanOrEqual(0);
  expect(option.estimatedFareIdr % 500).toBe(0);
  expect(Number.isFinite(option.optimalScore)).toBe(true);
  expect(option.optimalScore).toBeGreaterThanOrEqual(0);
  expect(option.optimalScore).toBeLessThanOrEqual(100);
  expect(option.fareAlert).toBe(option.fareLevel !== "normal");

  expect(option.fareRangeIdr).toHaveLength(2);
  const [lo, hi] = option.fareRangeIdr;
  expect(lo).toBeGreaterThanOrEqual(0);
  expect(lo).toBeLessThanOrEqual(option.estimatedFareIdr);
  expect(hi).toBeGreaterThanOrEqual(option.estimatedFareIdr);

  expect(option.tags.length).toBeLessThanOrEqual(3);
  expect(new Set(option.tags).size).toBe(option.tags.length);
  expect(option.tags).not.toContain("Best overall");

  expect(option.legs.length).toBeGreaterThan(0);
  for (const leg of option.legs) {
    expect(leg.id.trim().length).toBeGreaterThan(0);
    expect(leg.provider.trim().length).toBeGreaterThan(0);
    expect(leg.from.trim().length).toBeGreaterThan(0);
    expect(leg.to.trim().length).toBeGreaterThan(0);
    expect(leg.durationMin).toBeGreaterThan(0);
    expect(leg.distanceKm).toBeGreaterThanOrEqual(0);
    expect(leg.fareIdr).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(leg.durationMin)).toBe(true);
    expect(Number.isInteger(leg.fareIdr)).toBe(true);
  }
  expect(option.legs.reduce((sum, leg) => sum + leg.fareIdr, 0)).toBe(option.estimatedFareIdr);
  expect(option.legs.reduce((sum, leg) => sum + leg.durationMin, 0)).toBe(option.durationMin);
  expect(option.legs.reduce((sum, leg) => sum + leg.distanceKm, 0)).toBeCloseTo(
    option.distanceKm,
    0,
  );

  if (option.title === "TransJakarta") {
    expect(option.estimatedFareIdr).toBe(3500);
    expect(option.fareLevel).toBe("normal");
  }
  if (option.title === "KRL Commuter Line") {
    expect(option.estimatedFareIdr).toBeGreaterThanOrEqual(3000);
    expect(option.estimatedFareIdr).toBeLessThanOrEqual(7000);
    expect(option.estimatedFareIdr % 500).toBe(0);
  }

  expect(option.path.length).toBeGreaterThanOrEqual(2);
  for (const point of option.path) {
    expect(Number.isFinite(point.lat)).toBe(true);
    expect(Number.isFinite(point.lng)).toBe(true);
  }
  const first = option.path[0];
  const last = option.path[option.path.length - 1];
  expect(first.lat).toBeCloseTo(result.origin.lat, 3);
  expect(first.lng).toBeCloseTo(result.origin.lng, 3);
  expect(last.lat).toBeCloseTo(result.destination.lat, 3);
  expect(last.lng).toBeCloseTo(result.destination.lng, 3);
}

function assertResponseCoherence(result: RouteSearchResponse): void {
  const live = Boolean(result.dataSources);
  expect(result.options.length).toBeGreaterThanOrEqual(5);
  expect(result.options.length).toBeLessThanOrEqual(live ? 64 : 15);
  expect(new Set(result.options.map((option) => option.id)).size).toBe(result.options.length);

  const roadKm = result.metrics.distanceKm;
  expect(roadKm).toBeGreaterThan(0);
  if (!live) expect(result.options.length).toBe(roadKm >= 7 ? 15 : 13);

  const optimalOptions = result.options.filter((option) => option.isOptimal);
  expect(optimalOptions).toHaveLength(1);
  expect(result.options[0].isOptimal).toBe(true);
  expect(result.highlights.optimalId).toBe(result.options[0].id);

  for (const option of result.options) assertOptionCoherence(option, result);

  for (let index = 1; index < result.options.length; index += 1) {
    expect(result.options[index - 1].optimalScore).toBeGreaterThanOrEqual(
      result.options[index].optimalScore,
    );
  }

  const byId = new Map(result.options.map((option) => [option.id, option]));
  const cheapest = byId.get(result.highlights.cheapestId);
  const fastest = byId.get(result.highlights.fastestId);
  const calmest = byId.get(result.highlights.calmestId);
  expect(cheapest).toBeDefined();
  expect(fastest).toBeDefined();
  expect(calmest).toBeDefined();
  if (!cheapest || !fastest || !calmest) return;

  const minFare = Math.min(...result.options.map((option) => option.estimatedFareIdr));
  const maxFare = Math.max(...result.options.map((option) => option.estimatedFareIdr));
  const minDuration = Math.min(...result.options.map((option) => option.durationMin));
  const maxDuration = Math.max(...result.options.map((option) => option.durationMin));
  expect(cheapest.estimatedFareIdr).toBe(minFare);
  expect(fastest.durationMin).toBe(minDuration);
  expect(result.metrics.estimatedFareMinIdr).toBe(minFare);
  expect(result.metrics.estimatedFareMaxIdr).toBe(maxFare);
  expect(result.metrics.estimatedDurationMin).toBeGreaterThanOrEqual(0);
  expect(result.metrics.baselineDurationMin).toBeGreaterThan(0);

  expect(VALID_PERIODS.has(result.metrics.period)).toBe(true);
  expect(Number.isFinite(result.metrics.congestionMultiplier)).toBe(true);
  expect(result.metrics.congestionMultiplier).toBeGreaterThanOrEqual(1);
  expect(result.metrics.departureLabel).toMatch(/^\d{2}:\d{2} WIB$/);
  expect(Number.isFinite(new Date(result.metrics.departureTime).getTime())).toBe(true);
  expect(Number.isFinite(new Date(result.generatedAt).getTime())).toBe(true);
  expect(result.disclaimer.toLowerCase()).toContain("estimate");
  expect(result.origin.id).not.toBe(result.destination.id);
}

describe("hardening — exhaustive engine invariants", () => {
  it(
    "returns coherent 13/15-option responses for every ordered location pair at AM peak, PM peak, and weekend off-peak",
    () => {
      const times = [TUE_AM_PEAK, TUE_PM_PEAK, SAT_PEAK_HOURS];
      let checked = 0;

      for (const origin of COMMUTER_LOCATIONS) {
        for (const destination of COMMUTER_LOCATIONS) {
          if (origin.id === destination.id) continue;
          for (const departureTime of times) {
            const result = search(origin.id, destination.id, departureTime);
            expect(result.origin.id).toBe(origin.id);
            expect(result.destination.id).toBe(destination.id);
            assertResponseCoherence(result);
            checked += 1;
          }
        }
      }

      expect(checked).toBe(COMMUTER_LOCATIONS.length * (COMMUTER_LOCATIONS.length - 1) * times.length);
    },
    120_000,
  );

  it("is deterministic for identical inputs and fixed time", () => {
    for (const sample of QUICK_SAMPLES) {
      const first = searchRoutes(
        {
          originId: sample.originId,
          destinationId: sample.destinationId,
          departureTime: TUE_PM_PEAK,
        },
        FIXED_NOW,
      );
      const second = searchRoutes(
        {
          originId: sample.originId,
          destinationId: sample.destinationId,
          departureTime: TUE_PM_PEAK,
        },
        FIXED_NOW,
      );
      const strip = (result: RouteSearchResponse) => ({
        ...result,
        generatedAt: "fixed",
      });
      expect(strip(second)).toEqual(strip(first));
    }
  });

  it("keeps off-peak zero high-macet and zero high-fare alerts across a broad pair sweep", () => {
    const pairs: Array<[string, string]> = [
      ["monas", "scbd"],
      ["ui-depok", "kuningan"],
      ["tangerang-station", "sudirman"],
      ["bogor-station", "monas"],
      ["bekasi-barat", "sudirman"],
      ["cikarang-station", "scbd"],
      ["soekarno-hatta", "halim"],
      ["ipb-dramaga", "grand-metropolitan"],
      ["pik", "pasar-minggu"],
      ["sentul-city", "bsd"],
    ];
    for (const [originId, destinationId] of pairs) {
      for (const departureTime of [TUE_OFFPEAK, SUN_EVENING]) {
        const result = search(originId, destinationId, departureTime);
        assertResponseCoherence(result);
        expect(result.metrics.period).toBe("off-peak");
        expect(result.options.some((option) => option.macetStatus === "high")).toBe(false);
        expect(result.options.some((option) => option.fareLevel === "high")).toBe(false);
        expect(result.options.some((option) => option.fareLevel !== "normal")).toBe(false);
      }
    }
  });

  it("applies peak windows only on weekdays at exact WIB boundaries", () => {
    const periodAt = (time: string) =>
      searchRoutes(
        { originId: "bekasi-barat", destinationId: "sudirman", departureTime: time },
        FIXED_NOW,
      ).metrics.period;

    expect(periodAt("2026-12-15T06:29:00+07:00")).toBe("off-peak");
    expect(periodAt("2026-12-15T06:30:00+07:00")).toBe("am-peak");
    expect(periodAt("2026-12-15T09:30:00+07:00")).toBe("am-peak");
    expect(periodAt("2026-12-15T09:31:00+07:00")).toBe("off-peak");
    expect(periodAt("2026-12-15T15:59:00+07:00")).toBe("off-peak");
    expect(periodAt("2026-12-15T16:00:00+07:00")).toBe("pm-peak");
    expect(periodAt("2026-12-15T19:30:00+07:00")).toBe("pm-peak");
    expect(periodAt("2026-12-15T19:31:00+07:00")).toBe("off-peak");
    expect(periodAt(SAT_PEAK_HOURS)).toBe("off-peak");
    expect(periodAt(SUN_EVENING)).toBe("off-peak");
  });

  it("normalizes ISO offsets to WIB and defaults offset-less ISO times to Asia/Jakarta", () => {
    const utcMorning = searchRoutes(
      { originId: "monas", destinationId: "scbd", departureTime: "2026-12-15T00:30:00Z" },
      FIXED_NOW,
    );
    expect(utcMorning.metrics.departureLabel).toBe("07:30 WIB");
    expect(utcMorning.metrics.period).toBe("am-peak");
    expect(utcMorning.metrics.departureTime).toBe("2026-12-15T00:30:00.000Z");

    const utcEvening = searchRoutes(
      { originId: "monas", destinationId: "scbd", departureTime: "2026-12-15T10:30:00Z" },
      FIXED_NOW,
    );
    expect(utcEvening.metrics.departureLabel).toBe("17:30 WIB");
    expect(utcEvening.metrics.period).toBe("pm-peak");

    const offset = searchRoutes(
      { originId: "monas", destinationId: "scbd", departureTime: "2026-12-15T17:30:00+07:00" },
      FIXED_NOW,
    );
    const naive = searchRoutes(
      { originId: "monas", destinationId: "scbd", departureTime: "2026-12-15T17:30:00" },
      FIXED_NOW,
    );
    const spaced = searchRoutes(
      { originId: "monas", destinationId: "scbd", departureTime: "2026-12-15 17:30" },
      FIXED_NOW,
    );
    const compactOffset = searchRoutes(
      { originId: "monas", destinationId: "scbd", departureTime: "2026-12-15T17:30:00+0700" },
      FIXED_NOW,
    );
    expect(offset.metrics.departureTime).toBe("2026-12-15T10:30:00.000Z");
    expect(naive.metrics.departureTime).toBe(offset.metrics.departureTime);
    expect(spaced.metrics.departureTime).toBe(offset.metrics.departureTime);
    expect(compactOffset.metrics.departureTime).toBe(offset.metrics.departureTime);
    expect(naive.metrics.departureLabel).toBe("17:30 WIB");
    expect(naive.metrics.period).toBe("pm-peak");

    const dateOnly = searchRoutes(
      { originId: "monas", destinationId: "scbd", departureTime: "2026-12-15" },
      FIXED_NOW,
    );
    expect(dateOnly.metrics.departureLabel).toBe("00:00 WIB");
    expect(dateOnly.metrics.departureTime).toBe("2026-12-14T17:00:00.000Z");
    expect(dateOnly.metrics.period).toBe("off-peak");

    const milliseconds = searchRoutes(
      { originId: "monas", destinationId: "scbd", departureTime: "2024-02-29T07:30:00.123+07:00" },
      FIXED_NOW,
    );
    expect(milliseconds.metrics.departureLabel).toBe("07:30 WIB");
    expect(milliseconds.metrics.period).toBe("am-peak");
  });

  it("rejects malformed or impossible departure times instead of rolling them over", () => {
    const invalidTimes = [
      "25:00",
      "12:60",
      "7:3",
      "07:30:00",
      "abc",
      "2026-02-30",
      "2026-02-29",
      "2026-13-01T07:00:00+07:00",
      "2026-12-15T24:00:00+07:00",
      "2026-12-15T07:60:00+07:00",
      "2026-12-15T07:30:60+07:00",
      "2026-12-15T07:30:00+25:00",
      "2026-12-15T07:30:00+14:01",
      "2026-12-15abc",
      "2026-12-15T07:30:00+07:00junk",
      "2026-00-10T07:00:00+07:00",
      "2026-12-00T07:00:00+07:00",
    ];
    for (const departureTime of invalidTimes) {
      expectRouteError(
        () => searchRoutes({ originId: "monas", destinationId: "scbd", departureTime }, FIXED_NOW),
        "INVALID_DEPARTURE",
        "departureTime",
      );
    }
  });

  it("handles HH:mm departure times across WIB day boundaries", () => {
    const lateNight = searchRoutes(
      { originId: "monas", destinationId: "scbd", departureTime: "00:15" },
      new Date("2026-12-15T16:50:00Z"), // Wed 23:50 WIB
    );
    expect(lateNight.metrics.departureLabel).toBe("00:15 WIB");
    expect(lateNight.metrics.period).toBe("off-peak");
    expect(lateNight.metrics.departureTime).toBe("2026-12-14T17:15:00.000Z");

    const earlyMorning = searchRoutes(
      { originId: "monas", destinationId: "scbd", departureTime: "6:30" },
      FIXED_NOW,
    );
    expect(earlyMorning.metrics.departureLabel).toBe("06:30 WIB");
    expect(earlyMorning.metrics.departureTime).toBe("2026-12-14T23:30:00.000Z");
    expect(earlyMorning.metrics.period).toBe("am-peak");
  });

  it("never guesses on ambiguous region or shared-alias free-text queries", () => {
    for (const location of COMMUTER_LOCATIONS) {
      expect(findLocation(location.id)?.id, location.id).toBe(location.id);
      expect(findLocation(location.name)?.id, location.name).toBe(location.id);
    }

    for (const ambiguous of [
      "Jakarta",
      "Bekasi",
      "Depok",
      "Bogor",
      "Tangerang",
      "Kampung Melayu",
      "Kota Tangerang",
    ]) {
      expect(findLocation(ambiguous), ambiguous).toBeUndefined();
      const role = "origin";
      expectRouteError(
        () => searchRoutes({ originQuery: ambiguous, destinationId: "sudirman" }, FIXED_NOW),
        "UNKNOWN_ORIGIN",
        role,
      );
    }

    expect(findLocation("Monas")?.id).toBe("monas");
    expect(findLocation("Kota Tua")?.id).toBe("kota-tua");
    expect(findLocation("Jakarta Kota")?.id).toBe("kota-tua");
    expect(findLocation("Stasiun Bogor")?.id).toBe("bogor-station");
    expect(findLocation("Kota Bekasi")?.id).toBe("bekasi-station");
    expect(findLocation("Bogor Station")?.id).toBe("bogor-station");
    expect(findLocation("Tangerang Selatan")?.id).toBe("bsd");
  });
});

describe("hardening — API input matrix", () => {
  // The handler now plans with live data; keep these assertions offline and deterministic.
  beforeEach(() => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("network disabled in tests");
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function post(body: string) {
    return POST(
      new Request("http://localhost/api/routes/search", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      }),
    );
  }

  async function expectErrorResponse(
    body: string,
    status: number,
    code: string,
    field?: string,
  ) {
    const response = await post(body);
    expect(response.status).toBe(status);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const payload = (await response.json()) as {
      error?: { code?: string; message?: string; field?: string };
    };
    expect(payload.error?.code).toBe(code);
    expect(typeof payload.error?.message).toBe("string");
    if (field) expect(payload.error?.field).toBe(field);
    return payload;
  }

  it("rejects non-object JSON bodies and malformed JSON", async () => {
    await expectErrorResponse("{not-json", 400, "INVALID_JSON", "request");
    await expectErrorResponse("", 400, "INVALID_JSON", "request");
    await expectErrorResponse("null", 400, "INVALID_REQUEST", "request");
    await expectErrorResponse("[]", 400, "INVALID_REQUEST", "request");
    await expectErrorResponse('"monas"', 400, "INVALID_REQUEST", "request");
    await expectErrorResponse("42", 400, "INVALID_REQUEST", "request");
    await expectErrorResponse("true", 400, "INVALID_REQUEST", "request");
  });

  it("rejects missing, wrong-type, and overlong fields with the right field mapping", async () => {
    await expectErrorResponse("{}", 400, "MISSING_ORIGIN", "origin");
    await expectErrorResponse(
      JSON.stringify({ originId: "   ", destinationId: "sudirman" }),
      400,
      "MISSING_ORIGIN",
      "origin",
    );
    await expectErrorResponse(
      JSON.stringify({ originQuery: "   ", destinationQuery: "   " }),
      400,
      "MISSING_ORIGIN",
      "origin",
    );
    await expectErrorResponse(
      JSON.stringify({ originId: "monas" }),
      400,
      "MISSING_DESTINATION",
      "destination",
    );
    await expectErrorResponse(
      JSON.stringify({ originId: 42, destinationId: "sudirman" }),
      400,
      "INVALID_REQUEST",
      "origin",
    );
    await expectErrorResponse(
      JSON.stringify({ originId: "monas", destinationQuery: ["scbd"] }),
      400,
      "INVALID_REQUEST",
      "destination",
    );
    await expectErrorResponse(
      JSON.stringify({ originId: "monas", destinationId: "scbd", departureTime: 1730 }),
      400,
      "INVALID_REQUEST",
      "departureTime",
    );
    await expectErrorResponse(
      JSON.stringify({ originQuery: true, destinationId: "scbd" }),
      400,
      "INVALID_REQUEST",
      "origin",
    );

    const tooLong = "a".repeat(161);
    await expectErrorResponse(
      JSON.stringify({ originQuery: tooLong, destinationQuery: "scbd" }),
      400,
      "INVALID_REQUEST",
      "origin",
    );
    await expectErrorResponse(
      JSON.stringify({ originQuery: "monas", destinationQuery: tooLong }),
      400,
      "INVALID_REQUEST",
      "destination",
    );
    await expectErrorResponse(
      JSON.stringify({ originId: "monas", destinationId: "scbd", departureTime: tooLong }),
      400,
      "INVALID_REQUEST",
      "departureTime",
    );

    const maxLength = "a".repeat(160);
    await expectErrorResponse(
      JSON.stringify({ originQuery: maxLength, destinationQuery: "scbd" }),
      400,
      "UNKNOWN_ORIGIN",
      "origin",
    );
  });

  it("rejects same locations, unknown locations, and invalid departures", async () => {
    await expectErrorResponse(
      JSON.stringify({ originId: "monas", destinationId: "monas" }),
      400,
      "SAME_LOCATION",
      "destination",
    );
    await expectErrorResponse(
      JSON.stringify({ originQuery: "Monas", destinationQuery: "monas" }),
      400,
      "SAME_LOCATION",
      "destination",
    );
    await expectErrorResponse(
      JSON.stringify({ originId: "monas", destinationId: "atlantis" }),
      400,
      "UNKNOWN_DESTINATION",
      "destination",
    );
    await expectErrorResponse(
      JSON.stringify({ originId: "monas", destinationId: "scbd", departureTime: "2026-02-30" }),
      400,
      "INVALID_DEPARTURE",
      "departureTime",
    );
  });

  it("accepts valid trimmed requests, ignores unknown keys, and never echoes raw input in errors", async () => {
    const ok = await post(
      JSON.stringify({
        originId: "  monas  ",
        destinationId: "scbd",
        departureTime: " 07:30 ",
        extra: "<script>alert(1)</script>",
      }),
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("no-store");
    const body = (await ok.json()) as RouteSearchResponse;
    expect(body.origin.id).toBe("monas");
    expect(body.destination.id).toBe("scbd");
    const weekdayWib = new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      timeZone: "Asia/Jakarta",
    }).format(new Date());
    const isWeekendWib = weekdayWib === "Sat" || weekdayWib === "Sun";
    expect(body.metrics.period).toBe(isWeekendWib ? "off-peak" : "am-peak");
    expect(body.metrics.departureLabel).toBe("07:30 WIB");
    assertResponseCoherence(body);

    const injection = "<img src=x onerror=alert(1)>";
    const errorPayload = await expectErrorResponse(
      JSON.stringify({ originQuery: injection, destinationId: "scbd" }),
      400,
      "UNKNOWN_ORIGIN",
      "origin",
    );
    expect(JSON.stringify(errorPayload)).not.toContain(injection);
  });
});
