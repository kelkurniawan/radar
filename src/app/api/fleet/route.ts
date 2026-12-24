import { NextResponse } from "next/server";
import { getFleetStates, type RawScheduleSnapshot } from "@/lib/softmap/network";
import scheduleFleet from "@/lib/transit/schedule-fleet.json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FLEET_SNAPSHOT = scheduleFleet as unknown as RawScheduleSnapshot;
const FLEET_CACHE = "public, max-age=60, s-maxage=3600, stale-while-revalidate=600";

/** Complete scheduled fleet for the Armada tab, computed on the server instead of shipping the 2 MB dataset. */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const atRaw = Number(url.searchParams.get("at"));
  const requestedMs = Number.isFinite(atRaw) && atRaw > 0 ? atRaw : Date.now();
  const nowMs = Math.floor(requestedMs / 60_000) * 60_000;
  const lines = getFleetStates(FLEET_SNAPSHOT, nowMs);
  return NextResponse.json(
    { lines, generatedAt: new Date(nowMs).toISOString() },
    { headers: { "Cache-Control": FLEET_CACHE } },
  );
}
