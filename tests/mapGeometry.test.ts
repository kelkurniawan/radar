import { describe, expect, it } from "vitest";
import type { LatLng } from "@/types/commute";
import {
  computeFitPadding,
  distanceToPathMeters,
  groupRouteOptions,
  metersBetween,
  pathsNearlyIdentical,
  pointAtFraction,
  resolveBadgePositions,
  type RouteGroup,
} from "@/components/map/mapGeometry";

interface Option {
  id: string;
  path: LatLng[];
}

const ORIGIN: LatLng = { lat: -6.2, lng: 106.8 };
const DESTINATION: LatLng = { lat: -6.3, lng: 106.9 };

function straight(from: LatLng, to: LatLng, steps = 10): LatLng[] {
  return Array.from({ length: steps + 1 }, (_, index) => ({
    lat: from.lat + ((to.lat - from.lat) * index) / steps,
    lng: from.lng + ((to.lng - from.lng) * index) / steps,
  }));
}

function shifted(path: readonly LatLng[], dLat: number, dLng: number): LatLng[] {
  return path.map((point) => ({ lat: point.lat + dLat, lng: point.lng + dLng }));
}

const BASE = straight(ORIGIN, DESTINATION);
const NEAR = shifted(BASE, 0.0003, 0.0003);
const DETOUR: LatLng[] = [
  ORIGIN,
  { lat: -6.45, lng: 106.85 },
  { lat: -6.5, lng: 106.88 },
  DESTINATION,
];

describe("route shadow grouping", () => {
  it("treats paths whose points stay within ~60 m as the same shadow", () => {
    expect(metersBetween(BASE[3], NEAR[3])).toBeLessThan(60);
    expect(pathsNearlyIdentical(BASE, NEAR)).toBe(true);
  });

  it("keeps genuinely different routes apart", () => {
    expect(pathsNearlyIdentical(BASE, DETOUR)).toBe(false);
  });

  it("groups near-identical options in the original order", () => {
    const options: Option[] = [
      { id: "a", path: BASE },
      { id: "b", path: DETOUR },
      { id: "c", path: NEAR },
    ];
    const groups: RouteGroup<Option>[] = groupRouteOptions(options);
    expect(groups.map((group) => group.id)).toEqual(["a", "b"]);
    expect(groups[0].members.map((option) => option.id)).toEqual(["a", "c"]);
    expect(groups[1].members.map((option) => option.id)).toEqual(["b"]);
  });

  it("returns no groups for an empty option list and keeps unusable paths separate", () => {
    expect(groupRouteOptions([])).toEqual([]);
    const groups = groupRouteOptions([
      { id: "empty", path: [] },
      { id: "single", path: [ORIGIN] },
    ]);
    expect(groups.map((group) => group.id)).toEqual(["empty", "single"]);
  });

  it("honours a custom tolerance", () => {
    expect(groupRouteOptions([{ id: "a", path: BASE }, { id: "b", path: NEAR }], 10)).toHaveLength(2);
    expect(groupRouteOptions([{ id: "a", path: BASE }, { id: "b", path: NEAR }], 120)).toHaveLength(1);
  });
});

describe("path helpers", () => {
  it("measures the distance from a point to the nearest segment", () => {
    const path = [ORIGIN, DESTINATION];
    expect(distanceToPathMeters(ORIGIN, path)).toBe(0);
    const off = { lat: ORIGIN.lat + 0.001, lng: ORIGIN.lng };
    expect(distanceToPathMeters(off, path)).toBeGreaterThan(100);
    expect(distanceToPathMeters(off, path)).toBeLessThan(120);
  });

  it("returns the point at a fraction of the path length", () => {
    const middle = pointAtFraction([ORIGIN, DESTINATION], 0.5);
    expect(middle?.lat).toBeCloseTo(-6.25, 6);
    expect(middle?.lng).toBeCloseTo(106.85, 6);
    expect(pointAtFraction([], 0.5)).toBeNull();
    expect(pointAtFraction([ORIGIN], 0.5)).toEqual(ORIGIN);
  });
});

describe("badge placement", () => {
  const size = { width: 100, height: 28 };

  it("keeps badges off the endpoint markers and off each other", () => {
    const placed = resolveBadgePositions(
      [
        { id: "one", positions: [{ x: 0, y: 0 }, { x: 150, y: 0 }] },
        { id: "two", positions: [{ x: 150, y: 0 }, { x: 300, y: 0 }] },
      ],
      [{ x: 0, y: 0 }],
      size,
    );
    expect(placed).toEqual([
      { id: "one", x: 150, y: 0 },
      { id: "two", x: 300, y: 0 },
    ]);
  });

  it("nudges a badge downward when every candidate is taken", () => {
    const placed = resolveBadgePositions(
      [
        { id: "one", positions: [{ x: 0, y: 0 }] },
        { id: "two", positions: [{ x: 0, y: 0 }] },
      ],
      [],
      size,
    );
    expect(placed[0]).toEqual({ id: "one", x: 0, y: 0 });
    expect(placed[1].y).toBeGreaterThanOrEqual(size.height);
  });

  it("skips candidates without positions", () => {
    expect(resolveBadgePositions([{ id: "none", positions: [] }], [], size)).toEqual([]);
  });
});

describe("fit padding", () => {
  it("uses the compact padding below 640 px and the full padding above", () => {
    const compact = computeFitPadding(390, 300);
    const full = computeFitPadding(900, 600);
    expect(compact.bottom).toBeLessThan(full.bottom);
    expect(compact.left).toBeLessThan(full.left);
    expect(compact.top).toBeGreaterThan(0);
  });

  it("never lets the padding swallow a short map", () => {
    const tiny = computeFitPadding(390, 200);
    expect(tiny.top + tiny.bottom).toBeLessThan(200);
  });
});
