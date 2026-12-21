import { EDITOR_PICKS } from "@/content/guidebook/moods";
import type { GuideMediaSummary, GuidePlace } from "@/types/guidebook";

export function rankGuidePlaces(
  places: GuidePlace[],
  media: Record<string, GuideMediaSummary>,
): GuidePlace[] {
  const pickIndex = new Map(EDITOR_PICKS.map((slug, index) => [slug, index]));
  return [...places].sort((a, b) => {
    const aPick = pickIndex.get(a.slug);
    const bPick = pickIndex.get(b.slug);
    if (aPick !== undefined && bPick !== undefined) return aPick - bPick;
    if (aPick !== undefined) return -1;
    if (bPick !== undefined) return 1;
    const rating = (media[b.slug]?.rating ?? -1) - (media[a.slug]?.rating ?? -1);
    if (rating !== 0) return rating;
    const reviews =
      (media[b.slug]?.reviewCount ?? -1) - (media[a.slug]?.reviewCount ?? -1);
    if (reviews !== 0) return reviews;
    return a.name.en.localeCompare(b.name.en);
  });
}

export function editorPickPlaces(ranked: GuidePlace[], limit = 10): GuidePlace[] {
  const picks = ranked.filter((place) => EDITOR_PICKS.includes(place.slug));
  return (picks.length >= 3 ? picks : ranked).slice(0, limit);
}
