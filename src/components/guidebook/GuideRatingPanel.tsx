"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Info, LogIn, Star } from "lucide-react";
import { formatRating, formatRelativeTime, formatReviewCount } from "@/lib/guidebook/format";
import { guideStrings } from "@/lib/guidebook/ui";
import type { GuideCommunityReview, GuideLang } from "@/types/guidebook";

const TEXT_MAX = 280;

export interface GuideRatingPanelProps {
  slug: string;
  lang: GuideLang;
  rating: number | null;
  reviewCount: number;
  reviews: GuideCommunityReview[];
  mine: { rating: number; text: string } | null;
  signedIn: boolean;
  signInHref: string;
}

function Stars({ value, size = "size-3.5" }: { value: number; size?: string }) {
  const filled = Math.round(value);
  return (
    <span role="img" aria-label={`${value} / 5`} className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((slot) => (
        <Star
          key={slot}
          className={slot <= filled ? `${size} fill-ink text-ink` : `${size} fill-none text-line`}
          strokeWidth={slot <= filled ? 0 : 1.6}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

export function GuideRatingPanel({
  slug,
  lang,
  rating,
  reviewCount,
  reviews,
  mine,
  signedIn,
  signInHref,
}: GuideRatingPanelProps) {
  const t = guideStrings(lang);
  const router = useRouter();
  const [stars, setStars] = useState(mine?.rating ?? 0);
  const [hover, setHover] = useState(0);
  const [text, setText] = useState(mine?.text ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  const shown = hover || stars;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    if (stars < 1) {
      setError(t.rateNeedStar);
      setSaved(false);
      return;
    }
    setSubmitting(true);
    setError("");
    setSaved(false);
    try {
      const response = await fetch("/api/guide/ratings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, rating: stars, text }),
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (!response.ok) {
        setError(payload?.error?.message ?? t.rateError);
        return;
      }
      setSaved(true);
      setText((value) => value.replace(/\s+/g, " ").trim());
      router.refresh();
    } catch {
      setError(t.rateError);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      id="guide-reviews"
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
        {rating !== null ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-sand/70 px-2.5 py-1 text-[11.5px] font-bold text-ink">
            <Star className="size-3 fill-ink text-ink" strokeWidth={0} aria-hidden="true" />
            {formatRating(rating, lang)}
            <span className="font-semibold text-muted">
              · {t.reviewCount(formatReviewCount(reviewCount, lang))}
            </span>
          </span>
        ) : (
          <span className="rounded-full border border-line bg-sand/70 px-2.5 py-1 text-[11px] font-semibold text-muted">
            {t.noRating}
          </span>
        )}
      </div>

      <div className="mt-4 rounded-[18px] border border-line/80 bg-sand/50 p-3.5 sm:p-4">
        <h3 className="text-[13.5px] font-extrabold tracking-[-0.015em] text-ink">{t.rateTitle}</h3>
        {signedIn ? (
          <form onSubmit={submit} noValidate data-testid="guide-rating-form">
            <p className="mt-1 text-[12px] leading-relaxed text-muted">{t.rateBody}</p>
            {mine ? (
              <p
                data-testid="guide-your-rating"
                className="mt-2 inline-flex items-center rounded-full bg-mint px-2.5 py-1 text-[11px] font-bold text-forest"
              >
                {t.yourRating(mine.rating)}
              </p>
            ) : null}
            <div
              role="group"
              aria-label={t.rateStarsLabel}
              className="mt-3 flex items-center gap-1"
              onMouseLeave={() => setHover(0)}
            >
              {[1, 2, 3, 4, 5].map((slot) => (
                <button
                  key={slot}
                  type="button"
                  data-testid={`guide-star-${slot}`}
                  aria-label={`${slot} / 5`}
                  aria-pressed={stars === slot}
                  onMouseEnter={() => setHover(slot)}
                  onFocus={() => setHover(slot)}
                  onBlur={() => setHover(0)}
                  onClick={() => {
                    setStars(slot);
                    setSaved(false);
                    setError("");
                  }}
                  className="inline-flex size-9 items-center justify-center rounded-full transition-colors hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
                >
                  <Star
                    className={
                      slot <= shown ? "size-6 fill-ink text-ink" : "size-6 fill-none text-muted/50"
                    }
                    strokeWidth={slot <= shown ? 0 : 1.6}
                    aria-hidden="true"
                  />
                </button>
              ))}
            </div>

            <label htmlFor="guide-review-text" className="mt-3 block text-[11.5px] font-bold text-ink/80">
              {t.rateTextLabel}
            </label>
            <textarea
              id="guide-review-text"
              data-testid="guide-review-text"
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setSaved(false);
              }}
              maxLength={TEXT_MAX}
              rows={3}
              placeholder={t.rateTextPlaceholder}
              className="mt-1.5 w-full resize-y rounded-[14px] border border-line bg-card px-3 py-2.5 text-[12.5px] leading-relaxed text-ink outline-none transition-colors placeholder:text-muted/70 focus:border-forest/40"
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10.5px] text-muted">
                {text.length}/{TEXT_MAX}
              </span>
              <button
                type="submit"
                data-testid="guide-rating-submit"
                disabled={submitting}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-forest px-4 text-[12.5px] font-bold text-paper transition-colors hover:bg-moss disabled:opacity-60"
              >
                {submitting ? t.rateSaving : mine ? t.rateUpdate : t.rateSubmit}
              </button>
            </div>
            <p aria-live="polite" className="mt-2 text-[11.5px] leading-snug">
              {error ? (
                <span data-testid="guide-rating-error" className="font-semibold text-[#B3261E]">
                  {error}
                </span>
              ) : saved ? (
                <span data-testid="guide-rating-saved" className="font-semibold text-forest">
                  {t.rateSaved}
                </span>
              ) : null}
            </p>
          </form>
        ) : (
          <div className="mt-1">
            <p className="text-[12px] leading-relaxed text-muted">{t.signInToRateBody}</p>
            <Link
              href={signInHref}
              data-testid="guide-rating-signin"
              className="mt-2.5 inline-flex h-10 items-center gap-2 rounded-full bg-forest px-4 text-[12.5px] font-bold text-paper transition-colors hover:bg-moss"
            >
              <LogIn className="size-4" strokeWidth={2.4} aria-hidden="true" />
              {t.signInToRate}
            </Link>
          </div>
        )}
      </div>

      {reviews.length > 0 ? (
        <ul data-testid="guide-reviews-list" className="mt-3.5 flex flex-col gap-2.5">
          {reviews.map((review) => (
            <li
              key={review.id}
              data-testid="guide-review-item"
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
                  <span className="block text-[10.5px] font-semibold text-muted">
                    {formatRelativeTime(review.createdAt, lang)}
                  </span>
                </span>
                <Stars value={review.rating} />
              </div>
              <p className="mt-2 whitespace-pre-line break-words text-[12.5px] leading-relaxed text-ink/85">
                {review.text}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p
          data-testid="guide-reviews-empty"
          className="mt-3.5 rounded-[16px] border border-dashed border-line bg-sand/40 px-3.5 py-3 text-[12px] leading-relaxed text-muted"
        >
          {t.reviewsEmpty}
        </p>
      )}

      <p className="mt-3 inline-flex items-start gap-1.5 text-[10.5px] leading-snug text-muted/90">
        <Info className="mt-0.5 size-3 shrink-0" strokeWidth={2.4} aria-hidden="true" />
        {t.mediaSource}
      </p>
    </section>
  );
}
