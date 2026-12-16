import { getCurrentUserFromRequest } from "@/lib/server/auth";
import { createCoRideRequest, respondToCoRideRequest } from "@/lib/server/coride";
import {
  errorResponse,
  errorResponseFrom,
  handleRouteError,
  jsonResponse,
  parseJsonObject,
} from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAUTHENTICATED_MESSAGE = "Silakan masuk untuk memakai fitur co-ride.";

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function resolvePostId(context: RouteContext): Promise<string | null> {
  const { id } = await context.params;
  const trimmed = typeof id === "string" ? id.trim() : "";
  return trimmed.length > 0 ? trimmed : null;
}

/** Sends a co-ride request from the signed-in viewer to a post. Body is optional: `{ message? }`. */
export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await getCurrentUserFromRequest(request);
    if (!user) return errorResponse(401, "UNAUTHENTICATED", UNAUTHENTICATED_MESSAGE);
    const postId = await resolvePostId(context);
    if (!postId) return errorResponse(404, "POST_NOT_FOUND", "Postingan co-ride tidak ditemukan.");
    const parsed = await parseJsonObject(request, { optional: true });
    if (!parsed.ok) return errorResponseFrom(parsed.error);
    const sent = await createCoRideRequest(user.id, postId, parsed.body);
    return jsonResponse({ request: sent }, 201);
  } catch (error) {
    return handleRouteError(error, "Gagal mengirim permintaan co-ride.");
  }
}

/** Lets the post author accept or decline a pending request: `{ requestId, action }`. */
export async function PATCH(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await getCurrentUserFromRequest(request);
    if (!user) return errorResponse(401, "UNAUTHENTICATED", UNAUTHENTICATED_MESSAGE);
    const postId = await resolvePostId(context);
    if (!postId) return errorResponse(404, "POST_NOT_FOUND", "Postingan co-ride tidak ditemukan.");
    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return errorResponseFrom(parsed.error);
    const result = await respondToCoRideRequest(user.id, postId, parsed.body);
    return jsonResponse(result);
  } catch (error) {
    return handleRouteError(error, "Gagal memproses permintaan co-ride.");
  }
}
