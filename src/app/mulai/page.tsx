import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { PATCH_NOTES } from "@/content/changelog";
import basicsJson from "@/content/guidebook/basics.json";
import placesJson from "@/content/guidebook/places.json";
import type { GuideCategory, GuidePlace } from "@/types/guidebook";

export const metadata: Metadata = {
  title: "Tentang RADAR: peta live, rute, dan panduan Jabodetabek",
  description:
    "RADAR adalah peta live Jabodetabek: laporan warga, peringatan otomatis, estimasi armada dari jadwal GTFS, 5-15 opsi rute dengan estimasi tarif, dan Panduan 50 tempat yang bisa dibaca tanpa akun.",
};

const PLACES = placesJson as unknown as GuidePlace[];
const BASICS_COUNT = (basicsJson as unknown as unknown[]).length;
const REGIONS = Array.from(new Set(PLACES.map((place) => place.region)));

const FEATURED_SLUGS = [
  "monas",
  "kebun-raya-bogor",
  "ui-danau-kenanga",
  "benteng-heritage",
  "pulau-pari",
  "summarecon-bekasi-kuliner",
];

// One real place per Jabodetabek region, read straight from the Panduan data.
const FEATURED_PLACES = FEATURED_SLUGS.map((slug) =>
  PLACES.find((place) => place.slug === slug),
).filter((place): place is GuidePlace => Boolean(place));

const CATEGORY_LABEL: Record<GuideCategory, string> = {
  sightseeing: "Wisata",
  food: "Kuliner",
  accommodation: "Penginapan",
};

const REGION_LINE =
  REGIONS.length > 1
    ? `${REGIONS.slice(0, -1).join(", ")}, dan ${REGIONS[REGIONS.length - 1]}`
    : REGIONS.join("");

const LIVE_LAYERS = [
  {
    title: "Laporan warga",
    body: "Banjir, kemacetan, dan insiden yang dikirim pengguna lain. Laporan warga adalah klaim komunitas yang belum diverifikasi.",
  },
  {
    title: "Peringatan otomatis",
    body: "Insiden jalan dari TomTom Traffic saat kunci API TomTom diatur, laporan warga PetaBencana.id, dan judul berita dari RSS publik media Indonesia. Peringatan bisa terlambat atau tidak lengkap.",
  },
  {
    title: "Armada dari jadwal GTFS",
    body: "Perkiraan posisi KRL, MRT, LRT, TransJakarta, Transjabodetabek, dan bus lain dihitung dari jadwal GTFS pada jam sekarang. Ini bukan GPS resmi operator.",
  },
  {
    title: "Lalu lintas",
    body: "Tanpa TomTom, kondisi jalan diperkirakan dari pola jam sibuk. Saat lapisan TomTom aktif, arus lalu lintas langsung menggantikan garis estimasi.",
  },
];

const ROUTE_FACTS = [
  {
    title: "Tarif dan waktu",
    body: "Harga dalam Rupiah dan perkiraan durasi perjalanan, bukan tarif resmi operator.",
  },
  {
    title: "Alamat jalan",
    body: "Cari titik jemput dan tujuan dari alamat jalan, bukan hanya nama stasiun atau mal.",
  },
  {
    title: "Serah terima",
    body: "Buka aplikasi atau situs resmi penyedia untuk memesan ojek online, taksi, atau tiket angkutan.",
  },
];

