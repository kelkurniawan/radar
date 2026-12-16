import { createSessionCookieHeader, signUpUser } from "@/lib/server/auth";
import { handleRouteError, jsonResponse, parseJsonObject, errorResponseFrom } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const parsed = await parseJsonObject(request);
  if (!parsed.ok) return errorResponseFrom(parsed.error);
  try {
    const user = await signUpUser(parsed.body);
    const cookie = await createSessionCookieHeader(user.id, request);
    return jsonResponse({ user }, 201, { "Set-Cookie": cookie });
  } catch (error) {
    return handleRouteError(error, "Pendaftaran gagal diproses. Coba lagi.");
  }
}
