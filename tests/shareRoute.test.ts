import { describe, expect, it } from "vitest";
import {
  buildRouteShareParams,
  buildRouteSharePath,
  routeSearchFromParams,
} from "@/lib/routes/share";
import type { CommuterLocation, RouteSearchResponse } from "@/types/commute";

const CURATED_ORIGIN: CommuterLocation = {
  id: "monas",
  name: "Monas",
  area: "Jakarta Pusat",
  region: "Jakarta",
  category: "landmark",
  lat: -6.1754,
  lng: 106.8272,
  aliases: [],
  description: "Monumen Nasional",
  source: "curated",
};

const LIVE_DESTINATION: CommuterLocation = {
  id: "geo:n12345",
  name: "Stasiun Pondok Gede",
  area: "Pondok Gede",
  province: "Jawa Barat",
  region: "Bekasi",
  category: "transit",
  lat: -6.2825,
  lng: 106.9125,
  aliases: [],
  description: "Jalan Raya Pondok Gede",
  source: "osm",
};

function sharedResult(
  origin: CommuterLocation,
  destination: CommuterLocation,
): Pick<RouteSearchResponse, "origin" | "destination" | "metrics"> {
  return {
    origin,
    destination,
    metrics: {
      distanceKm: 8.4,
      baselineDurationMin: 30,
      estimatedDurationMin: 34,
      estimatedFareMinIdr: 15_000,
      estimatedFareMaxIdr: 28_000,
      departureTime: "2026-12-26T00:30:00.000Z",
      departureLabel: "07:30 WIB",
      period: "am-peak",
      congestionMultiplier: 1.1,
    },
  };
}

describe("shared route URLs", () => {
  it("round-trips curated ids, live coordinates, time, and selected option", () => {
    const result = sharedResult(CURATED_ORIGIN, LIVE_DESTINATION);
    const params = buildRouteShareParams(result, "ride-motor");
    expect(params.get("from")).toBe("monas");
    expect(params.get("to")).toBe("-6.282500,106.912500");
    expect(params.get("destinationName")).toBe("Stasiun Pondok Gede");
    expect(params.get("destinationId")).toBe("geo:n12345");
    expect(params.get("destinationArea")).toBe("Pondok Gede");
    expect(params.get("destinationProvince")).toBe("Jawa Barat");
    expect(params.get("destinationCategory")).toBe("transit");
    expect(params.get("time")).toBe("2026-12-26T00:30:00.000Z");
    expect(params.get("route")).toBe("ride-motor");

    const parsed = routeSearchFromParams(new URLSearchParams(params.toString()));
    expect(parsed).toEqual({
      request: {
        originId: "monas",
        destinationPlace: {
          id: "geo:n12345",
          name: "Stasiun Pondok Gede",
          area: "Pondok Gede",
          region: "Bekasi",
          province: "Jawa Barat",
          category: "transit",
          description: "Jalan Raya Pondok Gede",
          lat: -6.2825,
          lng: 106.9125,
        },
        departureTime: "2026-12-26T00:30:00.000Z",
      },
      routeId: "ride-motor",
    });
  });

  it("builds a readable path for curated destinations", () => {
    const result = sharedResult(LIVE_DESTINATION, CURATED_ORIGIN);
    const path = buildRouteSharePath(result, "transit-1");
    expect(path.startsWith("/routes?")).toBe(true);
    const parsed = routeSearchFromParams(new URLSearchParams(path.split("?")[1]));
    expect(parsed?.request.originPlace?.name).toBe("Stasiun Pondok Gede");
    expect(parsed?.request.originPlace?.lat).toBe(-6.2825);
    expect(parsed?.request.destinationId).toBe("monas");
    expect(parsed?.routeId).toBe("transit-1");
  });

  it("ignores guide URLs and rejects malformed shared params", () => {
    expect(routeSearchFromParams(new URLSearchParams("to=monas"))).toBeNull();
    expect(routeSearchFromParams(new URLSearchParams("from=monas"))).toBeNull();
    expect(
      routeSearchFromParams(new URLSearchParams("from=-6.2,106.8&to=monas")),
    ).toBeNull();
    expect(
      routeSearchFromParams(
        new URLSearchParams("from=-6.2,106.8&originName=Test&to=sudirman"),
      ),
    ).toMatchObject({
      request: {
        originPlace: { name: "Test", lat: -6.2, lng: 106.8 },
        destinationId: "sudirman",
      },
    });
    expect(
      routeSearchFromParams(
        new URLSearchParams(`from=${"a".repeat(161)}&to=monas`),
      ),
    ).toBeNull();
  });

  it("omits optional fields when they are absent", () => {
    const result = sharedResult(CURATED_ORIGIN, {
      ...CURATED_ORIGIN,
      id: "scbd",
      name: "SCBD",
    });
    result.metrics = { ...result.metrics, departureTime: "" };
    const params = buildRouteShareParams(result);
    expect(params.get("time")).toBeNull();
    expect(params.get("route")).toBeNull();
    expect(routeSearchFromParams(params)).toEqual({
      request: { originId: "monas", destinationId: "scbd" },
    });
  });
});
