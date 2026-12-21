import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SiteHeader } from "@/components/SiteHeader";
import { OnboardingWizard } from "@/components/onboarding/OnboardingWizard";
import { getCurrentUserFromCookies } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Atur lokasi & peringatan — RADAR" };

export default async function OnboardingPage() {
  const user = await getCurrentUserFromCookies({ allowSessionFallback: true });
  if (!user) redirect("/signin?next=/onboarding");

  return (
    <div className="rk-paper flex min-h-dvh flex-col">
      <SiteHeader allowSessionFallback />
      <main className="mx-auto flex w-full max-w-[560px] flex-1 flex-col px-3 py-5 sm:px-6 sm:py-10">
        <OnboardingWizard initialUser={user} />
      </main>
    </div>
  );
}
