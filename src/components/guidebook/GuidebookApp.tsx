"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  BedDouble,
  BookOpen,
  CloudRain,
  Compass,
  List,
  Map as MapIcon,
  MapPin,
  Plane,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Signal,
  Smartphone,
  Star,
  TrainFront,
  UsersRound,
  UtensilsCrossed,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import {
  CATEGORY_ACCENT,
  CATEGORY_LABELS,
  GUIDE_CATEGORIES,
  GUIDE_REGIONS,
  PRICE_BAND_LABELS,
  REGION_LABELS,
} from "@/content/guidebook/taxonomy";
import { GUIDE_MOODS, MOOD_LABELS, type GuideMood } from "@/content/guidebook/moods";
import { filterGuidePlaces } from "@/lib/guidebook/filter";
import { formatRating } from "@/lib/guidebook/format";
import { editorPickPlaces, rankGuidePlaces } from "@/lib/guidebook/picks";
import { guideStrings } from "@/lib/guidebook/ui";
import type {
  GuideBasicsArticle,
  GuideCategory,
  GuideLang,
  GuideMediaSummary,
  GuidePlace,
  GuideRegion,
} from "@/types/guidebook";
import { GuideLangToggle } from "./GuideLangToggle";
import { GuideMap, type GuideMapPlace } from "./GuideMap";

const BASIC_ICONS: Record<string, LucideIcon> = {
  plane: Plane,
  train: TrainFront,
  wallet: Wallet,
  smartphone: Smartphone,
  shield: ShieldCheck,
  "cloud-rain": CloudRain,
  users: UsersRound,
  utensils: UtensilsCrossed,
  signal: Signal,
  alert: ShieldAlert,
};

const PAGE_SIZE = 12;

type GuideView = "explore" | "list" | "map";

function regionTestId(region: GuideRegion | "all"): string {
  return `guide-region-${region === "all" ? "all" : region.toLowerCase().replace(/\s+/g, "-")}`;
}

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .map((word) => word.replace(/[^A-Za-z0-9]/g, ""))
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");
}

export interface GuidebookAppProps {
  places: GuidePlace[];
  basics: GuideBasicsArticle[];
  lang: GuideLang;
  media: Record<string, GuideMediaSummary>;
  transitKm: Record<string, number>;
}

