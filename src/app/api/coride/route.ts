import { getCurrentUserFromRequest } from "@/lib/server/auth";
import {
  createCoRidePost,
  listCoRide,
  parseCoRideFilters,
} from "@/lib/server/coride";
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

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await getCurrentUserFromRequest(request);
    if (!user) return errorResponse(401, "UNAUTHENTICATED", UNAUTHENTICATED_MESSAGE);
    const url = new URL(request.url);
    const filters = parseCoRideFilters(url.searchParams);
    const result = await listCoRide(user.id, filters);
    return jsonResponse(result);
  } catch (error) {
    return handleRouteError(error, "Gagal memuat data co-ride.");
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await getCurrentUserFromRequest(request);
    if (!user) return errorResponse(401, "UNAUTHENTICATED", UNAUTHENTICATED_MESSAGE);
    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return errorResponseFrom(parsed.error);
    const post = await createCoRidePost(user.id, parsed.body);
    return jsonResponse({ post }, 201);
  } catch (error) {
    return handleRouteError(error, "Gagal membuat postingan co-ride.");
  }
}
