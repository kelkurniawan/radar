import type { Metadata } from "next";
import { CommuterApp } from "@/components/CommuterApp";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { COMMUTER_LOCATIONS, QUICK_SAMPLES } from "@/lib/engine/locations";
import { searchRoutesLive } from "@/lib/engine/live";
import { searchRoutes } from "@/lib/engine/search";
import type { RouteSearchResponse } from "@/types/commute";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Cari rute — RuteKita",
  description:
    "Bandingkan 5–15 opsi rute dan akomodasi di Jabodetabek dengan estimasi tarif, waktu tempuh, dan panduan peta.",
};

export default async function RoutesPage() {
  const sample = QUICK_SAMPLES[0];
  const request = { originId: sample.originId, destinationId: sample.destinationId };

  let initialResult: RouteSearchResponse;
  try {
    initialResult = await searchRoutesLive(request);
  } catch {
    // Live routing or geocoding is unavailable: render the offline estimate.
    initialResult = searchRoutes(request);
  }

  return (
    <div className="rk-paper flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex flex-1 flex-col">
        <CommuterApp
          initialResult={initialResult}
          locations={COMMUTER_LOCATIONS}
          samples={QUICK_SAMPLES}
        />
      </main>
      <SiteFooter />
    </div>
  );
}
