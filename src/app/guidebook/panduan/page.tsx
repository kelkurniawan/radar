import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  Clock3,
  CloudRain,
  ExternalLink,
  Plane,
  ShieldCheck,
  Signal,
  Smartphone,
  TrainFront,
  UsersRound,
  UtensilsCrossed,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { GuideLangToggle } from "@/components/guidebook/GuideLangToggle";
import { getAllBasics } from "@/lib/guidebook/data";
import { getGuideLangFromCookies } from "@/lib/guidebook/lang";
import { guideStrings } from "@/lib/guidebook/ui";
import { getCurrentUserFromCookies } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Panduan praktis — RuteKita",
  description:
    "Transportasi, pembayaran, etiket, dan informasi penting lain untuk wisatawan dan pendatang baru di Jabodetabek.",
};

const ICONS: Record<string, LucideIcon> = {
  plane: Plane,
  train: TrainFront,
  wallet: Wallet,
  smartphone: Smartphone,
  shield: ShieldCheck,
  "cloud-rain": CloudRain,
  users: UsersRound,
  utensils: UtensilsCrossed,
  signal: Signal,
};

export default async function GuideBasicsPage() {
  const user = await getCurrentUserFromCookies({ allowSessionFallback: true });
  if (!user) redirect(`/signin?next=${encodeURIComponent("/guidebook/panduan")}`);

  const lang = await getGuideLangFromCookies();
  const t = guideStrings(lang);
  const articles = getAllBasics();

  return (
    <div className="rk-paper flex min-h-dvh flex-col">
      <SiteHeader allowSessionFallback />
      <main lang={lang} data-testid="guide-basics-page" className="flex flex-1 flex-col">
        <div className="mx-auto w-full max-w-[960px] px-3 pt-4 sm:px-6 sm:pt-6 lg:px-8">
          <div className="rk-rise flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <Link
                href="/guidebook"
                data-testid="guide-basics-back"
                className="inline-flex items-center gap-1.5 text-[12px] font-bold text-moss underline-offset-2 hover:underline"
              >
                <ArrowLeft className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
                {t.basicsBack}
              </Link>
              <p className="rk-eyebrow mt-3 inline-flex items-center gap-1.5 text-[10px] text-moss">
                <BookOpen className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
                {t.heroEyebrow}
              </p>
              <h1 className="mt-1.5 text-[26px] font-extrabold leading-tight tracking-[-0.035em] text-ink sm:text-[34px]">
                {t.basicsTitle}
              </h1>
              <p className="mt-2 max-w-[60ch] text-[13.5px] leading-relaxed text-muted">
                {t.basicsSubtitle}
              </p>
            </div>
            <GuideLangToggle lang={lang} />
          </div>

          <nav
            aria-label={t.basicsTitle}
            className="rk-hscroll mt-5 flex items-center gap-1.5 overflow-x-auto pb-1"
          >
            {articles.map((article) => (
              <a
                key={article.slug}
                href={`#${article.slug}`}
                className="inline-flex h-8 shrink-0 items-center rounded-full border border-line bg-card px-3 text-[11.5px] font-bold text-ink/75 transition-colors hover:border-moss/35 hover:text-forest"
              >
                {article.title[lang]}
              </a>
            ))}
          </nav>

          <div className="mt-4 flex flex-col gap-4 pb-10">
            {articles.map((article) => {
              const Icon = ICONS[article.icon] ?? BookOpen;
              return (
                <article
                  key={article.slug}
                  id={article.slug}
                  data-testid={`guide-basics-article-${article.slug}`}
                  className="scroll-mt-24 rounded-[24px] border border-line bg-card p-4 shadow-panel sm:p-6"
                >
                  <div className="flex items-start gap-3">
                    <span
                      className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-mint text-forest"
                      aria-hidden="true"
                    >
                      <Icon className="size-4.5" strokeWidth={2.3} />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-[18px] font-extrabold leading-snug tracking-[-0.025em] text-ink sm:text-[21px]">
                        {article.title[lang]}
                      </h2>
                      <p className="mt-1 text-[13px] leading-relaxed text-muted">
                        {article.summary[lang]}
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-col gap-3">
                    {article.paragraphs[lang].map((paragraph, index) => (
                      <p
                        key={index}
                        className="text-[13.5px] leading-relaxed text-ink/85 sm:text-[14px]"
                      >
                        {paragraph}
                      </p>
                    ))}
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line/70 pt-3 text-[11px] text-muted">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Clock3 className="size-3" strokeWidth={2.4} aria-hidden="true" />
                      {t.lastVerified}: {article.lastVerified}
                    </span>
                    {article.sources?.map((source, index) => (
                      <a
                        key={source}
                        href={source}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-moss underline-offset-2 hover:underline"
                      >
                        {t.source} {index + 1}
                        <ExternalLink className="size-3" strokeWidth={2.3} aria-hidden="true" />
                      </a>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>

          <div className="pb-10">
            <Link
              href="/guidebook"
              className="inline-flex h-11 items-center gap-2 rounded-full bg-forest px-5 text-[13px] font-bold text-paper transition-colors hover:bg-moss"
            >
              <ArrowLeft className="size-4" strokeWidth={2.5} aria-hidden="true" />
              {t.backToGuide}
            </Link>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
