import type { Metadata } from "next";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { CoRideBoard } from "@/components/coride/CoRideBoard";
import { CoRideGate } from "@/components/coride/CoRideGate";
import { getCurrentUserFromCookies } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Co-ride — RuteKita" };

export default async function CoRidePage() {
  const user = await getCurrentUserFromCookies();
  return (
    <div className="rk-paper flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex flex-1 flex-col">
        {user ? <CoRideBoard user={user} /> : <CoRideGate />}
      </main>
      <SiteFooter />
    </div>
  );
}
