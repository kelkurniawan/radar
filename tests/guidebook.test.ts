import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  filterGuidePlaces,
  getAllBasics,
  getAllPlaces,
  getBasicsBySlug,
  getPlaceBySlug,
  nearestTransit,
  nearbyPlaces,
  guidePlaceToPlaceInput,
} from "@/lib/guidebook/data";
import {
  GUIDE_MOODS,
  MOOD_LABELS,
  EDITOR_PICKS,
  TRANSIT_FRIENDLY_KM,
} from "@/content/guidebook/moods";
import {
  formatRating,
  formatRelativeTime,
  formatReviewCount,
  reviewExcerpt,
} from "@/lib/guidebook/format";
import { normalizeGuideLang } from "@/lib/guidebook/lang";
import { getPlacePhotos } from "@/lib/guidebook/photos";
import { editorPickPlaces, rankGuidePlaces } from "@/lib/guidebook/picks";
import {
  GUIDE_REVIEW_TEXT_MAX,
  isValidRating,
  reviewsForPlace,
  summarizeRatings,
} from "@/lib/guidebook/ratings";
import { guideStrings } from "@/lib/guidebook/ui";
import {
  CATEGORY_ACCENT,
  CATEGORY_LABELS,
  GUIDE_CATEGORIES,
  GUIDE_REGIONS,
  PRICE_BAND_LABELS,
  REGION_LABELS,
} from "@/content/guidebook/taxonomy";
import { QUICK_SAMPLES } from "@/lib/engine/locations";
import { searchRoutesWithContext } from "@/lib/engine/search";
import { locationFromPlaceInput } from "@/lib/server/geocode";
import type { GuideMediaSummary } from "@/types/guidebook";

const ROOT = join(__dirname, "..");
const readJson = (relative: string) =>
  JSON.parse(readFileSync(join(ROOT, relative), "utf8"));

