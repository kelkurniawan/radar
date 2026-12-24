import Link from "next/link";
import { Brand } from "@/components/Brand";

const APP_LINKS = [
  { href: "/", label: "Peta live" },
  { href: "/routes", label: "Cari rute" },
  { href: "/guidebook", label: "Panduan" },
  { href: "/scheduled", label: "Jadwal" },
  { href: "/mulai#patch-notes", label: "Pembaruan" },
] as const;

export function LandingHeader() {
  return (
    <header className="border-b border-line/70 bg-paper">
      <div className="mx-auto flex w-full max-w-[1400px] items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
        <Link href="/mulai" aria-label="RADAR, tentang RADAR" className="shrink-0 rounded-xl">
          <Brand compact />
        </Link>
        <nav aria-label="Tautan aplikasi" className="hidden items-center gap-1 md:flex">
          {APP_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              prefetch={false}
              className="inline-flex h-11 items-center rounded-xl px-3.5 text-[13.5px] font-bold text-ink transition-colors hover:bg-mint/60 hover:text-forest"
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <Link
          href="/"
          prefetch={false}
          className="inline-flex h-11 shrink-0 items-center rounded-xl border border-ink/15 bg-card px-4 text-[13px] font-bold text-ink transition-colors hover:border-ink/30 hover:bg-sand md:hidden"
        >
          Peta live
        </Link>
      </div>
    </header>
  );
}
