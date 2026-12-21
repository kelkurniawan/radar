import { errorResponse, handleRouteError, jsonResponse } from "@/lib/server/http";
import { dispatchNearbyAlerts, verifyWebhookSecret } from "@/lib/server/push";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function webhookSecret(request: Request): string | null {
  const header = request.headers.get("x-radar-webhook-secret");
  if (header && header.trim().length > 0) return header;
  // Vercel Cron and most schedulers send the shared secret as a bearer token.
  const authorization = request.headers.get("authorization");
  if (authorization?.toLowerCase().startsWith("bearer ")) {
    const token = authorization.slice(7).trim();
    if (token.length > 0) return token;
  }
  try {
    return new URL(request.url).searchParams.get("secret");
  } catch {
    return null;
  }
}

/**
 * External trigger for Web Push alerts (cron job, uptime monitor or a manual
 * curl). The secret comes from ALERT_WEBHOOK_SECRET, with CRON_SECRET as a
 * fallback. The response only contains delivery counts, never alert details.
 */
async function handle(request: Request): Promise<Response> {
  try {
    const check = verifyWebhookSecret(webhookSecret(request));
    if (check === "unconfigured") {
      return errorResponse(
        503,
        "WEBHOOK_NOT_CONFIGURED",
        "Webhook belum dikonfigurasi di server. Set ALERT_WEBHOOK_SECRET.",
      );
    }
    if (check !== "ok") {
      return errorResponse(401, "UNAUTHORIZED", "Secret webhook tidak valid.");
    }

    const summary = await dispatchNearbyAlerts();
    return jsonResponse({ summary });
  } catch (error) {
    return handleRouteError(error, "Gagal mengirim peringatan lalu lintas.");
  }
}

export async function GET(request: Request): Promise<Response> {
  return handle(request);
}

export async function POST(request: Request): Promise<Response> {
  return handle(request);
}
