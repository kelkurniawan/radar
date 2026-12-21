import { getSessionPayloadFromRequest } from "@/lib/server/auth";
import { errorResponse, handleRouteError, jsonResponse, parseJsonObject } from "@/lib/server/http";
import { removePushSubscription, subscriptionsForUser } from "@/lib/server/pushStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAUTHENTICATED = "Silakan masuk untuk mematikan notifikasi.";

export async function POST(request: Request): Promise<Response> {
  try {
    const payload = await getSessionPayloadFromRequest(request);
    if (!payload) return errorResponse(401, "UNAUTHENTICATED", UNAUTHENTICATED);

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return errorResponse(parsed.error.status, parsed.error.code, parsed.error.message);

    const endpoint = parsed.body.endpoint;
    if (typeof endpoint !== "string" || endpoint.trim().length === 0) {
      return errorResponse(400, "INVALID_ENDPOINT", "Endpoint langganan tidak valid.", "endpoint");
    }

    await removePushSubscription(payload.sub, endpoint.trim());
    const count = (await subscriptionsForUser(payload.sub)).length;
    return jsonResponse({ subscribed: count > 0, count });
  } catch (error) {
    return handleRouteError(error, "Gagal menghapus langganan notifikasi.");
  }
}
