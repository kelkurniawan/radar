import { describe, expect, it } from "vitest";
import type { WazeJam, WazeTrafficResponse } from "@/types/traffic";
import {
  ESTIMATE_SOURCE_LABEL,
  TRAFFIC_COLORS,
  WAZE_CHECKING_LABEL,
  WAZE_ERROR_LABEL,
  WAZE_JAM_COLORS,
  WAZE_NOT_ACTIVE_LABEL,
  WAZE_SOURCE_LABEL,
  WAZE_STALE_LABEL,
  parseWazeTrafficResponse,
  trafficLegendRows,
  wazeJamCollection,
  wazeJamColor,
  wazeJamLevel,
  wazeLegendLabel,
} from "@/lib/softmap/network";

function jam(overrides: Partial<WazeJam> = {}): WazeJam {
  return {
    id: "jam-1",
    level: 3,
    street: "Jl. Jend. Sudirman",
    city: "Jakarta Pusat",
    delaySec: 240,
    speedKmh: 11,
    line: [
      [106.802, -6.225],
      [106.808, -6.217],
      [106.817, -6.206],
    ],
    ...overrides,
  };
}

function response(overrides: Partial<WazeTrafficResponse> = {}): WazeTrafficResponse {
  return {
    status: "active",
    configured: true,
    fetchedAt: "2026-12-16T08:00:00.000Z",
    message: "Feed Waze aktif",
    jams: [jam()],
    ...overrides,
  };
}

describe("Pass 9 — Waze jam level to colour", () => {
  it("maps Waze levels 1–5 onto the agreed colour scale", () => {
    expect([...WAZE_JAM_COLORS]).toEqual(["#F6C445", "#F59E2B", "#F26B3A", "#E0312D", "#A3151A"]);
    expect(wazeJamColor(1)).toBe("#F6C445");
    expect(wazeJamColor(2)).toBe("#F59E2B");
    expect(wazeJamColor(3)).toBe("#F26B3A");
    expect(wazeJamColor(4)).toBe("#E0312D");
    expect(wazeJamColor(5)).toBe("#A3151A");
  });

  it("treats level 0 as level 1 and clamps everything outside 1–5", () => {
    expect(wazeJamLevel(0)).toBe(1);
    expect(wazeJamColor(0)).toBe("#F6C445");
    expect(wazeJamLevel(-4)).toBe(1);
    expect(wazeJamLevel(9)).toBe(5);
    expect(wazeJamColor(9)).toBe("#A3151A");
    expect(wazeJamLevel(2.4)).toBe(2);
    expect(wazeJamLevel(2.6)).toBe(3);
    expect(wazeJamLevel(Number.NaN)).toBe(1);
    expect(wazeJamColor(Number.POSITIVE_INFINITY)).toBe("#F6C445");
  });
});

describe("Pass 9 — Waze jams to GeoJSON", () => {
  it("converts jam polylines into line features carrying level, colour, and street metadata", () => {
    const collection = wazeJamCollection([jam(), jam({ id: "jam-2", level: 5, street: null, city: null })]);

    expect(collection.type).toBe("FeatureCollection");
    expect(collection.features).toHaveLength(2);
    const [first, second] = collection.features;
    expect(first.geometry.type).toBe("LineString");
    expect(first.geometry.coordinates).toEqual([
      [106.802, -6.225],
      [106.808, -6.217],
      [106.817, -6.206],
    ]);
    expect(first.properties).toEqual({
      id: "jam-1",
      color: "#F26B3A",
      level: 3,
      street: "Jl. Jend. Sudirman",
      city: "Jakarta Pusat",
      delaySec: 240,
      speedKmh: 11,
    });
    expect(second.properties.color).toBe("#A3151A");
    expect(second.properties.street).toBeNull();
  });

  it("drops jams that cannot be drawn and keeps [lng, lat] ordering", () => {
    const collection = wazeJamCollection([
      jam({ id: "ok", line: [[106.8, -6.2], [106.81, -6.21]] }),
      jam({ id: "single-point", line: [[106.8, -6.2]] }),
      jam({ id: "empty", line: [] }),
      jam({
        id: "broken",
        line: [[106.8, -6.2], ["x", -6.2], [Number.NaN, -6.2], [106.82, -6.22]] as unknown as WazeJam["line"],
      }),
      jam({ id: "not-an-array", line: "nope" as unknown as WazeJam["line"] }),
    ]);

    expect(collection.features.map((feature) => feature.properties.id)).toEqual(["ok", "broken"]);
    expect(collection.features[1].geometry.coordinates).toEqual([
      [106.8, -6.2],
      [106.82, -6.22],
    ]);
  });

  it("returns an empty collection for no jams", () => {
    expect(wazeJamCollection([])).toEqual({ type: "FeatureCollection", features: [] });
  });
});

