import Link from "next/link";
import { BrandMark } from "@/components/BrandMark";

interface SiteFooterProps {
  /**
   * Show the footer on phones too. The /mulai landing page needs a mobile-visible footer;
   * app pages keep it desktop-only so the map and sheets own the small screen.
   */
  alwaysVisible?: boolean;
}

const LINKS = [
  { href: "/", label: "Peta live" },
  { href: "/routes", label: "Cari rute" },
  { href: "/guidebook", label: "Panduan" },
  { href: "/darurat", label: "Kontak darurat" },
  { href: "/mulai", label: "Tentang RADAR" },
] as const;

const ESTIMATE_NOTE =
  "Tarif dan waktu tempuh adalah estimasi, bukan harga pasti. Posisi armada KRL, MRT, LRT, TransJakarta, dan bus dihitung dari jadwal GTFS (Open-KRL CC-BY-4.0, GTFS TransJakarta, ModaHub/PetakPeta untuk MRT dan LRT, tidak resmi), bukan GPS resmi operator. Di luar lapisan TomTom, kondisi lalu lintas adalah estimasi berbasis jam sibuk. Laporan pengguna adalah klaim komunitas yang belum diverifikasi.";

const SOURCE_NOTE =
  "Peta dasar dari OpenFreeMap dan OpenStreetMap contributors. Saat fitur aktif: lalu lintas dan insiden TomTom Traffic (© TomTom), laporan warga PetaBencana.id (CC BY-NC 4.0 / CC BY 4.0), dan judul berita dari RSS publik. Selalu utamakan keselamatan di jalan.";

export function SiteFooter({ alwaysVisible = false }: SiteFooterProps) {
  return (
    <footer
      className={`${alwaysVisible ? "block" : "hidden md:block"} border-t border-line/80 bg-paper`}
    >
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4 px-4 py-6 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandMark className="size-6 shrink-0 text-ink" />
            <span className="text-[13px] font-extrabold tracking-[-0.03em] text-ink">RADAR</span>
            <span className="text-[12px] font-medium text-muted">Peta live Jabodetabek</span>
          </div>
          <nav aria-label="Tautan footer">
            <ul className="flex flex-wrap items-center gap-x-1">
              {LINKS.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    prefetch={false}
                    className="inline-flex h-11 items-center rounded-lg px-2.5 text-[12.5px] font-bold text-forest underline decoration-moss/40 underline-offset-4 transition-colors hover:text-moss"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="grid gap-2 text-[12px] leading-relaxed text-muted lg:grid-cols-2 lg:gap-8">
          <p>{ESTIMATE_NOTE}</p>
          <p>{SOURCE_NOTE}</p>
        </div>
      </div>
    </footer>
  );
}
