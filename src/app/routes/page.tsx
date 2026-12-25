import type { Metadata } from "next";
import { CommuterApp } from "@/components/CommuterApp";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { COMMUTER_LOCATIONS, QUICK_SAMPLES } from "@/lib/engine/locations";
import { searchRoutesLive } from "@/lib/engine/live";
import { searchRoutes, searchRoutesWithContext } from "@/lib/engine/search";
import { getPlaceBySlug, guidePlaceToPlaceInput } from "@/lib/guidebook/data";
import { routeSearchFromParams } from "@/lib/routes/share";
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
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const flatParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (typeof first === "string") flatParams.set(key, first);
  }
  const shared = routeSearchFromParams(flatParams);
  const rawTo = flatParams.get("to");
  const toSlug = rawTo?.trim();
  const guidePlace = !shared && toSlug ? getPlaceBySlug(toSlug) : undefined;
  const guideDestination = guidePlace
    ? locationFromPlaceInput(guidePlaceToPlaceInput(guidePlace))
    : null;

  const sample = QUICK_SAMPLES[0];
  const request: RouteSearchRequest =
    shared?.request ??
    (guidePlace && guideDestination
      ? { originId: sample.originId, destinationPlace: guidePlaceToPlaceInput(guidePlace) }
      : { originId: sample.originId, destinationId: sample.destinationId });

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
      const originContext = request.originPlace
        ? locationFromPlaceInput(request.originPlace)
        : guidePlace
          ? undefined
          : null;
      const destinationContext = request.destinationPlace
        ? locationFromPlaceInput(request.destinationPlace)
        : guideDestination;
      initialResult =
        originContext || destinationContext
          ? searchRoutesWithContext(request, undefined, {
              ...(originContext ? { origin: originContext } : {}),
              ...(destinationContext ? { destination: destinationContext } : {}),
            })
          : searchRoutes(request);
    }
    writeSeed(seedKey, initialResult);
  }

  const guideNotice =
    !shared && toSlug && !guidePlace
      ? "Tujuan dari Panduan tidak ditemukan. Menampilkan rute contoh. Pilih tujuan secara manual."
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
          initialRouteId={shared?.routeId ?? null}
        />
      </main>
      <SiteFooter />
    </div>
  );
}
