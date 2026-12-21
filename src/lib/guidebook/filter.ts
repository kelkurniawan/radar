import type { GuideCategory, GuidePlace, GuideRegion } from "@/types/guidebook";

export interface GuidePlaceFilters {
  category?: GuideCategory | "all";
  region?: GuideRegion | "all";
  query?: string;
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

export function filterGuidePlaces(
  filters: GuidePlaceFilters = {},
  places: GuidePlace[],
): GuidePlace[] {
  const category = filters.category && filters.category !== "all" ? filters.category : null;
  const region = filters.region && filters.region !== "all" ? filters.region : null;
  const terms = normalize(filters.query ?? "")
    .split(/\s+/)
    .map((term) => term.trim())
    .filter(Boolean);

  return places.filter((place) => {
    if (category && place.category !== category) return false;
    if (region && place.region !== region) return false;
    if (terms.length === 0) return true;
    const haystack = searchablePlaceText(place);
    return terms.every((term) => haystack.includes(term));
  });
}
