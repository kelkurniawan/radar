import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

const PHOTO_NAME = /^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/;

function clampWidth(raw: string | null): number {
  const value = Number(raw);
  if (!Number.isFinite(value)) return 900;
  return Math.min(1600, Math.max(200, Math.round(value)));
}

/**
 * Streams one Google Maps place photo without exposing the API key to the browser.
 * Place content may be cached for at most 30 days, so we cap shared caches at 7.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  const name = request.nextUrl.searchParams.get("name") ?? "";
  if (!key || name.length > 400 || !PHOTO_NAME.test(name)) {
    return new Response(null, { status: 404 });
  }

  const width = clampWidth(request.nextUrl.searchParams.get("w"));
  const upstream = await fetch(
    `https://places.googleapis.com/v1/${name}/media?maxWidthPx=${width}&key=${key}`,
  );
  if (!upstream.ok || !upstream.body) {
    return new Response(null, { status: upstream.status === 404 ? 404 : 502 });
  }

  const body = await upstream.arrayBuffer();
  return new Response(body, {
    headers: {
      "Content-Type": upstream.headers.get("content-type") ?? "image/jpeg",
      "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
    },
  });
}
