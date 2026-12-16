import { getCurrentUserFromRequest } from "@/lib/server/auth";
import {
  errorResponse,
  errorResponseFrom,
  handleRouteError,
  jsonResponse,
  parseJsonObject,
} from "@/lib/server/http";
import { createScheduledTrip, listScheduledTrips } from "@/lib/server/scheduled";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAUTHENTICATED_MESSAGE = "Silakan masuk untuk menyimpan jadwal di akunmu.";

/** Trips of the signed-in user only. Guests keep their schedules in the browser and get a 401 here. */
export async function GET(request: Request): Promise<Response> {
  try {
    const user = await getCurrentUserFromRequest(request);
    if (!user) return errorResponse(401, "UNAUTHENTICATED", UNAUTHENTICATED_MESSAGE);
    const trips = await listScheduledTrips(user.id);
    return jsonResponse({ trips });
  } catch (error) {
    return handleRouteError(error, "Gagal memuat jadwal perjalanan.");
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await getCurrentUserFromRequest(request);
    if (!user) return errorResponse(401, "UNAUTHENTICATED", UNAUTHENTICATED_MESSAGE);
    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return errorResponseFrom(parsed.error);
    const trip = await createScheduledTrip(user.id, parsed.body);
    return jsonResponse({ trip }, 201);
  } catch (error) {
    return handleRouteError(error, "Gagal menyimpan jadwal perjalanan.");
  }
}
