import type { Metadata } from "next";
import {
  Ambulance,
  Bus,
  Car,
  Clock,
  Flame,
  HeartPulse,
  Info,
  LifeBuoy,
  MapPin,
  PhoneCall,
  Route as RouteIcon,
  Shield,
  Siren,
  TrainFront,
  TriangleAlert,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import {
  EMERGENCY_CATEGORY_LABELS,
  EMERGENCY_CATEGORY_ORDER,
  emergencyContacts,
  telHref,
  type EmergencyCategory,
} from "@/lib/emergency/contacts";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Kontak darurat Jabodetabek — RADAR",
  description:
    "Nomor darurat resmi untuk warga Jabodetabek: 112, ambulans 119, polisi 110, pemadam kebakaran 113, Basarnas 115, dan kontak layanan penting lain yang bisa dihubungi dengan satu ketukan.",
};

const CATEGORY_ICONS: Record<EmergencyCategory, LucideIcon> = {
  utama: Siren,
  medis: HeartPulse,
  keamanan: Shield,
  kebakaran: Flame,
  bencana: LifeBuoy,
  transportasi: RouteIcon,
  utilitas: Zap,
};

const CONTACT_ICONS: Record<string, LucideIcon> = {
  darurat: Siren,
  ambulans: Ambulance,
  polisi: Shield,
  damkar: Flame,
  basarnas: LifeBuoy,
  krl: TrainFront,
  transjakarta: Bus,
  "jasa-marga": Car,
  pln: Zap,
};

const GROUPS = EMERGENCY_CATEGORY_ORDER.map((category) => ({
  category,
  label: EMERGENCY_CATEGORY_LABELS[category],
  contacts: emergencyContacts.filter((contact) => contact.category === category),
})).filter((group) => group.contacts.length > 0);

const TIPS = [
  "Tetap tenang dan pastikan kamu berada di tempat yang aman sebelum menelepon.",
  "Sebutkan lokasi kejadian sejelas mungkin: nama jalan, nomor rumah, atau patokan terdekat.",
  "Jelaskan kondisinya: apa yang terjadi, berapa jumlah korban, dan apakah ada yang terluka.",
  "Untuk kecelakaan di jalan tol, sebutkan nama ruas tol dan KM agar petugas cepat menemukan lokasi.",
  "Jangan menutup telepon sebelum petugas selesai bertanya dan memberikan arahan.",
] as const;

