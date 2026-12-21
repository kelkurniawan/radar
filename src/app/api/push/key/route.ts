import { jsonResponse } from "@/lib/server/http";
import { getPushPublicKey, isPushConfigured } from "@/lib/server/push";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public VAPID key for the browser's pushManager.subscribe() call. */
export async function GET(): Promise<Response> {
  return jsonResponse(
    { key: getPushPublicKey(), configured: isPushConfigured() },
    200,
    { "Cache-Control": "no-store" },
  );
}
