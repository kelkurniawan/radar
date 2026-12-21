import { after } from "next/server";
import { getCurrentUserFromRequest } from "@/lib/server/auth";
import { handleRouteError, jsonResponse } from "@/lib/server/http";
import { getMonitorSnapshot } from "@/lib/server/monitor";
import { maybeDispatchAlerts } from "@/lib/server/push";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public live-monitor snapshot: active community reports plus configured automatic sources. */
export async function GET(request: Request): Promise<Response> {
  try {
    const user = await getCurrentUserFromRequest(request);
    const snapshot = await getMonitorSnapshot(user?.id ?? null);
    // Throttled to one run per 5 minutes and never rejects. `after` keeps the
    // dispatch alive past the response on serverless; the fallback covers
    // contexts without a request store (unit tests, direct handler calls).
    try {
      after(() => maybeDispatchAlerts());
    } catch {
      void maybeDispatchAlerts();
    }
    return jsonResponse({ snapshot });
  } catch (error) {
    return handleRouteError(error, "Gagal memuat data live monitor.");
  }
}
