import { getCurrentUserFromRequest } from "@/lib/server/auth";
import {
  errorResponse,
  errorResponseFrom,
  handleRouteError,
  jsonResponse,
  parseJsonObject,
} from "@/lib/server/http";
import { createMonitorReport } from "@/lib/server/monitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAUTHENTICATED_MESSAGE = "Silakan masuk untuk mengirim laporan kondisi jalan.";

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await getCurrentUserFromRequest(request);
    if (!user) return errorResponse(401, "UNAUTHENTICATED", UNAUTHENTICATED_MESSAGE);
    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return errorResponseFrom(parsed.error);
    const report = await createMonitorReport(user.id, parsed.body);
    return jsonResponse({ report }, 201);
  } catch (error) {
    return handleRouteError(error, "Gagal mengirim laporan kondisi jalan.");
  }
}
