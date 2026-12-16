import { jsonResponse } from "@/lib/server/http";
import { getWazeTraffic } from "@/lib/server/wazeTraffic";
import type { WazeTrafficResponse } from "@/types/traffic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Waze for Cities jam lines for the route map. Always answers with JSON, never 500s. */
export async function GET(): Promise<Response> {
  try {
    return jsonResponse(await getWazeTraffic());
  } catch {
    const fallback: WazeTrafficResponse = {
      status: "error",
      configured: Boolean(process.env.WAZE_FEED_URL?.trim()),
      fetchedAt: null,
      message: "Feed Waze for Cities gagal dimuat.",
      jams: [],
    };
    return jsonResponse(fallback);
  }
}
