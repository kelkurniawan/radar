import type { Metadata } from "next";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { LiveMonitor } from "@/components/monitor/LiveMonitor";
import { getMonitorSnapshot } from "@/lib/server/monitor";
import { getCurrentUserFromCookies } from "@/lib/server/session";
import { getSocialAccounts } from "@/lib/socialAccounts";
import type { MonitorSnapshot } from "@/types/monitor";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Peta live Jabodetabek — RuteKita",
  description:
    "Pantau laporan jalan, estimasi lalu lintas, rute KRL/MRT/LRT dan bus umum, serta posisi armada menurut jadwal GTFS di Jabodetabek.",
};

export default async function HomePage() {
  const user = await getCurrentUserFromCookies();
  let initialSnapshot: MonitorSnapshot | null = null;
  try {
    initialSnapshot = await getMonitorSnapshot(user?.id ?? null);
  } catch {
    // The client board shows a retryable error state when the store or feed cannot be read.
    initialSnapshot = null;
  }

  return (
    <div className="rk-paper flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex flex-1 flex-col">
        <LiveMonitor
          initialSnapshot={initialSnapshot}
          user={user}
          socialAccounts={getSocialAccounts()}
        />
      </main>
      <SiteFooter />
    </div>
  );
}
