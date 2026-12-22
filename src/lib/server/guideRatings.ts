import { randomUUID } from "node:crypto";
import { getAllPlaces, getPlaceBySlug } from "@/lib/guidebook/data";
import { getPlacePhotos } from "@/lib/guidebook/photos";
import {
  GUIDE_REVIEW_TEXT_MAX,
  isValidRating,
  reviewsForPlace,
  summarizeRatings,
} from "@/lib/guidebook/ratings";
import { apiError } from "@/lib/server/http";
import { readStoreData, withStoreTransaction } from "@/lib/server/store";
import type {
  GuideCommunityReview,
  GuideMediaSummary,
  GuideRatingSummary,
} from "@/types/guidebook";

export interface GuidePlaceRatingState {
  rating: number | null;
  reviewCount: number;
  reviews: GuideCommunityReview[];
  mine: { rating: number; text: string } | null;
}

export interface SavedGuideRating {
  placeSlug: string;
  rating: number;
  text: string;
  updatedAt: string;
}

function authorLookup(users: { id: string; name: string }[]): (userId: string) => string {
  const names = new Map(users.map((user) => [user.id, user.name]));
  return (userId) => names.get(userId)?.trim() || "Warga RADAR";
}

/** Card summaries for the edition page: first Commons photo plus community rating. */
export async function getGuideMediaSummaries(): Promise<Record<string, GuideMediaSummary>> {
  let ratings: Record<string, GuideRatingSummary> = {};
  try {
    ratings = summarizeRatings((await readStoreData()).guideRatings);
  } catch {
    ratings = {};
  }
  const result: Record<string, GuideMediaSummary> = {};
  for (const place of getAllPlaces()) {
    const photo = getPlacePhotos(place.slug)[0] ?? null;
    const rating = ratings[place.slug] ?? null;
    if (!photo && !rating) continue;
    result[place.slug] = {
      rating: rating?.rating ?? null,
      reviewCount: rating?.reviewCount ?? null,
      photoUrl: photo?.url ?? null,
      photoCredit: photo?.credit ?? null,
      photoLicense: photo?.license ?? null,
    };
  }
  return result;
}

export async function getGuidePlaceRatingState(
  slug: string,
  viewerId: string | null,
): Promise<GuidePlaceRatingState> {
  try {
    const data = await readStoreData();
    const summary = summarizeRatings(data.guideRatings)[slug];
    const mineRecord = viewerId
      ? data.guideRatings.find(
          (record) => record.placeSlug === slug && record.userId === viewerId,
        )
      : undefined;
    return {
      rating: summary?.rating ?? null,
      reviewCount: summary?.reviewCount ?? 0,
      reviews: reviewsForPlace(data.guideRatings, slug, authorLookup(data.users)),
      mine: mineRecord ? { rating: mineRecord.rating, text: mineRecord.text } : null,
    };
  } catch {
    return { rating: null, reviewCount: 0, reviews: [], mine: null };
  }
}

export async function saveGuideRating(
  userId: string,
  body: Record<string, unknown>,
): Promise<SavedGuideRating> {
  const slug = typeof body.slug === "string" ? body.slug.trim() : "";
  if (!slug || !getPlaceBySlug(slug)) {
    throw apiError(400, "VALIDATION_ERROR", "Tempat tidak dikenal.", "slug");
  }
  if (!isValidRating(body.rating)) {
    throw apiError(400, "VALIDATION_ERROR", "Pilih 1 sampai 5 bintang.", "rating");
  }
  const rawText = body.text === undefined || body.text === null ? "" : body.text;
  if (typeof rawText !== "string") {
    throw apiError(400, "VALIDATION_ERROR", "Ulasan harus berupa teks.", "text");
  }
  const text = rawText.replace(/\s+/g, " ").trim();
  if (text.length > GUIDE_REVIEW_TEXT_MAX) {
    throw apiError(
      400,
      "VALIDATION_ERROR",
      `Ulasan maksimal ${GUIDE_REVIEW_TEXT_MAX} karakter.`,
      "text",
    );
  }
  const rating = body.rating;

  return withStoreTransaction((data) => {
    const now = new Date().toISOString();
    const existing = data.guideRatings.find(
      (record) => record.placeSlug === slug && record.userId === userId,
    );
    if (existing) {
      existing.rating = rating;
      existing.text = text;
      existing.updatedAt = now;
      return {
        placeSlug: slug,
        rating: existing.rating,
        text: existing.text,
        updatedAt: existing.updatedAt,
      };
    }
    const record = {
      id: randomUUID(),
      placeSlug: slug,
      userId,
      rating,
      text,
      createdAt: now,
      updatedAt: now,
    };
    data.guideRatings.push(record);
    return {
      placeSlug: slug,
      rating: record.rating,
      text: record.text,
      updatedAt: record.updatedAt,
    };
  });
}