export default function EmergencyPage() {
  return (
    <div className="rk-paper flex min-h-dvh flex-col">
      <SiteHeader allowSessionFallback />
      <main className="flex flex-1 flex-col items-center px-3 pb-8 pt-4 sm:px-6 sm:pt-8 lg:px-8">
        <div className="rk-rise flex w-full max-w-[960px] flex-col gap-7 sm:gap-9">
          <section
            aria-labelledby="darurat-title"
            className="rounded-[24px] border border-forest/70 bg-forest p-4 text-card shadow-panel sm:p-8"
          >
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-coral text-ink"
              >
                <Siren className="size-3.5" strokeWidth={2.6} />
              </span>
              <p className="rk-eyebrow text-[10px] text-mint">Kontak darurat Jabodetabek</p>
            </div>
            <h1
              id="darurat-title"
              className="mt-3 text-[30px] font-extrabold leading-[1.05] tracking-[-0.035em] text-card sm:text-[44px]"
            >
              Darurat? Telepon 112
            </h1>
            <p className="mt-3 max-w-[560px] text-[14px] leading-relaxed text-mint sm:text-[15px]">
              Satu nomor untuk polisi, ambulans, pemadam kebakaran, dan BPBD. Gratis dan 24 jam.
            </p>
            <a
              href="tel:112"
              data-testid="emergency-sos-call"
              className="mt-5 inline-flex min-h-[60px] w-full items-center justify-center gap-2.5 rounded-2xl bg-coral px-5 py-4 text-center text-[18px] font-extrabold tracking-[-0.01em] text-ink shadow-[0_14px_30px_-16px_rgba(0,0,0,0.7)] transition-[background-color,transform] duration-150 hover:bg-[#f07a4c] active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-card motion-reduce:transition-none sm:min-h-[64px] sm:text-[20px]"
            >
              <PhoneCall className="size-5 shrink-0 sm:size-6" strokeWidth={2.6} aria-hidden="true" />
              Telepon 112
            </a>
            <p className="mt-3 text-center text-[12px] font-semibold text-mint">
              Satu ketukan membuka aplikasi telepon dan langsung menghubungi 112.
            </p>
          </section>

          <div className="flex flex-col gap-7 sm:gap-9">
            {GROUPS.map((group) => {
              const CategoryIcon = CATEGORY_ICONS[group.category];
              return (
                <section key={group.category} aria-labelledby={`kategori-${group.category}`}>
                  <div className="mb-3 flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-line bg-card text-forest shadow-soft"
                    >
                      <CategoryIcon className="size-4" strokeWidth={2.3} />
                    </span>
                    <h2
                      id={`kategori-${group.category}`}
                      className="min-w-0 text-[19px] font-extrabold tracking-[-0.02em] text-ink sm:text-[22px]"
                    >
                      {group.label}
                    </h2>
                    <span className="ml-auto shrink-0 font-mono text-[11px] font-medium text-muted">
                      {group.contacts.length} nomor
                    </span>
                  </div>
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {group.contacts.map((contact) => {
                      const Icon = CONTACT_ICONS[contact.id] ?? CategoryIcon;
                      return (
                        <li
                          key={contact.id}
                          data-testid={`emergency-contact-${contact.id}`}
                          className="flex min-w-0 flex-col rounded-[20px] border border-line bg-card p-4 shadow-soft sm:p-5"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <h3 className="min-w-0 text-[16px] font-extrabold leading-snug tracking-[-0.015em] text-ink">
                              {contact.name}
                            </h3>
                            <span
                              aria-hidden="true"
                              className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-line bg-sand text-forest"
                            >
                              <Icon className="size-4" strokeWidth={2.3} />
                            </span>
                          </div>
                          <p className="mt-2.5 font-mono text-[32px] font-medium leading-none tracking-[-0.02em] text-forest sm:text-[36px]">
                            {contact.number}
                          </p>
                          <p className="mt-3 text-[13px] leading-relaxed text-muted">
                            {contact.description}
                          </p>
                          {contact.note ? (
                            <p className="mt-2.5 flex items-start gap-1.5 rounded-xl bg-sand px-3 py-2 text-[12px] font-semibold leading-snug text-ink/80">
                              <Info
                                className="mt-0.5 size-3.5 shrink-0 text-moss"
                                strokeWidth={2.4}
                                aria-hidden="true"
                              />
                              <span>{contact.note}</span>
                            </p>
                          ) : null}
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded-full border border-line bg-sand px-2.5 py-1 text-[11.5px] font-semibold text-ink/75">
                              <Clock
                                className="size-3.5 shrink-0 text-moss"
                                strokeWidth={2.4}
                                aria-hidden="true"
                              />
                              {contact.hours}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-full border border-line bg-sand px-2.5 py-1 text-[11.5px] font-semibold text-ink/75">
                              <MapPin
                                className="size-3.5 shrink-0 text-moss"
                                strokeWidth={2.4}
                                aria-hidden="true"
                              />
                              {contact.coverage}
                            </span>
                          </div>
                          <div className="mt-auto pt-4">
                            <a
                              href={telHref(contact)}
                              data-testid={`emergency-call-${contact.id}`}
                              className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-forest px-4 text-[15px] font-extrabold text-card transition-[background-color,transform] duration-150 hover:bg-moss active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest motion-reduce:transition-none"
                            >
                              <PhoneCall
                                className="size-[18px] shrink-0"
                                strokeWidth={2.5}
                                aria-hidden="true"
                              />
                              Telepon {contact.number}
                            </a>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>

          <section
            aria-labelledby="tips-title"
            className="grid gap-3 lg:grid-cols-[1.4fr_1fr] lg:gap-4"
          >
            <div className="rounded-[22px] border border-line bg-card p-4 shadow-soft sm:p-6">
              <div className="flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-mint text-forest"
                >
                  <TriangleAlert className="size-4" strokeWidth={2.3} />
                </span>
                <h2
                  id="tips-title"
                  className="text-[18px] font-extrabold tracking-[-0.02em] text-ink sm:text-[20px]"
                >
                  Sebelum menelepon
                </h2>
              </div>
              <ol className="mt-4 flex flex-col gap-3">
                {TIPS.map((tip, index) => (
                  <li key={tip} className="flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-forest font-mono text-[11px] font-medium text-card"
                    >
                      {index + 1}
                    </span>
                    <p className="pt-0.5 text-[13px] leading-relaxed text-ink/85">{tip}</p>
                  </li>
                ))}
              </ol>
            </div>
            <aside className="flex flex-col rounded-[22px] border border-line bg-sand p-4 sm:p-6">
              <div className="flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-line bg-card text-forest"
                >
                  <Info className="size-4" strokeWidth={2.3} />
                </span>
                <h2
                  id="disclaimer-title"
                  className="text-[18px] font-extrabold tracking-[-0.02em] text-ink sm:text-[20px]"
                >
                  Catatan
                </h2>
              </div>
              <p className="mt-3 text-[13px] leading-relaxed text-muted">
                Nomor darurat dan jam layanan dapat berubah sewaktu-waktu. Ikuti selalu arahan
                petugas di lapangan.
              </p>
              <p className="mt-3 text-[13px] leading-relaxed text-muted">
                Daftar ini adalah alat bantu untuk warga Jabodetabek dan bukan pengganti layanan
                resmi pemerintah maupun operator.
              </p>
            </aside>
          </section>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
