import type { Metadata } from "next";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { GuidebookApp } from "@/components/guidebook/GuidebookApp";
import { getAllBasics, getAllPlaces, nearestTransit } from "@/lib/guidebook/data";
import { getGuideLangFromCookies } from "@/lib/guidebook/lang";
import { getGuideMediaSummaries } from "@/lib/server/googlePlaces";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Panduan — RADAR",
  description:
    "Panduan wisata, kuliner, dan penginapan di Jabodetabek dengan cara ke sana memakai transportasi umum atau taksi daring.",
};

export default async function GuidebookPage() {
  const lang = await getGuideLangFromCookies();
  const places = getAllPlaces();
  const basics = getAllBasics();
  const media = await getGuideMediaSummaries(places, lang);
  const transitKm = Object.fromEntries(
    places
      .map((place) => {
        const nearest = nearestTransit(place.lat, place.lng, 1, 2)[0];
        return [place.slug, nearest?.distanceKm] as const;
      })
      .filter((entry): entry is readonly [string, number] => typeof entry[1] === "number"),
  );

  return (
    <div className="rk-paper flex min-h-dvh flex-col">
      <SiteHeader allowSessionFallback />
      <main className="flex flex-1 flex-col">
        <GuidebookApp
          places={places}
          basics={basics}
          lang={lang}
          media={media}
          transitKm={transitKm}
        />
      </main>
      <SiteFooter />
    </div>
  );
}
