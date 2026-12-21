import type { GuideLang } from "@/types/guidebook";

export type GuideMood = "photo" | "family" | "indoor" | "night" | "budget" | "transit";

export const GUIDE_MOODS: readonly GuideMood[] = [
  "photo",
  "family",
  "indoor",
  "night",
  "budget",
  "transit",
];

export const MOOD_LABELS: Record<GuideMood, Record<GuideLang, string>> = {
  photo: { id: "Spot foto", en: "Photo spots" },
  family: { id: "Bareng anak", en: "With kids" },
  indoor: { id: "Indoor", en: "Indoor" },
  night: { id: "Malam hari", en: "At night" },
  budget: { id: "Hemat", en: "Budget" },
  transit: { id: "Dekat transit", en: "Near transit" },
};

/** Tags that make a place feel right for each mood. Budget uses priceBand instead. */
export const MOOD_TAGS: Record<Exclude<GuideMood, "budget">, readonly string[]> = {
  photo: ["photo", "view", "architecture", "beach", "waterfront", "heritage", "island"],
  family: ["family", "families", "zoo", "waterpark", "park", "beach", "nature"],
  indoor: ["museum", "collections", "art", "arts", "theatre", "indoor", "malls", "market"],
  night: ["night", "nightlife", "market", "street-food", "cafe", "waterfront"],
  transit: ["mrt", "transit", "walkable", "central"],
};

/** Nearest-stop distance in km under which a place counts as transit friendly. */
export const TRANSIT_FRIENDLY_KM = 1.2;

/** Curated starting point for the "Pilihan RADAR" deck, spread across regions. */
export const EDITOR_PICKS: readonly string[] = [
  "monas",
  "kota-tua",
  "museum-nasional",
  "masjid-istiqlal",
  "kebun-raya-bogor",
  "ui-danau-kenanga",
  "benteng-heritage",
  "bsd-breeze",
  "sabang-street",
  "pulau-bidadari",
];
