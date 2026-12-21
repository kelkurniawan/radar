import { getSessionPayloadFromRequest } from "@/lib/server/auth";
import { errorResponse, handleRouteError, jsonResponse } from "@/lib/server/http";
import {
  isPushConfigured,
  sendPushToSubscriptions,
  type PushPayload,
} from "@/lib/server/push";
import { removePushSubscription, subscriptionsForUser } from "@/lib/server/pushStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAUTHENTICATED = "Silakan masuk untuk menguji notifikasi.";

const TEST_PAYLOAD: PushPayload = {
  title: "Uji notifikasi RADAR",
  body: "Push alert aktif. Anda akan menerima info macet, banjir, dan kecelakaan di sekitar lokasi tersimpan.",
  url: "/",
  tag: "radar-test",
};

const TEST_TTL_SECONDS = 300;

export async function POST(request: Request): Promise<Response> {
  try {
    const payload = await getSessionPayloadFromRequest(request);
    if (!payload) return errorResponse(401, "UNAUTHENTICATED", UNAUTHENTICATED);

    if (!isPushConfigured()) {
      return errorResponse(
        409,
        "PUSH_NOT_CONFIGURED",
        "Push alert belum dikonfigurasi di server (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY).",
      );
    }

    const records = await subscriptionsForUser(payload.sub);
    if (records.length === 0) {
      return errorResponse(400, "NO_SUBSCRIPTION", "Belum ada perangkat yang berlangganan notifikasi.");
    }

    const result = await sendPushToSubscriptions(records, TEST_PAYLOAD, TEST_TTL_SECONDS);
    for (const endpoint of result.removed) {
      await removePushSubscription(payload.sub, endpoint).catch(() => false);
    }
    return jsonResponse({ sent: result.sent });
  } catch (error) {
    return handleRouteError(error, "Gagal mengirim notifikasi uji.");
  }
}
