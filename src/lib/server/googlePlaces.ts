import "server-only";

import placeIdsJson from "@/content/guidebook/google-place-ids.json";
import type {
  GuideLang,
  GuideMediaSummary,
  GuidePlace,
  GuidePlaceDetail,
  GuideReviewItem,
} from "@/types/guidebook";

const PLACE_IDS = placeIdsJson as Record<string, string>;

const FIELD_MASK = [
  "id",
  "rating",
  "userRatingCount",
  "photos",
  "reviews",
  "googleMapsUri",
].join(",");

/** Google allows caching place content for at most 30 days; stay well below that. */
const REVALIDATE_SECONDS = 60 * 60 * 24 * 7;

const CARD_PHOTO_WIDTH = 720;
const DETAIL_PHOTO_WIDTH = 1200;

interface GooglePhoto {
  name?: string;
  authorAttributions?: { displayName?: string }[];
}

interface GoogleReview {
  rating?: number;
  text?: { text?: string };
  authorAttribution?: { displayName?: string };
  relativePublishTimeDescription?: string;
}

interface GooglePlacePayload {
  id?: string;
  rating?: number;
  userRatingCount?: number;
  googleMapsUri?: string;
  photos?: GooglePhoto[];
  reviews?: GoogleReview[];
}

export function isGoogleGuideEnabled(): boolean {
  return Boolean(process.env.GOOGLE_PLACES_API_KEY);
}

export function photoProxyUrl(name: string, width: number): string {
  return `/api/guide/photo?name=${encodeURIComponent(name)}&w=${width}`;
}

async function requestPlace(placeId: string, lang: GuideLang): Promise<GooglePlacePayload | null> {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) return null;
  try {
    const response = await fetch(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=${lang}`,
      {
        headers: {
          "X-Goog-Api-Key": key,
          "X-Goog-FieldMask": FIELD_MASK,
        },
        next: { revalidate: REVALIDATE_SECONDS },
      },
    );
    if (!response.ok) return null;
    return (await response.json()) as GooglePlacePayload;
  } catch {
    return null;
  }
}

function summaryOf(payload: GooglePlacePayload | null): GuideMediaSummary | null {
  if (!payload) return null;
  const photo = payload.photos?.find((item) => typeof item.name === "string" && item.name.length > 0);
  return {
    rating: typeof payload.rating === "number" ? payload.rating : null,
    reviewCount: typeof payload.userRatingCount === "number" ? payload.userRatingCount : null,
    photoUrl: photo?.name ? photoProxyUrl(photo.name, CARD_PHOTO_WIDTH) : null,
    photoCredit: photo?.authorAttributions?.[0]?.displayName ?? null,
    mapsUrl: payload.googleMapsUri ?? null,
  };
}

function reviewsOf(payload: GooglePlacePayload, limit: number): GuideReviewItem[] {
  const items: GuideReviewItem[] = [];
  for (const review of payload.reviews ?? []) {
    const text = review.text?.text?.trim();
    const author = review.authorAttribution?.displayName?.trim();
    if (!text || !author || text.length < 20) continue;
    items.push({
      author,
      rating: typeof review.rating === "number" ? review.rating : 0,
      time: review.relativePublishTimeDescription?.trim() ?? "",
      text,
    });
    if (items.length >= limit) break;
  }
  return items;
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index]);
    }
  });
  await Promise.all(runners);
  return results;
}

export async function getGuideMediaSummaries(
  places: GuidePlace[],
  lang: GuideLang,
): Promise<Record<string, GuideMediaSummary>> {
  if (!isGoogleGuideEnabled()) return {};
  const targets = places.filter((place) => PLACE_IDS[place.slug]);
  const payloads = await mapLimit(targets, 6, (place) =>
    requestPlace(PLACE_IDS[place.slug], lang),
  );
  const result: Record<string, GuideMediaSummary> = {};
  targets.forEach((place, index) => {
    const summary = summaryOf(payloads[index] ?? null);
    if (summary && (summary.rating !== null || summary.photoUrl)) {
      result[place.slug] = summary;
    }
  });
  return result;
}

export async function getGuidePlaceDetail(
  place: GuidePlace,
  lang: GuideLang,
): Promise<GuidePlaceDetail | null> {
  const placeId = PLACE_IDS[place.slug];
  if (!placeId || !isGoogleGuideEnabled()) return null;
  const payload = await requestPlace(placeId, lang);
  const summary = summaryOf(payload);
  if (!payload || !summary) return null;

  const photos = (payload.photos ?? [])
    .filter((photo) => typeof photo.name === "string" && photo.name.length > 0)
    .slice(0, 6)
    .map((photo) => ({
      url: photoProxyUrl(photo.name as string, DETAIL_PHOTO_WIDTH),
      credit: photo.authorAttributions?.[0]?.displayName ?? null,
    }));

  return {
    ...summary,
    photos,
    reviews: reviewsOf(payload, 3),
  };
}
