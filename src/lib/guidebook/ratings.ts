import type { GuideCommunityReview, GuideRatingSummary } from "@/types/guidebook";

export const GUIDE_RATING_MIN = 1;
export const GUIDE_RATING_MAX = 5;
export const GUIDE_REVIEW_TEXT_MAX = 280;
export const GUIDE_REVIEWS_LIMIT = 4;

export interface GuideRatingRecord {
  id: string;
  placeSlug: string;
  userId: string;
  rating: number;
  text: string;
  createdAt: string;
  updatedAt: string;
}

export function summarizeRatings(
  records: readonly GuideRatingRecord[],
): Record<string, GuideRatingSummary> {
  const buckets = new Map<string, { sum: number; count: number }>();
  for (const record of records) {
    if (!isValidRating(record.rating)) continue;
    const bucket = buckets.get(record.placeSlug) ?? { sum: 0, count: 0 };
    bucket.sum += record.rating;
    bucket.count += 1;
    buckets.set(record.placeSlug, bucket);
  }
  const result: Record<string, GuideRatingSummary> = {};
  for (const [slug, bucket] of buckets) {
    result[slug] = {
      rating: Math.round((bucket.sum / bucket.count) * 10) / 10,
      reviewCount: bucket.count,
    };
  }
  return result;
}

export function reviewsForPlace(
  records: readonly GuideRatingRecord[],
  slug: string,
  authorOf: (userId: string) => string,
  limit = GUIDE_REVIEWS_LIMIT,
): GuideCommunityReview[] {
  return records
    .filter((record) => record.placeSlug === slug && record.text.trim().length > 0)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, limit)
    .map((record) => ({
      id: record.id,
      author: authorOf(record.userId),
      rating: record.rating,
      text: record.text.trim(),
      createdAt: record.createdAt,
    }));
}

export function isValidRating(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= GUIDE_RATING_MIN &&
    value <= GUIDE_RATING_MAX
  );
}