export function GuidebookApp({ places, basics, lang, media, transitKm }: GuidebookAppProps) {
  const t = guideStrings(lang);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<GuideCategory | "all">("all");
  const [region, setRegion] = useState<GuideRegion | "all">("all");
  const [mood, setMood] = useState<GuideMood | "all">("all");
  const [view, setView] = useState<GuideView>("explore");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [visible, setVisible] = useState(PAGE_SIZE);

  const filtered = useMemo(
    () => filterGuidePlaces({ category, region, mood, query, transitKm }, places),
    [places, category, region, mood, query, transitKm],
  );

  useEffect(() => {
    setVisible(PAGE_SIZE);
  }, [query, category, region, mood]);

  const ranked = useMemo(() => rankGuidePlaces(filtered, media), [filtered, media]);
  const picks = useMemo(() => editorPickPlaces(ranked, 10), [ranked]);
  const featured = ranked[0] ?? null;

  const listed = ranked.slice(0, visible);
  const remaining = Math.max(0, ranked.length - listed.length);

  const regionDecks = useMemo(() => {
    if (region !== "all") {
      return [{ region, places: ranked.slice(0, 10) }];
    }
    return GUIDE_REGIONS.map((item) => ({
      region: item,
      places: ranked.filter((place) => place.region === item).slice(0, 8),
    })).filter((deck) => deck.places.length > 0);
  }, [ranked, region]);

  const activeSelectedSlug = useMemo(() => {
    if (ranked.length === 0) return null;
    if (selectedSlug && ranked.some((place) => place.slug === selectedSlug)) return selectedSlug;
    return ranked[0].slug;
  }, [ranked, selectedSlug]);

  const markers = useMemo<GuideMapPlace[]>(
    () =>
      filtered.map((place) => ({
        slug: place.slug,
        name: place.name[lang],
        lat: place.lat,
        lng: place.lng,
        category: place.category,
      })),
    [filtered, lang],
  );

  const hasActiveFilters =
    query.trim().length > 0 || category !== "all" || region !== "all" || mood !== "all";
  const resetFilters = () => {
    setQuery("");
    setCategory("all");
    setRegion("all");
    setMood("all");
  };

  return (
    <div lang={lang} data-testid="guidebook-app" className="flex flex-1 flex-col">
      <section className="mx-auto w-full max-w-[1400px] px-3 pt-4 sm:px-6 sm:pt-6 lg:px-8">
        <div className="flex items-start justify-between gap-3">
          <p className="rk-eyebrow pt-1 text-[10px] text-moss">
            {t.masthead} · {t.coverKicker}
          </p>
          <GuideLangToggle lang={lang} />
        </div>
        <h1 className="mt-2 max-w-[24ch] text-[24px] font-extrabold leading-[1.06] tracking-[-0.035em] text-ink sm:text-[34px]">
          {t.coverTitle}
        </h1>
        <p className="mt-2 max-w-[62ch] text-[13px] leading-relaxed text-muted sm:text-[14px]">
          {t.coverBody}
        </p>

        {featured ? (
          <div className="rk-rise mt-4">
            <CoverCard
              place={featured}
              lang={lang}
              strings={t}
              summary={media[featured.slug]}
              pick={picks.some((place) => place.slug === featured.slug)}
            />
          </div>
        ) : null}
      </section>

      <section
        aria-label={t.searchLabel}
        className="mx-auto mt-3 w-full max-w-[1400px] px-3 sm:mt-4 sm:px-6 lg:px-8"
      >
        <div className="rounded-[24px] border border-line bg-card p-3 shadow-panel sm:p-4">
          <label className="relative block">
            <span className="sr-only">{t.searchLabel}</span>
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-moss"
              strokeWidth={2.3}
              aria-hidden="true"
            />
            <input
              type="search"
              data-testid="guide-search-input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t.searchPlaceholder}
              className="h-11 w-full rounded-full border border-line bg-sand/70 pl-10 pr-4 text-[13.5px] text-ink outline-none transition-colors placeholder:text-muted/70 focus:border-forest/40 focus:bg-card"
            />
          </label>

          <div className="mt-3 flex flex-col gap-2">
            <div className="flex items-start gap-2">
              <span className="mt-1.5 w-[58px] shrink-0 text-[10px] font-bold uppercase tracking-[0.1em] text-muted/80">
                {t.moodLabel}
              </span>
              <div className="rk-hscroll flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-1">
                {(["all", ...GUIDE_MOODS] as const).map((item) => {
                  const active = mood === item;
                  return (
                    <button
                      key={item}
                      type="button"
                      data-testid={`guide-mood-${item}`}
                      aria-pressed={active}
                      onClick={() => setMood(item)}
                      className={[
                        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[11.5px] font-bold transition-colors duration-150",
                        active
                          ? "border-forest/25 bg-forest text-paper"
                          : "border-line bg-card text-muted hover:text-ink",
                      ].join(" ")}
                    >
                      {item === "all" ? t.all : MOOD_LABELS[item][lang]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-start gap-2">
              <span className="mt-1.5 w-[58px] shrink-0 text-[10px] font-bold uppercase tracking-[0.1em] text-muted/80">
                {t.filterCategoryLabel}
              </span>
              <div className="rk-hscroll flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-1">
                {(["all", ...GUIDE_CATEGORIES] as const).map((item) => {
                  const active = category === item;
                  const accent = item === "all" ? null : CATEGORY_ACCENT[item];
                  return (
                    <button
                      key={item}
                      type="button"
                      data-testid={`guide-cat-${item}`}
                      aria-pressed={active}
                      onClick={() => setCategory(item)}
                      className={[
                        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[11.5px] font-bold transition-colors duration-150",
                        active
                          ? "border-forest/25 bg-forest text-paper"
                          : "border-line bg-card text-muted hover:text-ink",
                      ].join(" ")}
                    >
                      {accent ? (
                        <span
                          aria-hidden="true"
                          className="size-2 rounded-full"
                          style={{ backgroundColor: active ? "#fffdf9" : accent.color }}
                        />
                      ) : null}
                      {item === "all" ? t.all : CATEGORY_LABELS[item][lang]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-start gap-2">
              <span className="mt-1.5 w-[58px] shrink-0 text-[10px] font-bold uppercase tracking-[0.1em] text-muted/80">
                {t.filterRegionLabel}
              </span>
              <div className="rk-hscroll flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-1">
                {(["all", ...GUIDE_REGIONS] as const).map((item) => {
                  const active = region === item;
                  return (
                    <button
                      key={item}
                      type="button"
                      data-testid={regionTestId(item)}
                      aria-pressed={active}
                      onClick={() => setRegion(item)}
                      className={[
                        "inline-flex h-8 shrink-0 items-center rounded-full border px-3 text-[11.5px] font-bold transition-colors duration-150",
                        active
                          ? "border-moss/30 bg-mint text-forest"
                          : "border-line bg-card text-muted hover:text-ink",
                      ].join(" ")}
                    >
                      {item === "all" ? t.all : REGION_LABELS[item][lang]}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-3">
            <p data-testid="guide-result-count" className="text-[12px] font-bold text-ink/80">
              {t.results(filtered.length)}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {hasActiveFilters ? (
                <button
                  type="button"
                  data-testid="guide-reset-filters"
                  onClick={resetFilters}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-card px-3 text-[11.5px] font-bold text-moss transition-colors hover:text-ink"
                >
                  <RotateCcw className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
                  {t.resetFilters}
                </button>
              ) : null}
              <div
                role="group"
                aria-label={`${t.viewExplore} / ${t.viewList} / ${t.viewMap}`}
                className="inline-flex items-center rounded-full border border-line bg-sand/80 p-1"
              >
                <ViewButton
                  testId="guide-view-explore"
                  active={view === "explore"}
                  onClick={() => setView("explore")}
                  icon={Compass}
                  label={t.viewExplore}
                />
                <ViewButton
                  testId="guide-view-list"
                  active={view === "list"}
                  onClick={() => setView("list")}
                  icon={List}
                  label={t.viewList}
                />
                <ViewButton
                  testId="guide-view-map"
                  active={view === "map"}
                  onClick={() => setView("map")}
                  icon={MapIcon}
                  label={t.viewMap}
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section
        aria-label={t.tabLabel}
        className="mx-auto mt-4 w-full max-w-[1400px] flex-1 px-3 sm:mt-5 sm:px-6 lg:px-8"
      >
        {ranked.length === 0 ? (
          <div
            data-testid="guide-empty"
            className="flex flex-col items-center justify-center rounded-[24px] border border-dashed border-line bg-card px-5 py-12 text-center"
          >
            <span
              className="inline-flex size-12 items-center justify-center rounded-full bg-mint text-forest"
              aria-hidden="true"
            >
              <MapPin className="size-5" strokeWidth={2.2} />
            </span>
            <h2 className="mt-3 text-[17px] font-extrabold tracking-[-0.02em] text-ink">
              {t.emptyTitle}
            </h2>
            <p className="mt-1 max-w-[42ch] text-[13px] leading-relaxed text-muted">
              {t.emptyBody}
            </p>
            <button
              type="button"
              data-testid="guide-empty-reset"
              onClick={resetFilters}
              className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-forest px-4 text-[12.5px] font-bold text-paper"
            >
              <RotateCcw className="size-4" strokeWidth={2.4} aria-hidden="true" />
              {t.resetFilters}
            </button>
          </div>
        ) : view === "explore" ? (
          <div className="flex flex-col gap-7 sm:gap-9">
            {picks.length >= 3 ? (
              <Deck
                title={t.editorPicks}
                body={t.editorPicksBody}
                places={picks}
                lang={lang}
                strings={t}
                media={media}
                pickSlugs={picks.map((place) => place.slug)}
                testId="guide-deck-picks"
              />
            ) : null}

            {regionDecks.map((deck) => (
              <Deck
                key={deck.region}
                title={REGION_LABELS[deck.region][lang]}
                body={t.byRegionBody}
                places={deck.places}
                lang={lang}
                strings={t}
                media={media}
                pickSlugs={picks.map((place) => place.slug)}
                testId={`guide-deck-${deck.region.toLowerCase().replace(/\s+/g, "-")}`}
              />
            ))}

            <div className="flex justify-center">
              <button
                type="button"
                data-testid="guide-show-all"
                onClick={() => setView("list")}
                className="inline-flex h-11 items-center gap-2 rounded-full border border-line bg-card px-5 text-[12.5px] font-bold text-forest shadow-panel transition-colors hover:border-moss/40"
              >
                {t.placesCount(ranked.length)}
                <ArrowRight className="size-4" strokeWidth={2.4} aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : view === "list" ? (
          <div>
            <ul className="grid grid-cols-2 gap-3 sm:gap-3.5 xl:grid-cols-3">
              {listed.map((place) => (
                <li key={place.slug} className="min-w-0">
                  <PlaceCard
                    place={place}
                    lang={lang}
                    strings={t}
                    summary={media[place.slug]}
                    pick={picks.some((item) => item.slug === place.slug)}
                    testId="guide-card"
                    imageAspect="aspect-[4/3]"
                  />
                </li>
              ))}
            </ul>
            <div className="mt-5 flex flex-col items-center gap-1.5">
              {remaining > 0 ? (
                <button
                  type="button"
                  data-testid="guide-load-more"
                  onClick={() => setVisible((count) => Math.min(count + PAGE_SIZE, ranked.length))}
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-forest px-5 text-[12.5px] font-bold text-paper transition-colors hover:bg-moss"
                >
                  {t.loadMore}
                  <span className="rounded-full bg-paper/15 px-2 py-0.5 font-mono text-[10.5px]">
                    {listed.length}/{ranked.length}
                  </span>
                </button>
              ) : (
                <p className="text-[11.5px] font-semibold text-muted">{t.allShown}</p>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div className="min-w-0 overflow-hidden rounded-[24px] border border-line bg-card shadow-panel">
              <GuideMap
                places={markers}
                selectedSlug={activeSelectedSlug}
                onSelect={setSelectedSlug}
                lang={lang}
                className="h-[400px] sm:h-[460px] lg:h-[560px]"
              />
            </div>
            <ul className="rk-scrollbar flex max-h-[560px] flex-col gap-2.5 overflow-y-auto pr-0.5">
              {ranked.map((place) => (
                <li key={place.slug} className="min-w-0">
                  <PlaceRow
                    place={place}
                    lang={lang}
                    summary={media[place.slug]}
                    selected={activeSelectedSlug === place.slug}
                    onFocusRow={() => setSelectedSlug(place.slug)}
                  />
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section
        aria-label={t.basicsTitle}
        className="mx-auto mt-8 w-full max-w-[1400px] px-3 sm:px-6 lg:px-8"
      >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="rk-eyebrow text-[10px] text-moss">{t.basicsTitle}</p>
            <h2 className="mt-1 text-[20px] font-extrabold tracking-[-0.03em] text-ink sm:text-[24px]">
              {t.basicsSubtitle}
            </h2>
          </div>
          <Link
            href="/guidebook/panduan"
            data-testid="guide-basics-link"
            className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-moss underline-offset-2 hover:underline"
          >
            {t.basicsOpen}
            <ArrowRight className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
          </Link>
        </div>
        <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {basics.map((article) => {
            const Icon = BASIC_ICONS[article.icon] ?? BookOpen;
            return (
              <li key={article.slug} className="min-w-0">
                <Link
                  href={`/guidebook/panduan#${article.slug}`}
                  data-testid="guide-basics-card"
                  className="group flex h-full items-start gap-3 rounded-[20px] border border-line bg-card p-3.5 shadow-[0_14px_30px_-26px_rgba(18,33,27,0.5)] transition-colors hover:border-moss/35"
                >
                  <span
                    className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-mint text-forest"
                    aria-hidden="true"
                  >
                    <Icon className="size-4" strokeWidth={2.3} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13.5px] font-bold leading-snug text-ink">
                      {article.title[lang]}
                    </span>
                    <span className="mt-1 block text-[12px] leading-relaxed text-muted">
                      {article.summary[lang]}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <p className="mx-auto mt-6 max-w-[1400px] px-4 pb-6 text-[11.5px] leading-relaxed text-muted sm:px-6 lg:px-8">
        {t.guideNote} {t.mediaSource}.
      </p>
    </div>
  );
}

function ViewButton({
  testId,
  active,
  onClick,
  icon: Icon,
  label,
}: {
  testId: string;
  active: boolean;
  onClick: () => void;
  icon: LucideIcon;
  label: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={active}
      onClick={onClick}
      className={[
        "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-bold transition-colors",
        active ? "bg-card text-ink shadow-sm" : "text-muted hover:text-ink",
      ].join(" ")}
    >
      <Icon className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
      {label}
    </button>
  );
}

function PlaceMedia({
  place,
  lang,
  summary,
  sizes,
  priority = false,
  showCredit = true,
  monogramTop = false,
  showGlyph = true,
}: {
  place: GuidePlace;
  lang: GuideLang;
  summary?: GuideMediaSummary;
  sizes: string;
  priority?: boolean;
  showCredit?: boolean;
  monogramTop?: boolean;
  showGlyph?: boolean;
}) {
  const accent = CATEGORY_ACCENT[place.category];
  if (summary?.photoUrl) {
    return (
      <>
        <Image
          src={summary.photoUrl}
          alt=""
          fill
          sizes={sizes}
          priority={priority}
          unoptimized
          className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
        {showCredit ? (
          <span className="absolute inset-x-1.5 bottom-1.5 truncate rounded-md bg-ink/60 px-1.5 py-0.5 text-[9px] font-medium text-paper/95">
            {tCredit(summary.photoCredit, summary.photoLicense)}
          </span>
        ) : null}
      </>
    );
  }
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 overflow-hidden"
      style={{
        background: `linear-gradient(135deg, ${accent.tint} 0%, #FFFDF9 58%, ${accent.tint} 100%)`,
      }}
    >
      <div
        className="absolute inset-0 opacity-50"
        style={{
          backgroundImage: "radial-gradient(rgba(11,15,13,0.09) 1px, transparent 1.2px)",
          backgroundSize: "18px 18px",
        }}
      />
      <span
        className={`absolute select-none font-black leading-none tracking-tighter ${
          monogramTop
            ? "-right-6 -top-12 text-[190px] sm:-right-10 sm:-top-20 sm:text-[260px]"
            : "-bottom-10 -right-4 text-[150px]"
        }`}
        style={{ color: accent.color, opacity: monogramTop ? 0.2 : 0.18 }}
      >
        {initialsOf(place.name[lang])}
      </span>
      {showGlyph ? (() => {
        const Glyph =
          place.category === "food"
            ? UtensilsCrossed
            : place.category === "accommodation"
              ? BedDouble
              : Compass;
        return (
          <Glyph
            className="absolute left-1/2 top-1/2 size-16 -translate-x-1/2 -translate-y-1/2 sm:size-20"
            style={{ color: accent.color, opacity: 0.28 }}
            strokeWidth={1.1}
          />
        );
      })() : null}
    </div>
  );
}

function tCredit(credit: string | null, license: string | null): string {
  const parts = [`© ${credit ?? "kontributor Wikimedia Commons"}`];
  if (license) parts.push(license);
  parts.push("Wikimedia Commons");
  return parts.join(" · ");
}

function RatingPill({ summary, lang }: { summary?: GuideMediaSummary; lang: GuideLang }) {
  if (!summary?.rating) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-paper/95 px-2 py-1 text-[11px] font-black text-ink shadow-sm">
      <Star className="size-3 fill-ink text-ink" strokeWidth={0} aria-hidden="true" />
      {formatRating(summary.rating, lang)}
    </span>
  );
}

function CoverCard({
  place,
  lang,
  strings,
  summary,
  pick,
}: {
  place: GuidePlace;
  lang: GuideLang;
  strings: ReturnType<typeof guideStrings>;
  summary?: GuideMediaSummary;
  pick: boolean;
}) {
  const accent = CATEGORY_ACCENT[place.category];
  const hasPhoto = Boolean(summary?.photoUrl);
  const chipClass = hasPhoto
    ? "bg-paper/15 text-paper backdrop-blur-sm"
    : "border border-line bg-card/85 text-ink";

  return (
    <Link
      href={`/guidebook/${place.slug}`}
      data-testid="guide-cover"
      className="group relative block min-h-[280px] overflow-hidden rounded-[28px] border border-line shadow-panel sm:min-h-[400px]"
    >
      <PlaceMedia place={place} lang={lang} summary={summary} sizes="(max-width: 640px) 100vw, 1200px" priority showCredit={false} monogramTop showGlyph={false} />
      {!hasPhoto ? (
        <span
          className="rk-eyebrow absolute left-4 top-4 text-[10px] sm:left-7 sm:top-6"
          style={{ color: accent.ink }}
        >
          {CATEGORY_LABELS[place.category][lang]} · {REGION_LABELS[place.region][lang]}
        </span>
      ) : null}
      <div
        aria-hidden="true"
        className={
          hasPhoto
            ? "absolute inset-0 bg-gradient-to-t from-ink/92 via-ink/45 to-ink/5"
            : "absolute inset-0 bg-gradient-to-t from-paper via-paper/70 to-transparent"
        }
      />
      <div className="absolute inset-x-0 bottom-0 p-4 sm:p-7">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.1em] ${chipClass}`}
          >
            {strings.featuredLabel}
          </span>
          {pick ? (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.1em] ${chipClass}`}
            >
              <Star className="size-2.5 fill-current" strokeWidth={0} aria-hidden="true" />
              {strings.editorPicks}
            </span>
          ) : null}
        </div>
        <h2
          className={`mt-2.5 max-w-[20ch] text-[25px] font-extrabold leading-[1.04] tracking-[-0.035em] sm:text-[44px] ${
            hasPhoto ? "text-paper" : "text-ink"
          }`}
        >
          {place.name[lang]}
        </h2>
        <p
          className={`mt-2 max-w-[56ch] text-[12.5px] leading-relaxed sm:text-[14px] ${
            hasPhoto ? "text-paper/80" : "text-muted"
          }`}
        >
          {place.summary[lang]}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${chipClass}`}
          >
            <MapPin className="size-3" strokeWidth={2.4} aria-hidden="true" />
            {place.area[lang]}
          </span>
          <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold ${chipClass}`}>
            {PRICE_BAND_LABELS[place.priceBand][lang]}
          </span>
          {summary?.rating ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-paper px-2.5 py-1 text-[11px] font-black text-ink">
              <Star className="size-3 fill-ink text-ink" strokeWidth={0} aria-hidden="true" />
              {formatRating(summary.rating, lang)}
              {summary.reviewCount ? (
                <span className="font-semibold text-muted">
                  · {summary.reviewCount.toLocaleString(lang === "id" ? "id-ID" : "en-US")}
                </span>
              ) : null}
            </span>
          ) : null}
          {summary?.photoUrl ? (
            <span className={`text-[9.5px] font-medium ${hasPhoto ? "text-paper/70" : "text-muted"}`}>
              {tCredit(summary.photoCredit, summary.photoLicense)}
            </span>
          ) : null}
        </div>
        <span
          className={`mt-4 inline-flex h-11 items-center gap-2 rounded-full px-5 text-[12.5px] font-bold transition-transform group-hover:translate-x-0.5 ${
            hasPhoto ? "bg-paper text-ink" : "bg-forest text-paper"
          }`}
        >
          {strings.openPlace}
          <ArrowRight className="size-4" strokeWidth={2.5} aria-hidden="true" />
        </span>
      </div>
    </Link>
  );
}

function Deck({
  title,
  body,
  places,
  lang,
  strings,
  media,
  pickSlugs,
  testId,
}: {
  title: string;
  body: string;
  places: GuidePlace[];
  lang: GuideLang;
  strings: ReturnType<typeof guideStrings>;
  media: Record<string, GuideMediaSummary>;
  pickSlugs: string[];
  testId: string;
}) {
  return (
    <section aria-label={title} data-testid={testId}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-[18px] font-extrabold tracking-[-0.03em] text-ink sm:text-[22px]">
            {title}
          </h2>
          <p className="mt-0.5 text-[12px] leading-relaxed text-muted">{body}</p>
        </div>
        <span className="rk-eyebrow inline-flex items-center gap-1 text-[9.5px] text-muted/80">
          <ArrowRight className="size-3" strokeWidth={2.4} aria-hidden="true" />
          {strings.swipeHint}
        </span>
      </div>
      <div className="rk-hscroll -mx-3 mt-2.5 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-3 pb-2 sm:mx-0 sm:gap-3 sm:px-0">
        {places.map((place) => (
          <div key={place.slug} className="w-[210px] shrink-0 snap-start sm:w-[244px]">
            <PlaceCard
              place={place}
              lang={lang}
              strings={strings}
              summary={media[place.slug]}
              pick={pickSlugs.includes(place.slug)}
              testId="guide-deck-card"
            />
          </div>
        ))}
      </div>
    </section>
  );
}

function PlaceCard({
  place,
  lang,
  strings,
  summary,
  pick,
  testId,
  imageAspect = "aspect-[4/5]",
}: {
  place: GuidePlace;
  lang: GuideLang;
  strings: ReturnType<typeof guideStrings>;
  summary?: GuideMediaSummary;
  pick: boolean;
  testId: string;
  imageAspect?: string;
}) {
  const accent = CATEGORY_ACCENT[place.category];
  return (
    <Link
      href={`/guidebook/${place.slug}`}
      data-testid={testId}
      data-slug={place.slug}
      className="group flex h-full flex-col overflow-hidden rounded-[22px] border border-line bg-card shadow-[0_16px_34px_-28px_rgba(18,33,27,0.5)] transition-colors hover:border-moss/40"
    >
      <div className={`relative w-full overflow-hidden bg-sand ${imageAspect}`}>
        <PlaceMedia place={place} lang={lang} summary={summary} sizes="(max-width: 640px) 50vw, 244px" />
        <div className="absolute inset-x-2 top-2 flex items-start justify-between gap-1.5">
          <span
            className="inline-flex max-w-[70%] items-center gap-1 truncate rounded-full px-2 py-1 text-[9px] font-black uppercase tracking-[0.07em]"
            style={{ backgroundColor: accent.tint, color: accent.ink }}
          >
            {pick ? strings.editorPicks : CATEGORY_LABELS[place.category][lang]}
          </span>
          <RatingPill summary={summary} lang={lang} />
        </div>
      </div>
      <div className="flex flex-1 flex-col p-3">
        <span className="truncate text-[10px] font-bold uppercase tracking-[0.08em] text-muted/90">
          {REGION_LABELS[place.region][lang]} · {place.area[lang]}
        </span>
        <h3 className="mt-1 line-clamp-2 text-[14.5px] font-extrabold leading-snug tracking-[-0.02em] text-ink group-hover:text-forest">
          {place.name[lang]}
        </h3>
        <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-muted">
          {place.summary[lang]}
        </p>
        <div className="mt-auto flex items-center justify-between gap-2 pt-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-sand/70 px-2 py-0.5 text-[10px] font-bold text-ink/75">
            {PRICE_BAND_LABELS[place.priceBand][lang]}
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-moss">
            {strings.openPlace}
            <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5" strokeWidth={2.5} aria-hidden="true" />
          </span>
        </div>
      </div>
    </Link>
  );
}

function PlaceRow({
  place,
  lang,
  summary,
  selected,
  onFocusRow,
}: {
  place: GuidePlace;
  lang: GuideLang;
  summary?: GuideMediaSummary;
  selected: boolean;
  onFocusRow: () => void;
}) {
  const accent = CATEGORY_ACCENT[place.category];
  return (
    <Link
      href={`/guidebook/${place.slug}`}
      data-testid="guide-map-row"
      data-slug={place.slug}
      onMouseEnter={onFocusRow}
      onFocus={onFocusRow}
      className={[
        "group flex items-center gap-3 rounded-[16px] border bg-card p-2 transition-colors",
        selected ? "border-forest/45 ring-1 ring-forest/20" : "border-line hover:border-moss/35",
      ].join(" ")}
    >
      <span className="relative size-14 shrink-0 overflow-hidden rounded-[12px]">
        <PlaceMedia place={place} lang={lang} summary={summary} sizes="56px" />
        <span
          aria-hidden="true"
          className="absolute left-1 top-1 size-2 rounded-full"
          style={{ backgroundColor: accent.color }}
        />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-bold text-ink">{place.name[lang]}</span>
        <span className="mt-0.5 block truncate text-[10.5px] font-semibold text-muted">
          {place.area[lang]}
        </span>
        <span className="mt-1 flex items-center gap-2 text-[10.5px] text-muted">
          <span className="font-bold text-ink/70">{PRICE_BAND_LABELS[place.priceBand][lang]}</span>
          {summary?.rating ? (
            <span className="inline-flex items-center gap-0.5 font-bold text-ink/70">
              <Star className="size-2.5 fill-ink text-ink" strokeWidth={0} aria-hidden="true" />
              {formatRating(summary.rating, lang)}
            </span>
          ) : null}
        </span>
      </span>
      <ArrowRight className="size-3.5 shrink-0 text-moss" strokeWidth={2.4} aria-hidden="true" />
    </Link>
  );
}
