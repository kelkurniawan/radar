import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Clock3,
  Compass,
  ExternalLink,
  Info,
  MapPin,
  Navigation,
  Route as RouteIcon,
  ShieldCheck,
  Sparkles,
  Star,
  TrainFront,
} from "lucide-react";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { GuideLangToggle } from "@/components/guidebook/GuideLangToggle";
import { GuideMap, type GuideMapPlace } from "@/components/guidebook/GuideMap";
import { GuidePhotoStory } from "@/components/guidebook/GuidePhotoStory";
import {
  CATEGORY_ACCENT,
  CATEGORY_LABELS,
  PRICE_BAND_LABELS,
  REGION_LABELS,
} from "@/content/guidebook/taxonomy";
import {
  getAllPlaces,
  getPlaceBySlug,
  haversineKm,
  nearestTransit,
  nearbyPlaces,
} from "@/lib/guidebook/data";
import { formatRating, formatReviewCount, reviewExcerpt } from "@/lib/guidebook/format";
import { getGuideLangFromCookies } from "@/lib/guidebook/lang";
import { guideStrings } from "@/lib/guidebook/ui";
import { getGuidePlaceDetail } from "@/lib/server/googlePlaces";
import type { GuideLang, GuidePlace } from "@/types/guidebook";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const place = getPlaceBySlug(slug);
  if (!place) return { title: "Panduan — RADAR" };
  return {
    title: `${place.name.en} — Panduan RADAR`,
    description: place.summary.en,
  };
}

