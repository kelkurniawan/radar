import { getSessionPayloadFromRequest } from "@/lib/server/auth";
import { errorResponse, handleRouteError, jsonResponse } from "@/lib/server/http";
import { subscriptionsForUser } from "@/lib/server/pushStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAUTHENTICATED = "Silakan masuk untuk melihat status notifikasi.";

/** Subscription status for the signed-in session (no coordinates leave the server). */
export async function GET(request: Request): Promise<Response> {
  try {
    const payload = await getSessionPayloadFromRequest(request);
    if (!payload) return errorResponse(401, "UNAUTHENTICATED", UNAUTHENTICATED);

    const records = await subscriptionsForUser(payload.sub);
    const points: string[] = [];
    for (const record of records) {
      for (const point of record.points) {
        if (!points.includes(point.label)) points.push(point.label);
      }
    }
    return jsonResponse({
      subscribed: records.length > 0,
      count: records.length,
      radiusKm: records[0]?.radiusKm ?? payload.alertRadiusKm ?? 5,
      points,
    });
  } catch (error) {
    return handleRouteError(error, "Gagal memuat status notifikasi.");
  }
}
