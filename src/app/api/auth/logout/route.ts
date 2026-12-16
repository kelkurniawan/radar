import { serializeClearSessionCookie } from "@/lib/server/auth";
import { jsonResponse } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  return jsonResponse({ ok: true }, 200, { "Set-Cookie": serializeClearSessionCookie(request) });
}
