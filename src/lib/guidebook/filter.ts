import {
  MOOD_TAGS,
  TRANSIT_FRIENDLY_KM,
  type GuideMood,
} from "@/content/guidebook/moods";
import type { GuideCategory, GuidePlace, GuideRegion } from "@/types/guidebook";

export interface GuidePlaceFilters {
  category?: GuideCategory | "all";
  region?: GuideRegion | "all";
  mood?: GuideMood | "all";
  query?: string;
  /** Nearest public-transport distance per slug, used by the transit mood. */
  transitKm?: Record<string, number>;
}

export function normalize(value: string): string {
  return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function searchablePlaceText(place: GuidePlace): string {
  return normalize(
    [
      place.name.id,
      place.name.en,
      place.summary.id,
      place.summary.en,
      place.area.id,
      place.area.en,
      place.region,
      place.subcategory,
      ...(place.tags ?? []),
    ].join(" "),
  );
}

export function matchesMood(
  place: GuidePlace,
  mood: GuideMood,
  transitKm: Record<string, number> = {},
): boolean {
  if (mood === "budget") {
    return place.priceBand === "free" || place.priceBand === "cheap";
  }
  if (mood === "transit") {
    const km = transitKm[place.slug];
    return typeof km === "number" && km <= TRANSIT_FRIENDLY_KM;
  }
  const tags = place.tags ?? [];
  return MOOD_TAGS[mood].some((tag) => tags.includes(tag));
}

export function filterGuidePlaces(
  filters: GuidePlaceFilters = {},
  places: GuidePlace[],
): GuidePlace[] {
  const category = filters.category && filters.category !== "all" ? filters.category : null;
  const region = filters.region && filters.region !== "all" ? filters.region : null;
  const mood = filters.mood && filters.mood !== "all" ? filters.mood : null;
  const transitKm = filters.transitKm ?? {};
  const terms = normalize(filters.query ?? "")
    .split(/\s+/)
    .map((term) => term.trim())
    .filter(Boolean);

  return places.filter((place) => {
    if (category && place.category !== category) return false;
    if (region && place.region !== region) return false;
    if (mood && !matchesMood(place, mood, transitKm)) return false;
    if (terms.length === 0) return true;
    const haystack = searchablePlaceText(place);
    return terms.every((term) => haystack.includes(term));
  });
}
