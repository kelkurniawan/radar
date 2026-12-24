import { NextResponse } from "next/server";
import { getFleetLineDetail, type RawScheduleSnapshot } from "@/lib/softmap/network";
import scheduleFleet from "@/lib/transit/schedule-fleet.json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FLEET_SNAPSHOT = scheduleFleet as unknown as RawScheduleSnapshot;
const LINE_CACHE = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=3600";
const NO_STORE = "no-store";

/** Full path and stops for one fleet line, loaded only when the user selects it. */
export async function GET(request: Request): Promise<Response> {
  const id = new URL(request.url).searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ error: "INVALID_REQUEST" }, { status: 400, headers: { "Cache-Control": NO_STORE } });
  }
  const line = getFleetLineDetail(FLEET_SNAPSHOT, id);
  if (!line) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404, headers: { "Cache-Control": NO_STORE } });
  }
  return NextResponse.json({ line }, { headers: { "Cache-Control": LINE_CACHE } });
}
