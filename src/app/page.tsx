import type { Metadata } from "next";
import { LiveMonitor } from "@/components/monitor/LiveMonitor";
import { getCurrentUserFromCookies } from "@/lib/server/session";
import { getSocialAccounts } from "@/lib/socialAccounts";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Peta live Jabodetabek | RADAR",
  description:
    "Pantau laporan jalan, estimasi lalu lintas, rute KRL/MRT/LRT dan bus umum, serta posisi armada menurut jadwal GTFS di Jabodetabek.",
};

export default async function HomePage() {
  const user = await getCurrentUserFromCookies({ allowSessionFallback: true });

  return (
    <main className="rk-map-home relative w-full overflow-hidden bg-[#F4EFE4]">
      <h1 className="sr-only">
        Peta live Jabodetabek: laporan jalan, lalu lintas, dan armada angkutan umum
      </h1>
      <LiveMonitor initialSnapshot={null} user={user} socialAccounts={getSocialAccounts()} />
    </main>
  );
}
