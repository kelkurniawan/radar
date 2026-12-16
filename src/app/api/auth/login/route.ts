import { authenticateUser, createSessionCookieHeader } from "@/lib/server/auth";
import { errorResponseFrom, handleRouteError, jsonResponse, parseJsonObject } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const parsed = await parseJsonObject(request);
  if (!parsed.ok) return errorResponseFrom(parsed.error);
  try {
    const user = await authenticateUser(parsed.body);
    const cookie = await createSessionCookieHeader(user.id, request);
    return jsonResponse({ user }, 200, { "Set-Cookie": cookie });
  } catch (error) {
    return handleRouteError(error, "Masuk gagal diproses. Coba lagi.");
  }
}
