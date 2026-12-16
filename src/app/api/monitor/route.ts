import { getCurrentUserFromRequest } from "@/lib/server/auth";
import { handleRouteError, jsonResponse } from "@/lib/server/http";
import { getMonitorSnapshot } from "@/lib/server/monitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public live-monitor snapshot: active community reports plus configured automatic sources. */
export async function GET(request: Request): Promise<Response> {
  try {
    const user = await getCurrentUserFromRequest(request);
    const snapshot = await getMonitorSnapshot(user?.id ?? null);
    return jsonResponse({ snapshot });
  } catch (error) {
    return handleRouteError(error, "Gagal memuat data live monitor.");
  }
}
