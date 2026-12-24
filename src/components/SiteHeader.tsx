import Link from "next/link";
import { Siren } from "lucide-react";
import { Brand } from "@/components/Brand";
import { AuthNav } from "@/components/AuthNav";
import { getCurrentUserFromCookies } from "@/lib/server/session";

export async function SiteHeader({
  allowSessionFallback = false,
}: {
  allowSessionFallback?: boolean;
} = {}) {
  const user = await getCurrentUserFromCookies({ allowSessionFallback });
  return (
    <header className="sticky top-0 z-40 border-b border-line/70 bg-paper/95">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 bg-paper/88 backdrop-blur-md"
      />
      <div className="relative mx-auto flex min-h-[56px] w-full max-w-[1400px] items-center justify-between gap-2 px-3 py-2 sm:px-6 md:min-h-[64px] lg:px-8">
        <Brand />
        <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5 md:gap-2">
          <span className="hidden h-8 items-center gap-1.5 rounded-full border border-line bg-card px-3 font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-ink/75 lg:inline-flex">
            <span className="size-1.5 rounded-full bg-coral" aria-hidden="true" />
            Jabodetabek
          </span>
          <span className="hidden h-8 items-center gap-1.5 rounded-full border border-line bg-card px-3 font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-muted xl:inline-flex">
            <span className="size-1.5 rounded-full bg-moss" aria-hidden="true" />
            Estimates in IDR
          </span>
          <Link
            href="/darurat"
            prefetch={false}
            data-testid="nav-emergency"
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-coral/45 bg-[#fff4ee] px-2 text-[12px] font-bold text-[#8a2c0d] transition-colors duration-150 hover:border-coral/70 hover:bg-[#ffe9dc] sm:px-3 sm:text-[12.5px]"
          >
            <Siren className="size-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />
            <span>Darurat</span>
          </Link>
          <AuthNav user={user} />
        </div>
      </div>
    </header>
  );
}
