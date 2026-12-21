import { describe, expect, it } from "vitest";
import { distanceKm, formatDistanceKm, nearestKm } from "@/lib/geo/distance";

const MONAS = { lat: -6.175392, lng: 106.827153 };
const BUNDARAN_HI = { lat: -6.1944, lng: 106.8229 };

describe("geo distance", () => {
  it("computes great-circle kilometres", () => {
    const km = distanceKm(MONAS, BUNDARAN_HI);
    expect(km).toBeGreaterThan(2);
    expect(km).toBeLessThan(3);
  });

  it("takes the nearest origin and returns null for an empty list", () => {
    const far = { lat: -6.9, lng: 107.6 };
    expect(nearestKm(MONAS, [far, BUNDARAN_HI])).toBeCloseTo(distanceKm(MONAS, BUNDARAN_HI), 5);
    expect(nearestKm(MONAS, [])).toBeNull();
  });

  it("formats Indonesian distances", () => {
    expect(formatDistanceKm(0.82)).toBe("800 m");
    expect(formatDistanceKm(1.84)).toBe("1,8 km");
  });
});
