"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarClock, Compass, Map as MapIcon, Route as RouteIcon, UsersRound } from "lucide-react";

const ITEMS = [
  { href: "/", testId: "nav-home", label: "Peta live", shortLabel: "Peta", icon: MapIcon },
  { href: "/routes", testId: "nav-routes", label: "Cari rute", shortLabel: "Rute", icon: RouteIcon },
  { href: "/guidebook", testId: "nav-guidebook", label: "Panduan", shortLabel: "Panduan", icon: Compass },
  { href: "/coride", testId: "nav-coride", label: "Co-ride", shortLabel: "Co-ride", icon: UsersRound },
  { href: "/scheduled", testId: "nav-scheduled", label: "Jadwal", shortLabel: "Jadwal", icon: CalendarClock },
] as const;

function isActive(pathname: string | null, href: string): boolean {
  if (!pathname) return href === "/";
  if (href === "/") return pathname === "/" || pathname.startsWith("/monitor");
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * One global bottom tab bar on every screen size (thumb-friendly, safe-area aware). It is rendered
 * once by the root layout so test ids stay unique; the header only carries brand and account links.
 */
export function PrimaryNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Navigasi utama"
      data-testid="primary-nav"
      className="rk-bottom-nav fixed inset-x-0 bottom-0 z-50 border-t border-line/80 bg-card/95 shadow-[0_-14px_34px_-26px_rgba(18,33,27,0.55)] backdrop-blur-md"
    >
      <div className="mx-auto grid h-[58px] w-full max-w-[560px] grid-cols-5 items-stretch px-2">
        {ITEMS.map((item) => {
          const active = isActive(pathname, item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              data-testid={item.testId}
              aria-current={active ? "page" : undefined}
              className={[
                "relative flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10.5px] font-bold transition-colors duration-150",
                active ? "text-forest" : "text-ink/65 hover:text-ink",
              ].join(" ")}
            >
              <Icon
                className={`size-[18px] ${active ? "text-forest" : "text-ink/55"}`}
                strokeWidth={2.3}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">{item.label}</span>
              <span className="sm:hidden">{item.shortLabel}</span>
              {active ? (
                <span aria-hidden="true" className="absolute bottom-1 h-1 w-6 rounded-full bg-forest" />
              ) : null}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
