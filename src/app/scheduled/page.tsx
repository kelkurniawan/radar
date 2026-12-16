import type { Metadata } from "next";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { ScheduledTripsView } from "@/components/scheduled/ScheduledTripsView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Jadwal perjalanan — RuteKita",
  description:
    "Kelola jadwal perjalanan Jabodetabek beserta pengingat sebelum waktu keberangkatan.",
};

export default function ScheduledPage() {
  return (
    <div className="rk-paper flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex flex-1 flex-col">
        <ScheduledTripsView />
      </main>
      <SiteFooter />
    </div>
  );
}