const DATA_SOURCES = [
  {
    title: "Lalu lintas dan insiden",
    body: "TomTom Traffic saat kunci API TomTom diatur (© TomTom). Tanpa itu, kondisi jalan adalah estimasi berbasis jam sibuk.",
    links: [{ href: "https://www.tomtom.com", label: "tomtom.com" }],
  },
  {
    title: "Laporan warga",
    body: "PetaBencana.id (CC BY-NC 4.0 / CC BY 4.0). Titik dan waktu laporan berasal dari pelapor.",
    links: [{ href: "https://petabencana.id", label: "petabencana.id" }],
  },
  {
    title: "Jadwal transit",
    body: "Open-KRL GTFS (CC-BY-4.0), GTFS TransJakarta, dan ModaHub/PetakPeta untuk MRT dan LRT (tidak resmi).",
    links: [],
  },
  {
    title: "Berita",
    body: "Judul dari RSS publik media daring Indonesia saat feed aktif. Lokasi di peta adalah perkiraan dari kata kunci judul.",
    links: [],
  },
  {
    title: "Peta dasar",
    body: "OpenFreeMap dan OpenStreetMap contributors.",
    links: [
      { href: "https://openfreemap.org", label: "openfreemap.org" },
      { href: "https://www.openstreetmap.org/copyright", label: "OpenStreetMap contributors" },
    ],
  },
  {
    title: "Kode sumber",
    body: "Terbuka di GitHub dengan lisensi MIT.",
    links: [{ href: "https://github.com/kelkurniawan/radar", label: "github.com/kelkurniawan/radar" }],
  },
];

const primaryCta =
  "inline-flex h-12 items-center justify-center rounded-xl bg-ink px-6 text-[14.5px] font-bold text-paper transition-colors hover:bg-forest";
const secondaryCta =
  "inline-flex h-12 items-center justify-center rounded-xl border border-ink/15 bg-card px-5 text-[14.5px] font-bold text-ink transition-colors hover:border-ink/30 hover:bg-sand";

