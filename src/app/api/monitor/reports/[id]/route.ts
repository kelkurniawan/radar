import { getCurrentUserFromRequest } from "@/lib/server/auth";
import {
  errorResponse,
  errorResponseFrom,
  handleRouteError,
  jsonResponse,
  parseJsonObject,
} from "@/lib/server/http";
import { resolveMonitorReport } from "@/lib/server/monitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await getCurrentUserFromRequest(request);
    if (!user) {
      return errorResponse(401, "UNAUTHENTICATED", "Silakan masuk untuk mengelola laporan.");
    }
    const { id } = await context.params;
    const reportId = typeof id === "string" ? id.trim() : "";
    if (!reportId) return errorResponse(404, "REPORT_NOT_FOUND", "Laporan tidak ditemukan.");
    const parsed = await parseJsonObject(request);
    if (!parsed.ok) return errorResponseFrom(parsed.error);
    const report = await resolveMonitorReport(user.id, reportId, parsed.body);
    return jsonResponse({ report });
  } catch (error) {
    return handleRouteError(error, "Gagal memperbarui laporan.");
  }
}
