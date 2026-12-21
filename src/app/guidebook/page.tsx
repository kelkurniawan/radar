import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { GuidebookApp } from "@/components/guidebook/GuidebookApp";
import { getAllBasics, getAllPlaces } from "@/lib/guidebook/data";
import { getGuideLangFromCookies } from "@/lib/guidebook/lang";
import { getCurrentUserFromCookies } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Panduan — RuteKita",
  description:
    "Panduan wisata, kuliner, dan penginapan di Jabodetabek dengan cara ke sana memakai transportasi umum atau taksi daring.",
};

export default async function GuidebookPage() {
  const user = await getCurrentUserFromCookies({ allowSessionFallback: true });
  if (!user) redirect(`/signin?next=${encodeURIComponent("/guidebook")}`);

  const lang = await getGuideLangFromCookies();
  const places = getAllPlaces();
  const basics = getAllBasics();

  return (
    <div className="rk-paper flex min-h-dvh flex-col">
      <SiteHeader allowSessionFallback />
      <main className="flex flex-1 flex-col">
        <GuidebookApp places={places} basics={basics} lang={lang} />
      </main>
      <SiteFooter />
    </div>
  );
}
