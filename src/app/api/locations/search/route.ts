import { NextResponse } from "next/server";
import { COMMUTER_LOCATIONS } from "@/lib/engine/locations";
import { matchesQuery, normalizePlaceText, searchPlacesRemote } from "@/lib/server/geocode";
import type { CommuterLocation } from "@/types/commute";

export const dynamic = "force-dynamic";

const MAX_QUERY = 160;
const ATTRIBUTION_OSM = "Data lokasi: © OpenStreetMap contributors (Photon, Nominatim)";
const ATTRIBUTION_TOMTOM = "Data lokasi: © TomTom · © OpenStreetMap contributors";

const HEALTHY_CACHE = "public, max-age=60, s-maxage=300, stale-while-revalidate=600";

function json(payload: unknown, status = 200, cacheControl = "no-store"): Response {
  return NextResponse.json(payload, { status, headers: { "Cache-Control": cacheControl } });
}

/** Curated places first, then live OpenStreetMap results that are not already listed. */
function merge(curated: CommuterLocation[], remote: CommuterLocation[], limit: number): CommuterLocation[] {
  const merged = [...curated];
  const names = new Set(merged.map((location) => normalizePlaceText(location.name)));
  for (const location of remote) {
    if (merged.length >= limit) break;
    const key = normalizePlaceText(location.name);
    if (names.has(key)) continue;
    names.add(key);
    merged.push(location);
  }
  return merged;
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const query = (url.searchParams.get("q") ?? "").trim();
  const limitParam = url.searchParams.get("limit");
  const limitRaw = limitParam === null ? Number.NaN : Number(limitParam);
  const limit = Number.isFinite(limitRaw) ? Math.min(15, Math.max(1, Math.round(limitRaw))) : 8;

  if (query.length > MAX_QUERY) {
    return json(
      { error: { code: "INVALID_REQUEST", message: `Query must be ${MAX_QUERY} characters or fewer.` } },
      400,
    );
  }
  if (query.length < 2) {
    return json({ results: [], degraded: false, attribution: ATTRIBUTION_OSM }, 200, HEALTHY_CACHE);
  }

  const curated = COMMUTER_LOCATIONS.filter((location) => matchesQuery(location, query));
  const remote = await searchPlacesRemote(query, limit);
  const results = merge(curated, remote.results, limit);
  const attribution = results.some((location) => location.source === "tomtom")
    ? ATTRIBUTION_TOMTOM
    : ATTRIBUTION_OSM;

  return json(
    {
      results,
      degraded: remote.degraded,
      attribution,
    },
    200,
    remote.degraded ? "no-store" : HEALTHY_CACHE,
  );
}
