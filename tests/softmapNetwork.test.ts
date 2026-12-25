import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/softmap/network/route";
import { getVehicleSnapshots, TRANSIT_LINES } from "@/lib/softmap/schedule";
import type { SoftmapNetworkPayload } from "@/lib/softmap/network";

const WEDNESDAY_1500_WIB = Date.UTC(2026, 11, 16, 8, 0);

describe("GET /api/softmap/network", () => {
  it("serves lines, per-minute vehicles, and schedule meta with CDN caching", async () => {
    const response = await GET(
      new Request(`http://localhost/api/softmap/network?at=${WEDNESDAY_1500_WIB + 12_345}`),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(
      "public, max-age=60, s-maxage=300, stale-while-revalidate=600",
    );

    const body = (await response.json()) as SoftmapNetworkPayload;
    expect(body.at).toBe(new Date(WEDNESDAY_1500_WIB).toISOString());
    expect(body.lines).toEqual(TRANSIT_LINES);
    expect(body.vehicles).toEqual(getVehicleSnapshots(WEDNESDAY_1500_WIB));
    expect(body.vehicles.length).toBeGreaterThan(0);
    expect(body.meta.sourceCount).toBeGreaterThan(0);
    expect(body.meta.generatedAt.length).toBeGreaterThan(0);

    const lineIds = new Set(body.lines.map((line) => line.id));
    for (const vehicle of body.vehicles) {
      expect(lineIds.has(vehicle.lineId)).toBe(true);
    }
  });

  it("falls back to the current minute when at is missing or invalid", async () => {
    const response = await GET(new Request("http://localhost/api/softmap/network?at=nope"));
    const body = (await response.json()) as SoftmapNetworkPayload;
    const at = Date.parse(body.at);
    expect(Number.isFinite(at)).toBe(true);
    expect(at % 60_000).toBe(0);
  });

  it("serves a compact per-minute payload with vehicles only", async () => {
    const response = await GET(
      new Request(`http://localhost/api/softmap/network?compact=1&at=${WEDNESDAY_1500_WIB}`),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      at: string;
      vehicles: unknown[];
      lines?: unknown;
      meta?: unknown;
    };
    expect(body.at).toBe(new Date(WEDNESDAY_1500_WIB).toISOString());
    expect(body.vehicles).toEqual(getVehicleSnapshots(WEDNESDAY_1500_WIB));
    expect(body.lines).toBeUndefined();
    expect(body.meta).toBeUndefined();
  });
});