export default function MulaiPage() {
  return (
    <div className="rk-landing flex min-h-dvh flex-col bg-paper">
      <LandingHeader />
      <main className="flex-1">
        <section aria-labelledby="hero-title">
          <div className="mx-auto grid w-full max-w-[1400px] gap-8 px-4 pb-12 pt-8 sm:px-6 sm:pb-16 sm:pt-12 lg:grid-cols-12 lg:items-center lg:gap-10 lg:px-8 lg:pb-20 lg:pt-16">
            <div className="min-w-0 lg:col-span-5">
              <h1
                id="hero-title"
                className="text-balance text-[2.5rem] font-extrabold leading-[1.02] tracking-[-0.045em] text-ink sm:text-[3.4rem] lg:text-[4rem]"
              >
                Lihat jalan <span className="text-forest">sebelum berangkat.</span>
              </h1>
              <p className="mt-5 max-w-[46ch] text-[15px] leading-relaxed text-ink sm:text-[16.5px]">
                RADAR menunjukkan apa yang sedang terjadi di jalan dan angkutan umum Jabodetabek:
                laporan warga, peringatan otomatis, dan estimasi posisi armada dari jadwal GTFS.
                Cek kondisinya dulu, baru putuskan cara berangkat.
              </p>
              <div className="mt-7 flex flex-col gap-3 min-[420px]:flex-row min-[420px]:items-center">
                <Link href="/" className={primaryCta}>
                  Buka peta live
                </Link>
                <Link href="/routes" className={secondaryCta}>
                  Cari rute
                </Link>
              </div>
            </div>

            <figure className="min-w-0 lg:col-span-7">
              <div className="overflow-hidden rounded-[26px] border border-line bg-card p-2">
                <div className="aspect-[1440/1000] overflow-hidden rounded-[18px] border border-line/70 bg-sand">
                  <img
                    src="/landing/radar-peta.png"
                    width={1440}
                    height={1000}
                    alt="Peta live RADAR di Jabodetabek dengan laporan warga, peringatan otomatis, dan estimasi armada dari jadwal GTFS."
                    fetchPriority="high"
                    loading="eager"
                    decoding="async"
                    className="h-full w-full object-contain"
                  />
                </div>
              </div>
              <figcaption className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-[12px] leading-relaxed text-muted">
                <span className="inline-flex items-center gap-1.5 font-bold text-ink">
                  <span className="size-1.5 rounded-full bg-coral" aria-hidden="true" />
                  Peta live
                </span>
                <span>
                  Laporan warga, peringatan otomatis, dan armada menurut jadwal GTFS dalam satu
                  layar.
                </span>
              </figcaption>
            </figure>
          </div>
        </section>

        <section aria-labelledby="peta-live-title" className="border-t border-line/70">
          <div className="mx-auto grid w-full max-w-[1400px] gap-8 px-4 py-14 sm:px-6 sm:py-16 lg:grid-cols-12 lg:gap-10 lg:px-8 lg:py-20">
            <div className="min-w-0 lg:col-span-4">
              <h2
                id="peta-live-title"
                className="text-[1.85rem] font-extrabold leading-[1.08] tracking-[-0.035em] text-ink sm:text-[2.4rem]"
              >
                Satu peta untuk kondisi saat ini.
              </h2>
              <p className="mt-4 max-w-[42ch] text-[14.5px] leading-relaxed text-muted sm:text-[15.5px]">
                Lapisan peta bisa dinyalakan atau dimatikan sesuai kebutuhan. Posisi armada dan
                kondisi lalu lintas diberi label sebagai estimasi, bukan data resmi operator.
              </p>
              <Link
                href="/"
                className="mt-4 inline-flex h-11 items-center rounded-lg text-[14px] font-bold text-forest underline decoration-moss/40 underline-offset-4 transition-colors hover:text-moss"
              >
                Buka peta live
              </Link>
            </div>

            <dl className="min-w-0 border-b border-line lg:col-span-8">
              {LIVE_LAYERS.map((layer) => (
                <div
                  key={layer.title}
                  className="grid gap-1.5 border-t border-line py-5 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] sm:gap-6"
                >
                  <dt className="text-[16px] font-extrabold leading-snug tracking-[-0.02em] text-ink">
                    {layer.title}
                  </dt>
                  <dd className="max-w-[58ch] text-[14px] leading-relaxed text-muted">
                    {layer.body}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section aria-labelledby="rute-title">
          <div className="mx-auto w-full max-w-[1400px] px-4 pb-14 sm:px-6 sm:pb-16 lg:px-8 lg:pb-20">
            <div className="rounded-[28px] bg-forest px-5 py-8 text-paper sm:px-8 sm:py-10 lg:px-12 lg:py-14">
              <div className="grid gap-8 lg:grid-cols-12 lg:gap-10">
                <div className="min-w-0 lg:col-span-6">
                  <h2
                    id="rute-title"
                    className="text-[1.85rem] font-extrabold leading-[1.08] tracking-[-0.035em] sm:text-[2.4rem]"
                  >
                    Bandingkan 5-15 opsi sebelum memilih.
                  </h2>
                  <p className="mt-4 max-w-[48ch] text-[14.5px] leading-relaxed text-mint/85 sm:text-[15.5px]">
                    Tulis titik jemput dan tujuan, lalu bandingkan ojek online, taksi, KRL, MRT,
                    LRT, TransJakarta, bus feeder, dan park and ride. Setiap opsi membawa estimasi
                    tarif dalam Rupiah dan waktu tempuh. Setelah memilih, RADAR mengarahkan ke
                    aplikasi atau situs resmi penyedianya.
                  </p>
                  <Link
                    href="/routes"
                    className="mt-6 inline-flex h-12 items-center justify-center rounded-xl bg-paper px-6 text-[14.5px] font-bold text-ink transition-colors hover:bg-mint focus-visible:outline-paper"
                  >
                    Cari rute
                  </Link>
                </div>

                <ul className="min-w-0 divide-y divide-paper/15 border-y border-paper/15 lg:col-span-6">
                  {ROUTE_FACTS.map((fact) => (
                    <li
                      key={fact.title}
                      className="grid gap-1 py-4 sm:grid-cols-[minmax(0,10.5rem)_minmax(0,1fr)] sm:gap-6"
                    >
                      <span className="text-[15px] font-bold leading-snug text-paper">
                        {fact.title}
                      </span>
                      <span className="text-[13.5px] leading-relaxed text-mint/80">
                        {fact.body}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="panduan-title"
          className="border-y border-line/70 bg-sand"
        >
          <div className="mx-auto grid w-full max-w-[1400px] gap-8 px-4 py-14 sm:px-6 sm:py-16 lg:grid-cols-12 lg:gap-10 lg:px-8 lg:py-20">
            <div className="min-w-0 lg:col-span-5">
              <h2
                id="panduan-title"
                className="text-[1.85rem] font-extrabold leading-[1.08] tracking-[-0.035em] text-ink sm:text-[2.4rem]"
              >
                Panduan wisata dan bekal untuk pendatang.
              </h2>
              <p className="mt-4 max-w-[46ch] text-[14.5px] leading-relaxed text-muted sm:text-[15.5px]">
                Tempat pilihan untuk wisata, kuliner, dan penginapan di seluruh Jabodetabek, plus
                artikel dasar untuk pendatang: transportasi umum, pembayaran, aplikasi yang perlu
                dipasang, etiket, musim hujan, makanan halal, sampai darurat dan kesehatan.
              </p>

              <dl className="mt-6 grid grid-cols-3 divide-x divide-line border-y border-line py-4">
                <div className="flex min-w-0 flex-col gap-1 pr-3">
                  <dt className="font-mono text-[26px] font-medium leading-none tracking-[-0.04em] text-ink">
                    {PLACES.length}
                  </dt>
                  <dd className="text-[11.5px] font-medium leading-snug text-muted">
                    tempat pilihan
                  </dd>
                </div>
                <div className="flex min-w-0 flex-col gap-1 px-3">
                  <dt className="font-mono text-[26px] font-medium leading-none tracking-[-0.04em] text-ink">
                    {BASICS_COUNT}
                  </dt>
                  <dd className="text-[11.5px] font-medium leading-snug text-muted">
                    artikel dasar
                  </dd>
                </div>
                <div className="flex min-w-0 flex-col gap-1 pl-3">
                  <dt className="font-mono text-[26px] font-medium leading-none tracking-[-0.04em] text-ink">
                    {REGIONS.length}
                  </dt>
                  <dd className="text-[11.5px] font-medium leading-snug text-muted">
                    wilayah Jabodetabek
                  </dd>
                </div>
              </dl>

              <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
                Wilayah: {REGION_LINE}. Bisa dibaca tanpa akun, dan tiap tempat bisa dibuka
                langsung di Cari rute.
              </p>

              <Link
                href="/guidebook"
                className="mt-6 inline-flex h-12 items-center justify-center rounded-xl bg-forest px-6 text-[14.5px] font-bold text-paper transition-colors hover:bg-moss"
              >
                Buka Panduan
              </Link>
            </div>

            <div className="min-w-0 lg:col-span-7 lg:pl-4">
              <div className="rounded-[24px] border border-line bg-card p-5 sm:p-6">
                <h3 className="text-[15px] font-extrabold tracking-[-0.02em] text-ink">
                  Contoh tempat di Panduan
                </h3>
                <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                  Satu tempat dari tiap wilayah, diambil langsung dari data Panduan.
                </p>
                <ul className="mt-3 divide-y divide-line/70 border-t border-line/70">
                  {FEATURED_PLACES.map((place) => (
                    <li
                      key={place.slug}
                      className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-3"
                    >
                      <span className="min-w-0 text-[14.5px] font-bold leading-snug text-ink">
                        {place.name.id}
                      </span>
                      <span className="shrink-0 text-[12px] font-medium text-muted">
                        {place.region} · {CATEGORY_LABEL[place.category]}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="sumber-title">
          <div className="mx-auto grid w-full max-w-[1400px] gap-8 px-4 py-14 sm:px-6 sm:py-16 lg:grid-cols-12 lg:gap-10 lg:px-8 lg:py-20">
            <div className="min-w-0 lg:col-span-4">
              <h2
                id="sumber-title"
                className="text-[1.85rem] font-extrabold leading-[1.08] tracking-[-0.035em] text-ink sm:text-[2.4rem]"
              >
                Sumber data dan atribusi.
              </h2>
              <p className="mt-4 max-w-[42ch] text-[14.5px] leading-relaxed text-muted sm:text-[15.5px]">
                RADAR memakai data publik dan feed pihak ketiga. Saat sebuah feed belum diatur atau
                gagal dimuat, aplikasi menampilkan statusnya, bukan data karangan.
              </p>
              <p className="mt-3 max-w-[42ch] text-[13.5px] leading-relaxed text-muted">
                Laporan pengguna adalah klaim komunitas yang belum diverifikasi, dan peringatan
                otomatis bisa terlambat atau tidak lengkap. Selalu utamakan keselamatan di jalan.
              </p>
            </div>

            <ul className="min-w-0 border-b border-line lg:col-span-8">
              {DATA_SOURCES.map((source) => (
                <li
                  key={source.title}
                  className="grid gap-1.5 border-t border-line py-4 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)] sm:gap-6"
                >
                  <span className="text-[15px] font-extrabold leading-snug tracking-[-0.02em] text-ink">
                    {source.title}
                  </span>
                  <span className="max-w-[58ch] text-[13.5px] leading-relaxed text-muted">
                    {source.body}
                    {source.links.map((link) => (
                      <span key={link.href} className="block">
                        <a
                          href={link.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-11 items-center gap-1 font-bold text-forest underline decoration-moss/40 underline-offset-4 transition-colors hover:text-moss"
                        >
                          {link.label}
                          <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                        </a>
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section
          id="patch-notes"
          aria-labelledby="patch-notes-title"
          className="border-y border-line/70 bg-sand"
        >
          <div className="mx-auto grid w-full max-w-[1400px] gap-8 px-4 py-14 sm:px-6 sm:py-16 lg:grid-cols-12 lg:gap-10 lg:px-8 lg:py-20">
            <div className="min-w-0 lg:col-span-4">
              <p className="rk-eyebrow text-[10px] text-muted">Patch notes</p>
              <h2
                id="patch-notes-title"
                className="mt-2 text-[1.85rem] font-extrabold leading-[1.08] tracking-[-0.035em] text-ink sm:text-[2.4rem]"
              >
                Yang sudah dibangun dan diperbarui.
              </h2>
              <p className="mt-4 max-w-[42ch] text-[14.5px] leading-relaxed text-muted sm:text-[15.5px]">
                Catatan rilis RADAR, dari fitur pertama sampai pembaruan performa terbaru. Setiap
                pembaruan dirilis ke produksi setelah lolos pemeriksaan.
              </p>
            </div>

            <ol className="min-w-0 border-b border-line lg:col-span-8">
              {PATCH_NOTES.map((note) => (
                <li key={note.id} className="border-t border-line py-5 first:border-t-0 first:pt-0">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-muted">
                      {note.date}
                    </span>
                    <span className="rounded-full border border-moss/25 bg-mint/60 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-forest">
                      {note.version}
                    </span>
                  </div>
                  <h3 className="mt-2 text-[16px] font-extrabold leading-snug tracking-[-0.02em] text-ink">
                    {note.title}
                  </h3>
                  <ul className="mt-2 grid gap-1.5">
                    {note.items.map((item) => (
                      <li
                        key={item}
                        className="flex gap-2.5 text-[13.5px] leading-relaxed text-muted"
                      >
                        <span
                          aria-hidden="true"
                          className="mt-[7px] size-1.5 shrink-0 rounded-full bg-coral"
                        />
                        <span className="min-w-0">{item}</span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="mulai-title" className="border-t border-line/70">
          <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 px-4 py-14 sm:px-6 sm:py-16 lg:flex-row lg:items-end lg:justify-between lg:gap-10 lg:px-8 lg:py-20">
            <div className="min-w-0">
              <h2
                id="mulai-title"
                className="text-[2rem] font-extrabold leading-[1.05] tracking-[-0.04em] text-ink sm:text-[2.6rem]"
              >
                Mulai dari peta.
              </h2>
              <p className="mt-3 max-w-[48ch] text-[14.5px] leading-relaxed text-muted sm:text-[15.5px]">
                Tanpa akun kamu bisa membuka peta live, mencari rute, dan membaca Panduan. Akun
                diperlukan untuk mengirim laporan komunitas dan menyimpan jadwal perjalanan di akun.
              </p>
            </div>
            <div className="flex shrink-0 flex-col gap-3 min-[420px]:flex-row">
              <Link href="/" className={primaryCta}>
                Buka peta live
              </Link>
              <Link href="/routes" className={secondaryCta}>
                Cari rute
              </Link>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter alwaysVisible />
    </div>
  );
}
