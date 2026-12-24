import type { Metadata } from "next";
import { CommuterApp } from "@/components/CommuterApp";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { COMMUTER_LOCATIONS, QUICK_SAMPLES } from "@/lib/engine/locations";
import { searchRoutesLive } from "@/lib/engine/live";
import { searchRoutes, searchRoutesWithContext } from "@/lib/engine/search";
import { getPlaceBySlug, guidePlaceToPlaceInput } from "@/lib/guidebook/data";
import { locationFromPlaceInput } from "@/lib/server/geocode";
import type { RouteSearchRequest, RouteSearchResponse } from "@/types/commute";

const LIVE_SEED_TTL_MS = 120_000;
const FALLBACK_SEED_TTL_MS = 30_000;

interface InitialRouteCacheEntry {
  at: number;
  result: RouteSearchResponse;
}

const globalRouteSeed = globalThis as typeof globalThis & {
  __radarRoutesSeed?: Map<string, InitialRouteCacheEntry>;
};

function routeSeedCache(): Map<string, InitialRouteCacheEntry> {
  if (!globalRouteSeed.__radarRoutesSeed) {
    globalRouteSeed.__radarRoutesSeed = new Map();
  }
  return globalRouteSeed.__radarRoutesSeed;
}

function readSeed(key: string): RouteSearchResponse | null {
  const cached = routeSeedCache().get(key);
  if (!cached) return null;
  const ttl = cached.result.dataSources?.live ? LIVE_SEED_TTL_MS : FALLBACK_SEED_TTL_MS;
  return Date.now() - cached.at < ttl ? cached.result : null;
}

function writeSeed(key: string, result: RouteSearchResponse): void {
  const store = routeSeedCache();
  if (store.size >= 40) {
    const oldest = store.keys().next();
    if (!oldest.done) store.delete(oldest.value);
  }
  store.set(key, { at: Date.now(), result });
}

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Cari rute — RADAR",
  description:
    "Bandingkan 5–15 opsi rute dan akomodasi di Jabodetabek dengan estimasi tarif, waktu tempuh, dan panduan peta.",
};

export default async function RoutesPage({
  searchParams,
}: {
  searchParams: Promise<{ to?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawTo = Array.isArray(params.to) ? params.to[0] : params.to;
  const toSlug = rawTo?.trim();
  const guidePlace = toSlug ? getPlaceBySlug(toSlug) : undefined;
  const guideDestination = guidePlace
    ? locationFromPlaceInput(guidePlaceToPlaceInput(guidePlace))
    : null;

  const sample = QUICK_SAMPLES[0];
  const request: RouteSearchRequest =
    guidePlace && guideDestination
      ? { originId: sample.originId, destinationPlace: guidePlaceToPlaceInput(guidePlace) }
      : { originId: sample.originId, destinationId: sample.destinationId };

  const seedKey = JSON.stringify(request);
  let initialResult: RouteSearchResponse;
  const seeded = readSeed(seedKey);
  if (seeded) {
    initialResult = seeded;
  } else {
    try {
      initialResult = await searchRoutesLive(request);
    } catch {
      // Live routing or geocoding is unavailable: render the offline estimate.
      initialResult = guideDestination
        ? searchRoutesWithContext(request, undefined, { destination: guideDestination })
        : searchRoutes(request);
    }
    writeSeed(seedKey, initialResult);
  }

  const guideNotice =
    toSlug && !guidePlace
      ? "Tujuan dari Panduan tidak ditemukan. Menampilkan rute contoh — pilih tujuan secara manual."
      : null;

  return (
    <div className="rk-paper flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex flex-1 flex-col">
        <CommuterApp
          initialResult={initialResult}
          locations={COMMUTER_LOCATIONS}
          samples={QUICK_SAMPLES}
          guideNotice={guideNotice}
        />
      </main>
      <SiteFooter />
    </div>
  );
}
