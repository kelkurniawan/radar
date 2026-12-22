import { isEmailConfigured } from "@/lib/server/mail";
import {
  errorResponseFrom,
  handleRouteError,
  jsonResponse,
  parseJsonObject,
} from "@/lib/server/http";
import { createPasswordReset } from "@/lib/server/passwordReset";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const parsed = await parseJsonObject(request);
  if (!parsed.ok) return errorResponseFrom(parsed.error);
  try {
    let origin: string | undefined;
    try {
      origin = new URL(request.url).origin;
    } catch {
      origin = undefined;
    }
    const result = await createPasswordReset(parsed.body.email, { origin });
    if (!result.ok) return errorResponseFrom(result.error);
    return jsonResponse({
      ok: true,
      delivered: result.delivered,
      emailConfigured: isEmailConfigured(),
      ...(result.previewUrl ? { previewUrl: result.previewUrl } : {}),
    });
  } catch (error) {
    return handleRouteError(error, "Permintaan atur ulang kata sandi gagal diproses. Coba lagi.");
  }
}
