"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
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
import { filterGuidePlaces } from "@/lib/guidebook/filter";
import { guideStrings } from "@/lib/guidebook/ui";
import type {
  GuideBasicsArticle,
  GuideCategory,
  GuideLang,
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

function regionTestId(region: GuideRegion | "all"): string {
  return `guide-region-${region === "all" ? "all" : region.toLowerCase().replace(/\s+/g, "-")}`;
}

export interface GuidebookAppProps {
  places: GuidePlace[];
  basics: GuideBasicsArticle[];
  lang: GuideLang;
}

export function GuidebookApp({ places, basics, lang }: GuidebookAppProps) {
  const t = guideStrings(lang);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<GuideCategory | "all">("all");
  const [region, setRegion] = useState<GuideRegion | "all">("all");
  const [view, setView] = useState<"list" | "map">("list");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);

  const filtered = useMemo(
    () => filterGuidePlaces({ category, region, query }, places),
    [places, category, region, query],
  );

  const activeSelectedSlug = useMemo(() => {
    if (filtered.length === 0) return null;
    if (selectedSlug && filtered.some((place) => place.slug === selectedSlug)) return selectedSlug;
    return filtered[0].slug;
  }, [filtered, selectedSlug]);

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

  const hasActiveFilters = query.trim().length > 0 || category !== "all" || region !== "all";
  const resetFilters = () => {
    setQuery("");
    setCategory("all");
    setRegion("all");
  };

  return (
    <div lang={lang} data-testid="guidebook-app" className="flex flex-1 flex-col">
      <section className="mx-auto w-full max-w-[1400px] px-3 pt-4 sm:px-6 sm:pt-6 lg:px-8">
        <div className="rk-rise relative overflow-hidden rounded-[28px] border border-line bg-card px-4 py-5 shadow-panel sm:px-7 sm:py-7">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-20 size-[280px] rounded-full bg-mint/70 blur-2xl"
          />
          <div className="relative flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="rk-eyebrow inline-flex items-center gap-1.5 text-[10px] text-moss">
                <Compass className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
                {t.heroEyebrow}
              </p>
              <h1 className="mt-2 max-w-[22ch] text-[26px] font-extrabold leading-[1.08] tracking-[-0.035em] text-ink sm:text-[36px]">
                {t.heroTitle}
              </h1>
              <p className="mt-3 max-w-[62ch] text-[13.5px] leading-relaxed text-muted sm:text-[14.5px]">
                {t.heroBody}
              </p>
            </div>
            <div className="flex flex-col items-end gap-2">
              <GuideLangToggle lang={lang} />
            </div>
          </div>
          <div className="relative mt-5 flex flex-wrap gap-2">
            <Link
              href="/guidebook/panduan"
              data-testid="guide-basics-link"
              className="inline-flex h-10 items-center gap-2 rounded-full bg-forest px-4 text-[12.5px] font-bold text-paper transition-colors hover:bg-moss"
            >
              <BookOpen className="size-4" strokeWidth={2.3} aria-hidden="true" />
              {t.basicsTitle}
              <ArrowRight className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <section
        aria-label={t.searchLabel}
        className="mx-auto mt-4 w-full max-w-[1400px] px-3 sm:mt-5 sm:px-6 lg:px-8"
      >
        <div className="rounded-[24px] border border-line bg-card p-3.5 shadow-panel sm:p-4">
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
            <div className="flex items-center gap-2">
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
                aria-label={`${t.viewList} / ${t.viewMap}`}
                className="inline-flex items-center rounded-full border border-line bg-sand/80 p-1"
              >
                <button
                  type="button"
                  data-testid="guide-view-list"
                  aria-pressed={view === "list"}
                  onClick={() => setView("list")}
                  className={[
                    "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-bold transition-colors",
                    view === "list" ? "bg-card text-ink shadow-sm" : "text-muted hover:text-ink",
                  ].join(" ")}
                >
                  <List className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
                  {t.viewList}
                </button>
                <button
                  type="button"
                  data-testid="guide-view-map"
                  aria-pressed={view === "map"}
                  onClick={() => setView("map")}
                  className={[
                    "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-bold transition-colors",
                    view === "map" ? "bg-card text-ink shadow-sm" : "text-muted hover:text-ink",
                  ].join(" ")}
                >
                  <MapIcon className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
                  {t.viewMap}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section
        aria-label={t.tabLabel}
        className="mx-auto mt-4 w-full max-w-[1400px] flex-1 px-3 sm:mt-5 sm:px-6 lg:px-8"
      >
        {filtered.length === 0 ? (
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
        ) : view === "list" ? (
          <ul className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((place) => (
              <li key={place.slug} className="min-w-0">
                <GuideCard place={place} lang={lang} strings={t} />
              </li>
            ))}
          </ul>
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
            <ul className="rk-hscroll flex max-h-[560px] flex-col gap-2.5 overflow-y-auto pr-0.5">
              {filtered.map((place) => (
                <li key={place.slug} className="min-w-0">
                  <GuideCard
                    place={place}
                    lang={lang}
                    strings={t}
                    compact
                    selected={activeSelectedSlug === place.slug}
                    onFocusCard={() => setSelectedSlug(place.slug)}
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
        {t.guideNote}
      </p>
    </div>
  );
}

function GuideCard({
  place,
  lang,
  strings,
  compact = false,
  selected = false,
  onFocusCard,
}: {
  place: GuidePlace;
  lang: GuideLang;
  strings: ReturnType<typeof guideStrings>;
  compact?: boolean;
  selected?: boolean;
  onFocusCard?: () => void;
}) {
  const accent = CATEGORY_ACCENT[place.category];
  return (
    <Link
      href={`/guidebook/${place.slug}`}
      data-testid="guide-card"
      data-slug={place.slug}
      onMouseEnter={onFocusCard}
      onFocus={onFocusCard}
      className={[
        "group flex h-full flex-col rounded-[22px] border bg-card p-4 transition-all duration-150",
        selected
          ? "border-forest/45 shadow-[0_18px_36px_-26px_rgba(21,63,53,0.6)] ring-1 ring-forest/20"
          : "border-line shadow-[0_16px_34px_-28px_rgba(18,33,27,0.5)] hover:border-moss/35",
      ].join(" ")}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.08em]"
          style={{ backgroundColor: accent.tint, color: accent.ink }}
        >
          <span
            aria-hidden="true"
            className="size-1.5 rounded-full"
            style={{ backgroundColor: accent.color }}
          />
          {CATEGORY_LABELS[place.category][lang]}
        </span>
        <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-muted">
          <MapPin className="size-3" strokeWidth={2.4} aria-hidden="true" />
          {REGION_LABELS[place.region][lang]}
        </span>
      </div>
      <h3 className="mt-2.5 text-[16px] font-extrabold leading-snug tracking-[-0.02em] text-ink group-hover:text-forest">
        {place.name[lang]}
      </h3>
      <p className="mt-0.5 text-[11.5px] font-semibold text-muted/90">{place.area[lang]}</p>
      <p
        className={[
          "mt-2 text-[12.5px] leading-relaxed text-muted",
          compact ? "line-clamp-2" : "line-clamp-3",
        ].join(" ")}
      >
        {place.summary[lang]}
      </p>
      <div className="mt-auto flex items-center justify-between gap-2 pt-3">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-sand/70 px-2.5 py-1 text-[10.5px] font-bold text-ink/75">
          {PRICE_BAND_LABELS[place.priceBand][lang]}
        </span>
        <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-moss">
          {strings.openPlace}
          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" strokeWidth={2.5} aria-hidden="true" />
        </span>
      </div>
    </Link>
  );
}
