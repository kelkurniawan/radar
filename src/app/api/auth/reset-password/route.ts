import {
  errorResponseFrom,
  handleRouteError,
  jsonResponse,
  parseJsonObject,
} from "@/lib/server/http";
import { consumePasswordReset, peekPasswordResetToken } from "@/lib/server/passwordReset";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const token = new URL(request.url).searchParams.get("token");
    const valid = await peekPasswordResetToken(token);
    return jsonResponse({ valid });
  } catch (error) {
    return handleRouteError(error, "Status tautan reset gagal diperiksa.");
  }
}

export async function POST(request: Request): Promise<Response> {
  const parsed = await parseJsonObject(request);
  if (!parsed.ok) return errorResponseFrom(parsed.error);
  try {
    await consumePasswordReset(parsed.body.token, parsed.body.password);
    // Deliberately no session cookie: the user signs in again with the new password.
    return jsonResponse({ ok: true });
  } catch (error) {
    return handleRouteError(error, "Atur ulang kata sandi gagal diproses. Coba lagi.");
  }
}