describe("Pass 9 — Waze feed payload normalisation", () => {
  it("keeps jams for an active, configured feed", () => {
    const parsed = parseWazeTrafficResponse(response());
    expect(parsed?.status).toBe("active");
    expect(parsed?.configured).toBe(true);
    expect(parsed?.jams).toHaveLength(1);
    expect(parsed?.jams[0].line).toHaveLength(3);
  });

  it("never keeps jam lines for a feed that is not active", () => {
    expect(parseWazeTrafficResponse(response({ status: "not-configured" }))?.jams).toEqual([]);
    expect(parseWazeTrafficResponse(response({ status: "error" }))?.jams).toEqual([]);
    expect(parseWazeTrafficResponse(response({ status: "active", configured: false }))?.status).toBe(
      "not-configured",
    );
    expect(parseWazeTrafficResponse(response({ status: "active", configured: false }))?.jams).toEqual([]);
  });

  it("rejects payloads that do not match the contract", () => {
    expect(parseWazeTrafficResponse(null)).toBeNull();
    expect(parseWazeTrafficResponse("waze")).toBeNull();
    expect(parseWazeTrafficResponse([])).toBeNull();
    expect(parseWazeTrafficResponse({ configured: true, jams: [] })).toBeNull();
    expect(parseWazeTrafficResponse({ status: "live", configured: true, jams: [] })).toBeNull();
  });

  it("sanitises malformed jam entries instead of throwing", () => {
    const parsed = parseWazeTrafficResponse({
      status: "active",
      configured: true,
      fetchedAt: 12345,
      message: null,
      jams: [
        null,
        { id: "", level: "high", line: [[106.8, -6.2], [106.81, -6.21]] },
        { id: "short", level: 4, line: [[106.8, -6.2]] },
      ],
    });
    expect(parsed?.fetchedAt).toBeNull();
    expect(parsed?.message).toBe("");
    expect(parsed?.jams).toHaveLength(1);
    expect(parsed?.jams[0]).toEqual({
      id: "waze-jam-1",
      level: 0,
      street: null,
      city: null,
      delaySec: null,
      speedKmh: null,
      line: [
        [106.8, -6.2],
        [106.81, -6.21],
      ],
    });
    expect(wazeJamCollection(parsed?.jams ?? []).features[0].properties.color).toBe("#F6C445");
  });
});

describe("Pass 9 — honest traffic source labels", () => {
  it("names the live Waze feed only while the feed is active and fresh", () => {
    expect(wazeLegendLabel({ response: response(), failed: false })).toBe(WAZE_SOURCE_LABEL);
    expect(WAZE_SOURCE_LABEL).toBe("Kemacetan Waze · feed Waze for Cities");
  });

  it("never implies live Waze data when the feed is missing, erroring, or stale", () => {
    expect(wazeLegendLabel({ response: null, failed: false })).toBe(WAZE_CHECKING_LABEL);
    expect(wazeLegendLabel({ response: null, failed: true })).toBe(WAZE_ERROR_LABEL);
    expect(wazeLegendLabel({ response: response({ status: "not-configured" }), failed: false })).toBe(
      WAZE_NOT_ACTIVE_LABEL,
    );
    expect(wazeLegendLabel({ response: response({ status: "error" }), failed: false })).toBe(WAZE_ERROR_LABEL);
    expect(wazeLegendLabel({ response: response(), failed: true })).toBe(WAZE_STALE_LABEL);
    for (const label of [WAZE_CHECKING_LABEL, WAZE_ERROR_LABEL, WAZE_NOT_ACTIVE_LABEL, WAZE_STALE_LABEL]) {
      expect(label).not.toContain("feed Waze for Cities");
    }
  });

  it("always labels the corridor layer as a RuteKita estimate and never as live", () => {
    for (const input of [
      { response: null, failed: false },
      { response: null, failed: true },
      { response: response(), failed: false },
      { response: response(), failed: true },
      { response: response({ status: "not-configured" }), failed: false },
      { response: response({ status: "error" }), failed: false },
    ]) {
      const rows = trafficLegendRows(input);
      expect(rows).toHaveLength(2);
      const [waze, estimate] = rows;
      expect(estimate.key).toBe("estimate");
      expect(estimate.label).toBe(ESTIMATE_SOURCE_LABEL);
      expect(estimate.label).toBe("Estimasi kemacetan RuteKita · bukan sensor");
      expect(estimate.live).toBe(false);
      expect(estimate.colors).toEqual([TRAFFIC_COLORS.low, TRAFFIC_COLORS.medium, TRAFFIC_COLORS.high]);
      expect(waze.key).toBe("waze");
      expect(waze.live).toBe(input.response?.status === "active" && !input.failed);
      expect(waze.colors.length).toBe(input.response?.status === "active" ? 5 : 0);
    }
  });
});
