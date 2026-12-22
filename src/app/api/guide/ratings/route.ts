import { getCurrentUserFromRequest } from "@/lib/server/auth";
import { saveGuideRating } from "@/lib/server/guideRatings";
import {
  errorResponse,
  errorResponseFrom,
  handleRouteError,
  jsonResponse,
  parseJsonObject,
} from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAUTHENTICATED_MESSAGE = "Silakan masuk untuk memberi penilaian.";

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await getCurrentUserFromRequest(request);
    if (!user) return errorResponse(401, "UNAUTHENTICATED", UNAUTHENTICATED_MESSAGE);
    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return errorResponseFrom(parsed.error);
    const rating = await saveGuideRating(user.id, parsed.body);
    return jsonResponse({ rating }, 200);
  } catch (error) {
    return handleRouteError(error, "Gagal menyimpan penilaian.");
  }
}
