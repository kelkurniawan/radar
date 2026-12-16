import { getCurrentUserFromRequest } from "@/lib/server/auth";
import {
  errorResponse,
  errorResponseFrom,
  handleRouteError,
  jsonResponse,
  parseJsonObject,
} from "@/lib/server/http";
import { deleteScheduledTrip, updateScheduledTrip } from "@/lib/server/scheduled";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAUTHENTICATED_MESSAGE = "Silakan masuk untuk mengubah jadwal di akunmu.";

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function resolveTripId(context: RouteContext): Promise<string | null> {
  const { id } = await context.params;
  const trimmed = typeof id === "string" ? id.trim() : "";
  return trimmed.length > 0 ? trimmed : null;
}

/** Owner-only update: `{ status?: "upcoming" | "done" | "cancelled", notifiedAt?: ISO | null }`. */
export async function PATCH(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await getCurrentUserFromRequest(request);
    if (!user) return errorResponse(401, "UNAUTHENTICATED", UNAUTHENTICATED_MESSAGE);
    const tripId = await resolveTripId(context);
    if (!tripId) return errorResponse(404, "TRIP_NOT_FOUND", "Jadwal perjalanan tidak ditemukan.");
    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return errorResponseFrom(parsed.error);
    const trip = await updateScheduledTrip(user.id, tripId, parsed.body);
    return jsonResponse({ trip });
  } catch (error) {
    return handleRouteError(error, "Gagal memperbarui jadwal perjalanan.");
  }
}

export async function DELETE(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await getCurrentUserFromRequest(request);
    if (!user) return errorResponse(401, "UNAUTHENTICATED", UNAUTHENTICATED_MESSAGE);
    const tripId = await resolveTripId(context);
    if (!tripId) return errorResponse(404, "TRIP_NOT_FOUND", "Jadwal perjalanan tidak ditemukan.");
    await deleteScheduledTrip(user.id, tripId);
    return jsonResponse({ ok: true });
  } catch (error) {
    return handleRouteError(error, "Gagal menghapus jadwal perjalanan.");
  }
}
