import { getCurrentUserFromRequest, toPublicUser } from "@/lib/server/auth";
import { errorResponse, handleRouteError, jsonResponse } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await getCurrentUserFromRequest(request);
    if (!user) {
      return errorResponse(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu.");
    }
    return jsonResponse({ user: toPublicUser(user) });
  } catch (error) {
    return handleRouteError(error, "Gagal memuat data akun.");
  }
}
