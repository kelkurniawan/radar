import { NextResponse } from "next/server";
import type { SoftmapNetworkPayload } from "@/lib/softmap/network";
import { TRANSIT_LINES, TRANSIT_SCHEDULE_META, getVehicleSnapshots } from "@/lib/softmap/schedule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NETWORK_CACHE = "public, max-age=60, s-maxage=300, stale-while-revalidate=600";

/** Transit lines plus scheduled vehicle positions for one minute, cached at the edge. */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const atRaw = Number(params.get("at"));
  const requestedMs = Number.isFinite(atRaw) && atRaw > 0 ? atRaw : Date.now();
  const nowMs = Math.floor(requestedMs / 60_000) * 60_000;
  const at = new Date(nowMs).toISOString();
  if (params.get("compact") === "1") {
    return NextResponse.json(
      { at, vehicles: getVehicleSnapshots(nowMs) },
      { headers: { "Cache-Control": NETWORK_CACHE } },
    );
  }
  const payload: SoftmapNetworkPayload = {
    at,
    lines: [...TRANSIT_LINES],
    vehicles: getVehicleSnapshots(nowMs),
    meta: {
      generatedAt: TRANSIT_SCHEDULE_META.generatedAt,
      note: TRANSIT_SCHEDULE_META.note,
      sourceCount: TRANSIT_SCHEDULE_META.sources.length,
    },
  };
  return NextResponse.json(payload, { headers: { "Cache-Control": NETWORK_CACHE } });
}
