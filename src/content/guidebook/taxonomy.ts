import type {
  GuideCategory,
  GuideLang,
  GuidePriceBand,
  GuideRegion,
} from "@/types/guidebook";

export const GUIDE_CATEGORIES: readonly GuideCategory[] = [
  "sightseeing",
  "food",
  "accommodation",
];

export const GUIDE_REGIONS: readonly GuideRegion[] = [
  "Jakarta",
  "Bogor",
  "Depok",
  "Tangerang",
  "Bekasi",
  "Kepulauan Seribu",
];

export const CATEGORY_LABELS: Record<GuideCategory, Record<GuideLang, string>> = {
  sightseeing: { id: "Wisata", en: "Sightseeing" },
  food: { id: "Kuliner", en: "Food" },
  accommodation: { id: "Penginapan", en: "Stay" },
};

export const REGION_LABELS: Record<GuideRegion, Record<GuideLang, string>> = {
  Jakarta: { id: "Jakarta", en: "Jakarta" },
  Bogor: { id: "Bogor", en: "Bogor" },
  Depok: { id: "Depok", en: "Depok" },
  Tangerang: { id: "Tangerang", en: "Tangerang" },
  Bekasi: { id: "Bekasi", en: "Bekasi" },
  "Kepulauan Seribu": { id: "Kepulauan Seribu", en: "Thousand Islands" },
};

export const PRICE_BAND_LABELS: Record<GuidePriceBand, Record<GuideLang, string>> = {
  free: { id: "Gratis", en: "Free" },
  cheap: { id: "Murah", en: "Budget" },
  moderate: { id: "Sedang", en: "Moderate" },
  premium: { id: "Premium", en: "Premium" },
};

export const CATEGORY_ACCENT: Record<GuideCategory, { color: string; tint: string; ink: string }> = {
  sightseeing: { color: "#3E8E78", tint: "#DDF1EA", ink: "#1F5B4D" },
  food: { color: "#E06A3E", tint: "#FBE6DB", ink: "#8A3A1B" },
  accommodation: { color: "#5B6CC4", tint: "#E4E8FA", ink: "#313E86" },
};
