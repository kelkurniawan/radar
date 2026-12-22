import photosJson from "@/content/guidebook/photos.json";
import type { GuidePhoto } from "@/types/guidebook";

const PHOTOS = (photosJson as { places?: Record<string, GuidePhoto[]> }).places ?? {};

export function getPlacePhotos(slug: string): GuidePhoto[] {
  return PHOTOS[slug] ?? [];
}