const ACCESSIBILITY_LABELS: Record<string, Record<GuideLang, string>> = {
  "wheelchair-ok": { id: "Ramah kursi roda", en: "Wheelchair accessible" },
  "wheelchair-partial": { id: "Akses kursi roda sebagian", en: "Partial wheelchair access" },
  "wheelchair-no": { id: "Tidak ramah kursi roda", en: "Not wheelchair accessible" },
  "stroller-ok": { id: "Ramah kereta bayi", en: "Stroller friendly" },
};

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .map((word) => word.replace(/[^A-Za-z0-9]/g, ""))
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function StarRow({ value }: { value: number }) {
  const filled = Math.round(value);
  return (
    <span role="img" aria-label={`${value} / 5`} className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((slot) => (
        <Star
          key={slot}
          className={slot <= filled ? "size-3.5 fill-ink text-ink" : "size-3.5 fill-none text-line"}
          strokeWidth={slot <= filled ? 0 : 1.6}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

function staysNear(place: GuidePlace, limit = 3): GuidePlace[] {
  const stays = getAllPlaces()
    .filter((item) => item.category === "accommodation" && item.slug !== place.slug)
    .map((item) => ({
      item,
      km: haversineKm(place.lat, place.lng, item.lat, item.lng),
      sameRegion: item.region === place.region,
    }))
    .sort((a, b) => {
      if (a.sameRegion !== b.sameRegion) return a.sameRegion ? -1 : 1;
      return a.km - b.km;
    });
  return stays.slice(0, limit).map((entry) => entry.item);
}

export default async function GuidePlacePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const place = getPlaceBySlug(slug);
  if (!place) notFound();

  const lang = await getGuideLangFromCookies();
  const t = guideStrings(lang);
  const accent = CATEGORY_ACCENT[place.category];
  const transit = nearestTransit(place.lat, place.lng);
  const nearby = nearbyPlaces(place);
  const stays = staysNear(place);
  const detail = await getGuidePlaceDetail(place, lang);
  const photos = detail?.photos ?? [];
  const arrival = transit[0];

  const itinerary = (() => {
    const rankedNear = getAllPlaces()
      .filter((item) => item.slug !== place.slug)
      .map((item) => ({
        item,
        km: haversineKm(place.lat, place.lng, item.lat, item.lng),
      }))
      .sort((a, b) => a.km - b.km);
    const food = rankedNear.find((entry) => entry.item.category === "food")?.item;
    const sight = rankedNear.find((entry) => entry.item.category === "sightseeing")?.item;
    return [food, sight].filter((item): item is GuidePlace => Boolean(item));
  })();

  const mapPlaces: GuideMapPlace[] = [place, ...nearby].map((item) => ({
    slug: item.slug,
    name: item.name[lang],
    lat: item.lat,
    lng: item.lng,
    category: item.category,
  }));

  return (
    <div className="rk-paper flex min-h-dvh flex-col">
      <SiteHeader allowSessionFallback />
      <main lang={lang} data-testid="guide-place-page" className="flex flex-1 flex-col">
        <div className="mx-auto w-full max-w-[1180px] px-3 pt-4 pb-10 sm:px-6 sm:pt-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href="/guidebook"
              data-testid="guide-place-back"
              className="inline-flex items-center gap-1.5 text-[12px] font-bold text-moss underline-offset-2 hover:underline"
            >
              <ArrowLeft className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
              {t.backToGuide}
            </Link>
            <GuideLangToggle lang={lang} />
          </div>

          <div className="mt-3">
            {photos.length > 0 ? (
              <GuidePhotoStory photos={photos} lang={lang} className="rk-rise" />
            ) : (
              <div
                aria-hidden="true"
                className="rk-rise relative h-[130px] overflow-hidden rounded-[26px] border border-line sm:h-[170px]"
                style={{
                  background: `linear-gradient(120deg, ${accent.tint} 0%, #FFFDF9 55%, ${accent.tint} 100%)`,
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
                  className="absolute -right-4 -top-8 select-none text-[180px] font-black leading-none tracking-tighter sm:text-[220px]"
                  style={{ color: accent.color, opacity: 0.14 }}
                >
                  {initialsOf(place.name[lang])}
                </span>
                <span
                  className="rk-eyebrow absolute bottom-4 left-5 text-[10px]"
                  style={{ color: accent.ink }}
                >
                  {CATEGORY_LABELS[place.category][lang]} · {REGION_LABELS[place.region][lang]}
                </span>
              </div>
            )}
          </div>

          <header className="rk-rise relative mt-4 overflow-hidden rounded-[26px] border border-line bg-card p-4 shadow-panel sm:p-7">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-16 -top-20 size-[240px] rounded-full blur-2xl"
              style={{ backgroundColor: accent.tint, opacity: 0.7 }}
            />
            <div className="relative">
              <div className="flex flex-wrap items-center gap-2">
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
                <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-muted">
                  <MapPin className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
                  {place.area[lang]} · {REGION_LABELS[place.region][lang]}
                </span>
              </div>
              <h1 className="mt-2.5 max-w-[24ch] text-[28px] font-extrabold leading-[1.08] tracking-[-0.035em] text-ink sm:text-[40px]">
                {place.name[lang]}
              </h1>
              <p className="mt-3 max-w-[68ch] text-[14px] leading-relaxed text-muted sm:text-[15px]">
                {place.summary[lang]}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex h-8 items-center rounded-full border border-line bg-sand/80 px-3 text-[11.5px] font-bold text-ink/80">
                  {t.priceBand}: {PRICE_BAND_LABELS[place.priceBand][lang]}
                </span>
                {place.hours ? (
                  <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-sand/80 px-3 text-[11.5px] font-semibold text-ink/80">
                    <Clock3 className="size-3.5 text-moss" strokeWidth={2.3} aria-hidden="true" />
                    {place.hours[lang]}
                  </span>
                ) : null}
                <span className="inline-flex h-8 items-center rounded-full border border-line bg-sand/80 px-3 text-[11.5px] font-semibold text-muted">
                  {t.lastVerified}: {place.lastVerified}
                </span>
              </div>

              {detail?.rating ? (
                <div
                  data-testid="guide-rating"
                  className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[18px] border border-line bg-sand/60 px-3.5 py-3"
                >
                  <span className="text-[26px] font-extrabold leading-none tracking-[-0.03em] text-ink">
                    {formatRating(detail.rating, lang)}
                  </span>
                  <StarRow value={detail.rating} />
                  <span className="text-[12px] font-semibold text-muted">
                    {detail.reviewCount
                      ? t.reviewCount(formatReviewCount(detail.reviewCount, lang))
                      : t.ratingLabel}
                  </span>
                  {detail.mapsUrl ? (
                    <a
                      href={detail.mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ml-auto inline-flex items-center gap-1 text-[11.5px] font-bold text-moss underline-offset-2 hover:underline"
                    >
                      {t.openGoogleMaps}
                      <ArrowUpRight className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              ) : null}
            </div>
          </header>

          <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div className="flex min-w-0 flex-col gap-5">
              <section
                aria-labelledby="guide-about-heading"
                className="rounded-[24px] border border-line bg-card p-4 shadow-panel sm:p-6"
              >
                <h2
                  id="guide-about-heading"
                  className="text-[17px] font-extrabold tracking-[-0.025em] text-ink"
                >
                  {t.aboutTitle}
                </h2>
                <p className="mt-2.5 text-[13.5px] leading-relaxed text-ink/85 sm:text-[14.5px]">
                  {place.description[lang]}
                </p>

                <h3 className="mt-5 inline-flex items-center gap-1.5 text-[12px] font-black uppercase tracking-[0.1em] text-moss">
                  <Sparkles className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
                  {t.tips}
                </h3>
                <ul className="mt-2.5 flex flex-col gap-2">
                  {place.tips[lang].map((tip, index) => (
                    <li
                      key={index}
                      className="flex items-start gap-2.5 rounded-[16px] bg-sand px-3.5 py-2.5 text-[13px] leading-relaxed text-ink/85"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-1.5 size-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: accent.color }}
                      />
                      <span className="min-w-0">{tip}</span>
                    </li>
                  ))}
                </ul>

                {place.accessibility && place.accessibility.length > 0 ? (
                  <div className="mt-4 flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-bold text-muted">
                      <ShieldCheck className="size-3.5 text-moss" strokeWidth={2.4} aria-hidden="true" />
                      {t.accessibility}:
                    </span>
                    {place.accessibility.map((key) => (
                      <span
                        key={key}
                        className="inline-flex h-7 items-center rounded-full border border-line bg-sand/70 px-2.5 text-[11px] font-semibold text-ink/75"
                      >
                        {ACCESSIBILITY_LABELS[key]?.[lang] ?? key}
                      </span>
                    ))}
                  </div>
                ) : null}
              </section>

              {detail && detail.reviews.length > 0 ? (
                <section
                  data-testid="guide-reviews"
                  aria-labelledby="guide-reviews-heading"
                  className="rounded-[24px] border border-line bg-card p-4 shadow-panel sm:p-6"
                >
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <div>
                      <h2
                        id="guide-reviews-heading"
                        className="text-[17px] font-extrabold tracking-[-0.025em] text-ink"
                      >
                        {t.reviewsTitle}
                      </h2>
                      <p className="mt-1 text-[12px] leading-relaxed text-muted">{t.reviewsBody}</p>
                    </div>
                    {detail.mapsUrl ? (
                      <a
                        href={detail.mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11.5px] font-bold text-moss underline-offset-2 hover:underline"
                      >
                        {t.openGoogleMaps}
                        <ArrowUpRight className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>
                  <ul className="mt-3.5 flex flex-col gap-2.5">
                    {detail.reviews.map((review, index) => (
                      <li
                        key={`${review.author}-${index}`}
                        className="rounded-[18px] border border-line/80 bg-sand/50 px-3.5 py-3"
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            aria-hidden="true"
                            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-mint text-[12px] font-black text-forest"
                          >
                            {review.author.slice(0, 1).toUpperCase()}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12.5px] font-bold text-ink">
                              {review.author}
                            </span>
                            {review.time ? (
                              <span className="block text-[10.5px] font-semibold text-muted">
                                {review.time}
                              </span>
                            ) : null}
                          </span>
                          {review.rating > 0 ? <StarRow value={review.rating} /> : null}
                        </div>
                        <p className="mt-2 text-[12.5px] leading-relaxed text-ink/85">
                          {reviewExcerpt(review.text)}
                        </p>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 inline-flex items-start gap-1.5 text-[10.5px] leading-snug text-muted/90">
                    <Info className="mt-0.5 size-3 shrink-0" strokeWidth={2.4} aria-hidden="true" />
                    {t.mediaSource}
                  </p>
                </section>
              ) : null}

              {arrival ? (
                <section
                  data-testid="guide-arrival-steps"
                  aria-labelledby="guide-arrival-heading"
                  className="rounded-[24px] border border-line bg-card p-4 shadow-panel sm:p-6"
                >
                  <h2
                    id="guide-arrival-heading"
                    className="text-[17px] font-extrabold tracking-[-0.025em] text-ink"
                  >
                    {t.wayToGoTitle}
                  </h2>
                  <ol className="mt-3 flex flex-col gap-3">
                    <li className="flex gap-3">
                      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-mint text-forest">
                        <TrainFront className="size-4" strokeWidth={2.3} aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[13px] font-bold text-ink">
                          {t.rideStep(arrival.network, arrival.lineName)}
                        </span>
                        <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">
                          {arrival.name}
                        </span>
                      </span>
                    </li>
                    <li className="flex gap-3">
                      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-mint text-forest">
                        <Navigation className="size-4" strokeWidth={2.3} aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[13px] font-bold text-ink">
                          {t.walkStep(arrival.walkMinutes)}
                        </span>
                        <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">
                          {t.walkEstimate(arrival.distanceKm.toFixed(1), arrival.walkMinutes)}
                        </span>
                      </span>
                    </li>
                    <li className="flex gap-3">
                      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-forest text-paper">
                        <MapPin className="size-4" strokeWidth={2.3} aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[13px] font-bold text-ink">
                          {t.arriveStep(place.name[lang])}
                        </span>
                      </span>
                    </li>
                  </ol>
                </section>
              ) : null}

              <section
                aria-labelledby="guide-map-heading"
                className="overflow-hidden rounded-[24px] border border-line bg-card shadow-panel"
              >
                <div className="flex items-center justify-between gap-2 border-b border-line/80 px-4 py-3">
                  <h2
                    id="guide-map-heading"
                    className="inline-flex items-center gap-1.5 text-[13px] font-bold text-ink"
                  >
                    <Compass className="size-4 text-moss" strokeWidth={2.4} aria-hidden="true" />
                    {t.openMap}
                  </h2>
                  <span className="text-[11px] font-semibold text-muted">{place.area[lang]}</span>
                </div>
                <GuideMap
                  places={mapPlaces}
                  selectedSlug={place.slug}
                  lang={lang}
                  className="h-[300px] sm:h-[360px]"
                />
              </section>
            </div>

            <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-24 lg:self-start">
              <section
                data-testid="guide-waytogo"
                aria-labelledby="guide-waytogo-heading"
                className="rounded-[24px] border border-line bg-card p-4 shadow-panel sm:p-5"
              >
                <h2
                  id="guide-waytogo-heading"
                  className="inline-flex items-center gap-1.5 text-[16px] font-extrabold tracking-[-0.025em] text-ink"
                >
                  <RouteIcon className="size-4 text-moss" strokeWidth={2.4} aria-hidden="true" />
                  {t.wayToGoTitle}
                </h2>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">{t.wayToGoBody}</p>
                <Link
                  href={`/routes?to=${encodeURIComponent(place.slug)}`}
                  data-testid="guide-open-routes"
                  className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-forest px-4 text-[13px] font-bold text-paper transition-colors hover:bg-moss"
                >
                  {t.openRoutePlanner}
                  <ArrowRight className="size-4" strokeWidth={2.5} aria-hidden="true" />
                </Link>

                {place.transportNote ? (
                  <div className="mt-3 rounded-[14px] bg-sand px-3.5 py-2.5">
                    <p className="text-[10px] font-black uppercase tracking-[0.1em] text-moss">
                      {t.transportNote}
                    </p>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-ink/85">
                      {place.transportNote[lang]}
                    </p>
                  </div>
                ) : null}

                <h3 className="mt-4 text-[10px] font-black uppercase tracking-[0.1em] text-moss">
                  {t.nearestTransit}
                </h3>
                {transit.length > 0 ? (
                  <ul data-testid="guide-nearest-transit" className="mt-2 flex flex-col gap-2">
                    {transit.map((item) => (
                      <li
                        key={`${item.network}-${item.name}`}
                        className="flex items-start gap-2.5 rounded-[14px] border border-line/80 bg-sand/60 px-3 py-2.5"
                      >
                        <span
                          aria-hidden="true"
                          className="mt-1 size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12.5px] font-bold text-ink">
                            {item.name}
                          </span>
                          <span className="mt-0.5 block text-[11px] font-semibold text-moss">
                            {item.network} · {item.lineName}
                          </span>
                          <span className="mt-0.5 block text-[11px] text-muted">
                            {t.walkEstimate(item.distanceKm.toFixed(1), item.walkMinutes)}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 rounded-[14px] border border-dashed border-line bg-sand/50 px-3 py-2.5 text-[12px] leading-relaxed text-muted">
                    {t.noTransit}
                  </p>
                )}
                <p className="mt-2 inline-flex items-start gap-1.5 text-[10.5px] leading-snug text-muted/90">
                  <Info className="mt-0.5 size-3 shrink-0" strokeWidth={2.4} aria-hidden="true" />
                  {t.nearestTransitDisclaimer}
                </p>
              </section>

              {stays.length > 0 ? (
                <section
                  data-testid="guide-stay"
                  aria-labelledby="guide-stay-heading"
                  className="rounded-[24px] border border-line bg-card p-4 shadow-panel sm:p-5"
                >
                  <h2
                    id="guide-stay-heading"
                    className="text-[16px] font-extrabold tracking-[-0.025em] text-ink"
                  >
                    {t.stayTitle}
                  </h2>
                  <p className="mt-1 text-[12px] leading-relaxed text-muted">{t.stayBody}</p>
                  <ul className="mt-3 flex flex-col gap-2">
                    {stays.map((stay) => (
                      <li key={stay.slug}>
                        <Link
                          href={`/guidebook/${stay.slug}`}
                          data-testid="guide-stay-card"
                          className="group flex items-center gap-2.5 rounded-[14px] border border-line/80 bg-sand/60 px-3 py-2.5 transition-colors hover:border-moss/35"
                        >
                          <span
                            aria-hidden="true"
                            className="size-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: CATEGORY_ACCENT.accommodation.color }}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12.5px] font-bold text-ink group-hover:text-forest">
                              {stay.name[lang]}
                            </span>
                            <span className="mt-0.5 block truncate text-[11px] text-muted">
                              {stay.area[lang]} · {PRICE_BAND_LABELS[stay.priceBand][lang]}
                            </span>
                          </span>
                          <ArrowRight className="size-3.5 shrink-0 text-moss" strokeWidth={2.4} aria-hidden="true" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {place.officialUrl || (place.sources && place.sources.length > 0) ? (
                <section className="rounded-[24px] border border-line bg-card p-4 shadow-panel sm:p-5">
                  {place.officialUrl ? (
                    <a
                      href={place.officialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="guide-official-link"
                      className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full border border-line bg-sand/70 px-4 text-[12.5px] font-bold text-forest transition-colors hover:border-moss/40"
                    >
                      {t.officialPage}
                      <ArrowUpRight className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
                    </a>
                  ) : null}
                  {place.sources && place.sources.length > 0 ? (
                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <span className="text-[10px] font-black uppercase tracking-[0.1em] text-muted">
                        {t.source}
                      </span>
                      {place.sources.map((source) => (
                        <a
                          key={source}
                          href={source}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-moss underline-offset-2 hover:underline"
                        >
                          {hostOf(source)}
                          <ExternalLink className="size-3" strokeWidth={2.3} aria-hidden="true" />
                        </a>
                      ))}
                    </div>
                  ) : null}
                </section>
              ) : null}
            </aside>
          </div>

          {itinerary.length > 0 ? (
            <section data-testid="guide-itinerary" aria-labelledby="guide-itinerary-heading" className="mt-7">
              <h2
                id="guide-itinerary-heading"
                className="text-[18px] font-extrabold tracking-[-0.03em] text-ink sm:text-[22px]"
              >
                {t.itineraryTitle}
              </h2>
              <p className="mt-0.5 text-[12px] leading-relaxed text-muted">{t.itineraryBody}</p>
              <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {itinerary.map((item) => {
                  const itemAccent = CATEGORY_ACCENT[item.category];
                  return (
                    <li key={item.slug} className="min-w-0">
                      <Link
                        href={`/guidebook/${item.slug}`}
                        className="group flex h-full flex-col rounded-[20px] border border-line bg-card p-3.5 shadow-[0_14px_30px_-26px_rgba(18,33,27,0.5)] transition-colors hover:border-moss/35"
                      >
                        <span
                          className="inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-0.5 text-[9.5px] font-black uppercase tracking-[0.08em]"
                          style={{ backgroundColor: itemAccent.tint, color: itemAccent.ink }}
                        >
                          {CATEGORY_LABELS[item.category][lang]}
                        </span>
                        <span className="mt-2 text-[14px] font-bold leading-snug text-ink group-hover:text-forest">
                          {item.name[lang]}
                        </span>
                        <span className="mt-0.5 text-[11px] font-semibold text-muted">
                          {item.area[lang]} · {PRICE_BAND_LABELS[item.priceBand][lang]}
                        </span>
                        <span className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-muted">
                          {item.summary[lang]}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {nearby.length > 0 ? (
            <section aria-labelledby="guide-nearby-heading" className="mt-7">
              <h2
                id="guide-nearby-heading"
                className="text-[18px] font-extrabold tracking-[-0.03em] text-ink sm:text-[22px]"
              >
                {t.nearbyTitle}
              </h2>
              <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {nearby.map((item) => {
                  const itemAccent = CATEGORY_ACCENT[item.category];
                  return (
                    <li key={item.slug} className="min-w-0">
                      <Link
                        href={`/guidebook/${item.slug}`}
                        data-testid="guide-nearby-card"
                        className="group flex h-full flex-col rounded-[20px] border border-line bg-card p-3.5 shadow-[0_14px_30px_-26px_rgba(18,33,27,0.5)] transition-colors hover:border-moss/35"
                      >
                        <span
                          className="inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-0.5 text-[9.5px] font-black uppercase tracking-[0.08em]"
                          style={{ backgroundColor: itemAccent.tint, color: itemAccent.ink }}
                        >
                          {CATEGORY_LABELS[item.category][lang]}
                        </span>
                        <span className="mt-2 text-[13.5px] font-bold leading-snug text-ink group-hover:text-forest">
                          {item.name[lang]}
                        </span>
                        <span className="mt-0.5 text-[11px] font-semibold text-muted">
                          {item.area[lang]}
                        </span>
                        <span className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-muted">
                          {item.summary[lang]}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
