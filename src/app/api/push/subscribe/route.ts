import { getSessionPayloadFromRequest, type SessionPayload } from "@/lib/server/auth";
import { errorResponse, handleRouteError, jsonResponse, parseJsonObject } from "@/lib/server/http";
import {
  clampRadiusKm,
  subscriptionsForUser,
  upsertPushSubscription,
  validatePushSubscription,
  type PushPoint,
} from "@/lib/server/pushStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAUTHENTICATED = "Silakan masuk untuk mengaktifkan notifikasi.";
const MAX_USER_AGENT_LENGTH = 300;

/** The push feed only covers Jabodetabek; reject points outside this sanity box. */
function inJabodetabek(point: { lat: number; lng: number }): boolean {
  return (
    point.lat >= -7.5 && point.lat <= -5.5 && point.lng >= 106 && point.lng <= 107.8
  );
}

/**
 * Home/work coordinates live only in the signed session, while the webhook runs
 * without a session. Persisting them on the subscription record lets the
 * dispatcher work; re-subscribing after a profile change refreshes them.
 */
function pointsFromSession(payload: SessionPayload): PushPoint[] {
  const points: PushPoint[] = [];
  if (payload.home && inJabodetabek(payload.home)) {
    points.push({ label: "Rumah", lat: payload.home.lat, lng: payload.home.lng });
  }
  if (payload.work && inJabodetabek(payload.work)) {
    points.push({ label: "Kantor", lat: payload.work.lat, lng: payload.work.lng });
  }
  return points;
}

export async function POST(request: Request): Promise<Response> {
  try {
    const payload = await getSessionPayloadFromRequest(request);
    if (!payload) return errorResponse(401, "UNAUTHENTICATED", UNAUTHENTICATED);

    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return errorResponse(parsed.error.status, parsed.error.code, parsed.error.message);

    const subscription = validatePushSubscription(parsed.body.subscription);
    if (!subscription.ok) {
      return errorResponse(400, "INVALID_SUBSCRIPTION", subscription.message, "subscription");
    }
    const radiusKm =
      parsed.body.radiusKm === undefined
        ? (payload.alertRadiusKm ?? 5)
        : clampRadiusKm(parsed.body.radiusKm);

    await upsertPushSubscription({
      userId: payload.sub,
      subscription: subscription.value,
      userAgent: (request.headers.get("user-agent") ?? "").slice(0, MAX_USER_AGENT_LENGTH),
      radiusKm,
      points: pointsFromSession(payload),
    });

    const count = (await subscriptionsForUser(payload.sub)).length;
    return jsonResponse({ subscribed: true, count });
  } catch (error) {
    return handleRouteError(error, "Gagal menyimpan langganan notifikasi.");
  }
}
