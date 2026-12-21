export type GuideLang = "id" | "en";

export type GuideCategory = "sightseeing" | "food" | "accommodation";

export type GuideRegion =
  | "Jakarta"
  | "Bogor"
  | "Depok"
  | "Tangerang"
  | "Bekasi"
  | "Kepulauan Seribu";

export type GuidePriceBand = "free" | "cheap" | "moderate" | "premium";

export interface GuideLocalizedText {
  id: string;
  en: string;
}

export interface GuideLocalizedList {
  id: string[];
  en: string[];
}

export interface GuideImage {
  src: string;
  credit: string;
  license: string;
}

export interface GuidePlace {
  id: string;
  slug: string;
  category: GuideCategory;
  subcategory: string;
  region: GuideRegion;
  area: GuideLocalizedText;
  lat: number;
  lng: number;
  name: GuideLocalizedText;
  summary: GuideLocalizedText;
  description: GuideLocalizedText;
  tips: GuideLocalizedList;
  hours?: GuideLocalizedText;
  priceBand: GuidePriceBand;
  accessibility?: string[];
  tags?: string[];
  transportNote?: GuideLocalizedText;
  officialUrl?: string;
  image?: GuideImage;
  lastVerified: string;
  sources?: string[];
}

export interface GuideBasicsArticle {
  slug: string;
  icon: string;
  title: GuideLocalizedText;
  summary: GuideLocalizedText;
  paragraphs: GuideLocalizedList;
  lastVerified: string;
  sources?: string[];
}

/** Google Maps content shown next to our own editorial copy, cached at most 7 days. */
export interface GuideMediaSummary {
  rating: number | null;
  reviewCount: number | null;
  photoUrl: string | null;
  photoCredit: string | null;
  mapsUrl: string | null;
}

export interface GuideReviewItem {
  author: string;
  rating: number;
  time: string;
  text: string;
}

export interface GuidePlaceDetail extends GuideMediaSummary {
  photos: { url: string; credit: string | null }[];
  reviews: GuideReviewItem[];
}

export interface GuideNearestTransit {
  name: string;
  lineName: string;
  network: string;
  mode: "krl" | "mrt" | "lrt" | "bus";
  color: string;
  distanceKm: number;
  walkMinutes: number;
}
