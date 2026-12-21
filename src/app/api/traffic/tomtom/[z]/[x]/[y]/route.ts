import { getTomtomApiKey, isValidTomtomTile, tomtomFlowTileUrl } from "@/lib/server/tomtomTraffic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 1x1 transparent PNG used when no TomTom key is configured. */
const TRANSPARENT_PNG = new Uint8Array(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
    "base64",
  ),
);

const MAX_TILE_BYTES = 1_500_000;

interface RouteContext {
  params: Promise<{ z: string; x: string; y: string }>;
}

function textResponse(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function pngResponse(body: Uint8Array<ArrayBuffer>, cacheControl: string): Response {
  return new Response(body, {
    status: 200,
    headers: { "Content-Type": "image/png", "Cache-Control": cacheControl },
  });
}

/**
 * Server-side proxy for TomTom Raster Flow Tiles. Keeps TOMTOM_API_KEY off the
 * client and only ever requests the fixed relative0 style for valid XYZ tiles.
 */
export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  const { z: rawZ, x: rawX, y: rawY } = await context.params;
  if (!/^\d{1,2}$/.test(rawZ) || !/^\d{1,7}$/.test(rawX) || !/^\d{1,7}$/.test(rawY)) {
    return textResponse(400, "Tile tidak valid.");
  }
  const z = Number(rawZ);
  const x = Number(rawX);
  const y = Number(rawY);
  if (!isValidTomtomTile(z, x, y)) return textResponse(400, "Tile tidak valid.");

  const apiKey = getTomtomApiKey();
  if (!apiKey) return pngResponse(TRANSPARENT_PNG, "no-store");

  try {
    const upstream = await fetch(tomtomFlowTileUrl(z, x, y, apiKey), {
      headers: { Accept: "image/png" },
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!upstream.ok) {
      return textResponse(upstream.status === 404 ? 404 : 502, "Tile arus lalu lintas tidak tersedia.");
    }
    const contentType = upstream.headers.get("content-type") ?? "";
    if (!contentType.startsWith("image/png")) {
      return textResponse(502, "Respons tile tidak valid.");
    }
    const body = new Uint8Array(await upstream.arrayBuffer());
    if (body.byteLength === 0 || body.byteLength > MAX_TILE_BYTES) {
      return textResponse(502, "Respons tile tidak valid.");
    }
    return pngResponse(
      body,
      "public, max-age=60, s-maxage=60, stale-while-revalidate=120",
    );
  } catch {
    return textResponse(502, "Tile arus lalu lintas gagal dimuat.");
  }
}