describe("guidebook dataset", () => {
  it("passes the validation CLI", () => {
    const output = execFileSync(process.execPath, ["scripts/validate-guidebook.mjs"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    expect(output).toContain("Guidebook validation passed");
    expect(output).toContain("50 places");
  });

  it("covers all six regions and every category with bilingual content", () => {
    const places = getAllPlaces();
    expect(places.length).toBeGreaterThanOrEqual(50);
    for (const region of GUIDE_REGIONS) {
      expect(places.filter((place) => place.region === region).length).toBeGreaterThan(0);
    }
    for (const category of GUIDE_CATEGORIES) {
      expect(places.filter((place) => place.category === category).length).toBeGreaterThan(0);
    }
    for (const place of places) {
      expect(place.name.id.trim()).not.toBe("");
      expect(place.name.en.trim()).not.toBe("");
      expect(place.summary.id.trim()).not.toBe("");
      expect(place.summary.en.trim()).not.toBe("");
      expect(place.description.id.trim()).not.toBe("");
      expect(place.description.en.trim()).not.toBe("");
      expect(place.tips.id.length).toBeGreaterThan(0);
      expect(place.tips.en.length).toBeGreaterThan(0);
      expect(place.lastVerified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("has unique slugs and resolvable lookups", () => {
    const slugs = getAllPlaces().map((place) => place.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(getPlaceBySlug("monas")?.name.en).toBe("National Monument (Monas)");
    expect(getPlaceBySlug("does-not-exist")).toBeUndefined();
    expect(getBasicsBySlug("payments-emoney-qris")?.title.en).toBeTruthy();
  });

  it("ships at least ten bilingual visitor-basics articles", () => {
    const articles = getAllBasics();
    expect(articles.length).toBeGreaterThanOrEqual(10);
    for (const article of articles) {
      expect(article.title.id).toBeTruthy();
      expect(article.title.en).toBeTruthy();
      expect(article.paragraphs.id.length).toBeGreaterThan(0);
      expect(article.paragraphs.en.length).toBeGreaterThan(0);
    }
  });

  it("rejects broken records in the pure validator", async () => {
    // @ts-expect-error - plain ESM script without type declarations
    const { validateGuidebookData } = await import("../scripts/validate-guidebook.mjs");
    const places = readJson("src/content/guidebook/places.json");
    const basics = readJson("src/content/guidebook/basics.json");
    expect(validateGuidebookData(places, basics)).toEqual([]);

    const broken = structuredClone(places);
    broken[0].name.en = "";
    broken[1].slug = broken[0].slug;
    broken[2].lat = 12.34;
    broken[3].tips = { id: [], en: ["only english"] };
    broken[4].lastVerified = "16-12-2026";
    broken[5].category = "shopping";
    const errors: string[] = validateGuidebookData(broken, basics);
    expect(errors.some((error) => error.includes(".name.en"))).toBe(true);
    expect(errors.some((error) => error.includes("duplicate slug"))).toBe(true);
    expect(errors.some((error) => error.includes("outside Jabodetabek bounds"))).toBe(true);
    expect(errors.some((error) => error.includes(".tips.id"))).toBe(true);
    expect(errors.some((error) => error.includes("lastVerified must be YYYY-MM-DD"))).toBe(true);
    expect(errors.some((error) => error.includes("invalid category"))).toBe(true);

    const missingRegion = places.filter((place: { region: string }) => place.region !== "Bekasi");
    expect(
      validateGuidebookData(missingRegion, basics).some((error: string) =>
        error.includes('no place covers region "Bekasi"'),
      ),
    ).toBe(true);
  });
});

describe("guidebook filtering and search", () => {
  const places = getAllPlaces();

  it("filters by category and region", () => {
    expect(filterGuidePlaces({ category: "sightseeing" }, places).length).toBe(26);
    expect(filterGuidePlaces({ category: "food" }, places).length).toBe(13);
    expect(filterGuidePlaces({ category: "accommodation" }, places).length).toBe(11);
    const seribu = filterGuidePlaces({ region: "Kepulauan Seribu" }, places);
    expect(seribu.length).toBeGreaterThan(0);
    expect(seribu.every((place) => place.region === "Kepulauan Seribu")).toBe(true);
    const combined = filterGuidePlaces(
      { category: "sightseeing", region: "Bogor" },
      places,
    );
    expect(combined.length).toBeGreaterThanOrEqual(3);
    expect(
      combined.every((place) => place.category === "sightseeing" && place.region === "Bogor"),
    ).toBe(true);
  });

  it("searches names, summaries, tags, and areas in either language", () => {
    expect(filterGuidePlaces({ query: "monas" }, places)[0]?.slug).toBe("monas");
    expect(filterGuidePlaces({ query: "botanical" }, places).some((p) => p.slug === "kebun-raya-bogor")).toBe(true);
    expect(filterGuidePlaces({ query: "kebun raya" }, places).some((p) => p.slug === "kebun-raya-bogor")).toBe(true);
    expect(filterGuidePlaces({ query: "heritage" }, places).length).toBeGreaterThan(0);
    expect(filterGuidePlaces({ query: "kuliner malam" }, places).length).toBeGreaterThan(0);
    expect(filterGuidePlaces({ query: "zzzz-nothing" }, places)).toEqual([]);
  });

  it("treats 'all' and blank queries as no filter", () => {
    expect(
      filterGuidePlaces({ category: "all", region: "all", query: "   " }, places).length,
    ).toBe(places.length);
  });
});

describe("guidebook helpers", () => {
  it("normalizes language preference and labels", () => {
    expect(normalizeGuideLang("en")).toBe("en");
    expect(normalizeGuideLang("id")).toBe("id");
    expect(normalizeGuideLang("fr")).toBe("id");
    expect(normalizeGuideLang(undefined)).toBe("id");
    expect(guideStrings("id").tabLabel).toBe("Panduan");
    expect(guideStrings("en").tabLabel).toBe("Guide");
  });

  it("has complete taxonomy labels and accents", () => {
    for (const category of GUIDE_CATEGORIES) {
      expect(CATEGORY_LABELS[category].id).toBeTruthy();
      expect(CATEGORY_LABELS[category].en).toBeTruthy();
      expect(CATEGORY_ACCENT[category].color).toMatch(/^#[0-9A-F]{6}$/i);
    }
    for (const region of GUIDE_REGIONS) {
      expect(REGION_LABELS[region].id).toBeTruthy();
      expect(REGION_LABELS[region].en).toBeTruthy();
    }
    for (const band of ["free", "cheap", "moderate", "premium"] as const) {
      expect(PRICE_BAND_LABELS[band].id).toBeTruthy();
      expect(PRICE_BAND_LABELS[band].en).toBeTruthy();
    }
  });

  it("estimates nearest transit sorted by distance within range", () => {
    const monas = getPlaceBySlug("monas")!;
    const transit = nearestTransit(monas.lat, monas.lng);
    expect(transit.length).toBeGreaterThan(0);
    expect(transit.length).toBeLessThanOrEqual(5);
    for (const item of transit) {
      expect(item.distanceKm).toBeLessThanOrEqual(4);
      expect(item.walkMinutes).toBeGreaterThan(0);
      expect(item.name.length).toBeGreaterThan(0);
      expect(item.color).toMatch(/^#/);
    }
    for (let i = 1; i < transit.length; i += 1) {
      expect(transit[i].distanceKm).toBeGreaterThanOrEqual(transit[i - 1].distanceKm);
    }
    expect(new Set(transit.map((item) => item.name)).size).toBe(transit.length);
  });

  it("finds nearby places without including the place itself", () => {
    const monas = getPlaceBySlug("monas")!;
    const nearby = nearbyPlaces(monas);
    expect(nearby.length).toBe(4);
    expect(nearby.some((place) => place.slug === monas.slug)).toBe(false);
  });

  it("converts a guide place into a route planner destination", () => {
    const monas = getPlaceBySlug("monas")!;
    const input = guidePlaceToPlaceInput(monas);
    expect(input.id).toBe("geo:guide:monas");
    expect(input.lat).toBe(monas.lat);
    expect(input.lng).toBe(monas.lng);
    const location = locationFromPlaceInput(input);
    expect(location).not.toBeNull();
    expect(location?.id).toBe("geo:guide:monas");
    expect(location?.region).toBe("Jakarta");

    const request = { originId: QUICK_SAMPLES[0].originId, destinationPlace: input };
    const result = searchRoutesWithContext(request, undefined, {
      destination: location!,
    });
    expect(result.options.length).toBeGreaterThan(0);
    expect(result.destination.name).toBe(input.name);
    expect(result.destination.id).toBe("geo:guide:monas");
  });

  it("still routes to the furthest island place inside planner bounds", () => {
    const pari = getPlaceBySlug("pulau-pari")!;
    const location = locationFromPlaceInput(guidePlaceToPlaceInput(pari));
    expect(location).not.toBeNull();
    const result = searchRoutesWithContext(
      { originId: QUICK_SAMPLES[0].originId, destinationPlace: guidePlaceToPlaceInput(pari) },
      undefined,
      { destination: location! },
    );
    expect(result.options.length).toBeGreaterThan(0);
  });
});

describe("guidebook magazine layers", () => {
  const places = getAllPlaces();
  const mediaOf = (rating: number, reviewCount: number): GuideMediaSummary => ({
    rating,
    reviewCount,
    photoUrl: null,
    photoCredit: null,
    photoLicense: null,
  });

  it("filters by mood tags, budget, and nearby transit", () => {
    for (const mood of GUIDE_MOODS) {
      expect(MOOD_LABELS[mood].id).toBeTruthy();
      expect(MOOD_LABELS[mood].en).toBeTruthy();
    }

    const budget = filterGuidePlaces({ mood: "budget" }, places);
    expect(budget.length).toBeGreaterThan(0);
    expect(budget.every((place) => place.priceBand === "free" || place.priceBand === "cheap")).toBe(
      true,
    );

    const transitKm = Object.fromEntries(
      places.map((place, index) => [place.slug, index % 2 === 0 ? 3 : 0.8]),
    );
    const transit = filterGuidePlaces({ mood: "transit", transitKm }, places);
    expect(transit.length).toBe(places.filter((_, index) => index % 2 === 1).length);
    expect(transit.every((place) => transitKm[place.slug] <= TRANSIT_FRIENDLY_KM)).toBe(true);

    expect(filterGuidePlaces({ mood: "all" }, places).length).toBe(places.length);
  });

  it("ranks editor picks first, then community rating", () => {
    const ranked = rankGuidePlaces(places, {});
    const picks = editorPickPlaces(ranked, 10);
    expect(picks.length).toBe(10);
    expect(picks[0].slug).toBe(EDITOR_PICKS[0]);

    const rated = rankGuidePlaces(
      places.filter((place) => place.slug === "ancol" || place.slug === "pasar-santa"),
      { ancol: mediaOf(4.9, 10), "pasar-santa": mediaOf(4.1, 900) },
    );
    expect(rated[0].slug).toBe("ancol");

    const withPicksAndRating = rankGuidePlaces(places, {
      "pulau-pari": mediaOf(5, 99999),
    });
    expect(withPicksAndRating[0].slug).toBe(EDITOR_PICKS[0]);

    const noPicks = places.filter((place) => !EDITOR_PICKS.includes(place.slug));
    expect(editorPickPlaces(rankGuidePlaces(noPicks, {}), 5)).toHaveLength(5);
  });

  it("formats ratings, review counts, and review excerpts", () => {
    expect(formatRating(4.6, "id")).toBe("4,6");
    expect(formatRating(4.6, "en")).toBe("4.6");
    expect(formatReviewCount(980, "id")).toBe("980");
    expect(formatReviewCount(12840, "id")).toBe("12,8 rb");
    expect(formatReviewCount(12840, "en")).toBe("12.8k");
    expect(formatReviewCount(128400, "id")).toBe("128 rb");
    const long = "Tempatnya bersih dan ramah untuk keluarga ".repeat(10);
    const excerpt = reviewExcerpt(long, 80);
    expect(excerpt.length).toBeLessThanOrEqual(81);
    expect(excerpt.endsWith("…")).toBe(true);
    expect(reviewExcerpt("Pendek saja", 80)).toBe("Pendek saja");
  });

  it("formats relative times in both languages", () => {
    const now = Date.parse("2026-12-22T12:00:00.000Z");
    expect(formatRelativeTime("2026-12-22T11:59:50.000Z", "id", now)).toBe("baru saja");
    expect(formatRelativeTime("2026-12-22T11:30:00.000Z", "id", now)).toBe("30 menit lalu");
    expect(formatRelativeTime("2026-12-22T09:00:00.000Z", "en", now)).toBe("3 h ago");
    expect(formatRelativeTime("2026-12-19T12:00:00.000Z", "id", now)).toBe("3 hari lalu");
    expect(formatRelativeTime("2026-10-22T12:00:00.000Z", "en", now)).toBe("2 mo ago");
    expect(formatRelativeTime("2024-12-22T12:00:00.000Z", "id", now)).toBe("2 tahun lalu");
    expect(formatRelativeTime("not-a-date", "id", now)).toBe("");
  });
});

describe("guidebook Commons photos", () => {
  it("serves attributed, licensed photos for well-known places", () => {
    const photos = getPlacePhotos("monas");
    expect(photos.length).toBeGreaterThan(0);
    expect(photos.length).toBeLessThanOrEqual(6);
    for (const photo of photos) {
      expect(photo.url).toMatch(/^https:\/\//);
      expect(photo.credit.trim().length).toBeGreaterThan(0);
      expect(photo.license.trim().length).toBeGreaterThan(0);
      expect(photo.pageUrl).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    }
    expect(getPlacePhotos("slug-tidak-ada")).toEqual([]);
  });

  it("only references slugs that exist in the guidebook dataset", () => {
    const photos = readJson("src/content/guidebook/photos.json") as {
      source: string;
      places: Record<string, unknown[]>;
    };
    expect(photos.source).toBe("Wikimedia Commons");
    const slugs = new Set(getAllPlaces().map((place) => place.slug));
    for (const slug of Object.keys(photos.places)) {
      expect(slugs.has(slug)).toBe(true);
    }
  });
});

describe("guidebook community ratings (pure)", () => {
  const base = {
    placeSlug: "monas",
    userId: "u1",
    rating: 4,
    text: "",
    createdAt: "2026-12-20T10:00:00.000Z",
    updatedAt: "2026-12-20T10:00:00.000Z",
  };

  it("validates star values", () => {
    expect(isValidRating(1)).toBe(true);
    expect(isValidRating(5)).toBe(true);
    expect(isValidRating(0)).toBe(false);
    expect(isValidRating(6)).toBe(false);
    expect(isValidRating(4.5)).toBe(false);
    expect(isValidRating("4")).toBe(false);
    expect(GUIDE_REVIEW_TEXT_MAX).toBe(280);
  });

  it("averages ratings per place", () => {
    const summaries = summarizeRatings([
      { ...base, id: "1", rating: 5 },
      { ...base, id: "2", userId: "u2", rating: 4 },
      { ...base, id: "3", placeSlug: "kota-tua", rating: 3 },
    ]);
    expect(summaries.monas).toEqual({ rating: 4.5, reviewCount: 2 });
    expect(summaries["kota-tua"]).toEqual({ rating: 3, reviewCount: 1 });
    expect(summaries["slug-lain"]).toBeUndefined();
  });

  it("lists newest written reviews first and skips empty text", () => {
    const records = [
      { ...base, id: "old", text: "Mantap", updatedAt: "2026-12-01T10:00:00.000Z" },
      { ...base, id: "empty", userId: "u2", text: "   ", updatedAt: "2026-12-21T10:00:00.000Z" },
      { ...base, id: "new", userId: "u3", text: "  Ramai di akhir pekan  ", updatedAt: "2026-12-20T10:00:00.000Z" },
      { ...base, id: "other", placeSlug: "kota-tua", text: "Lain", updatedAt: "2026-12-22T10:00:00.000Z" },
    ];
    const reviews = reviewsForPlace(records, "monas", (userId) => `Nama ${userId}`);
    expect(reviews.map((review) => review.id)).toEqual(["new", "old"]);
    expect(reviews[0]).toMatchObject({ author: "Nama u3", text: "Ramai di akhir pekan", rating: 4 });
    expect(reviewsForPlace(records, "monas", (userId) => userId, 1)).toHaveLength(1);
  });
});
