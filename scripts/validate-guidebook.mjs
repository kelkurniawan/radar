#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CATEGORIES = new Set(["sightseeing", "food", "accommodation"]);
const REGIONS = new Set([
  "Jakarta",
  "Bogor",
  "Depok",
  "Tangerang",
  "Bekasi",
  "Kepulauan Seribu",
]);
const PRICE_BANDS = new Set(["free", "cheap", "moderate", "premium"]);
const BOUNDS = { minLat: -7.1, maxLat: -5.6, minLng: 106.2, maxLng: 107.6 };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function checkLocalizedText(errors, where, value) {
  if (!value || typeof value !== "object") {
    errors.push(`${where}: missing localized text`);
    return;
  }
  if (!nonEmpty(value.id)) errors.push(`${where}.id: missing or empty`);
  if (!nonEmpty(value.en)) errors.push(`${where}.en: missing or empty`);
}

function checkLocalizedList(errors, where, value) {
  if (!value || typeof value !== "object") {
    errors.push(`${where}: missing localized list`);
    return;
  }
  for (const lang of ["id", "en"]) {
    const list = value[lang];
    if (!Array.isArray(list) || list.length === 0 || !list.every(nonEmpty)) {
      errors.push(`${where}.${lang}: must be a non-empty array of strings`);
    }
  }
}

export function validateGuidebookData(places, basics, { root = ROOT } = {}) {
  const errors = [];
  if (!Array.isArray(places)) {
    errors.push("places.json: must be an array");
    places = [];
  }
  if (!Array.isArray(basics)) {
    errors.push("basics.json: must be an array");
    basics = [];
  }

  const ids = new Set();
  const slugs = new Set();
  const regionsCovered = new Set();

  places.forEach((place, index) => {
    const id = place?.id ?? `#${index}`;
    const where = `place[${id}]`;
    if (!nonEmpty(place?.id)) errors.push(`${where}: missing id`);
    if (!nonEmpty(place?.slug)) errors.push(`${where}: missing slug`);
    if (nonEmpty(place?.slug) && !SLUG_RE.test(place.slug)) {
      errors.push(`${where}: slug "${place.slug}" must be lowercase kebab-case`);
    }
    if (ids.has(place?.id)) errors.push(`${where}: duplicate id`);
    if (slugs.has(place?.slug)) errors.push(`${where}: duplicate slug`);
    ids.add(place?.id);
    slugs.add(place?.slug);

    if (!CATEGORIES.has(place?.category)) errors.push(`${where}: invalid category`);
    if (!REGIONS.has(place?.region)) errors.push(`${where}: invalid region`);
    else regionsCovered.add(place.region);
    if (!PRICE_BANDS.has(place?.priceBand)) errors.push(`${where}: invalid priceBand`);
    if (!nonEmpty(place?.subcategory)) errors.push(`${where}: missing subcategory`);

    const lat = place?.lat;
    const lng = place?.lng;
    if (
      typeof lat !== "number" ||
      typeof lng !== "number" ||
      Number.isNaN(lat) ||
      Number.isNaN(lng) ||
      lat < BOUNDS.minLat ||
      lat > BOUNDS.maxLat ||
      lng < BOUNDS.minLng ||
      lng > BOUNDS.maxLng
    ) {
      errors.push(`${where}: coordinates outside Jabodetabek bounds (${lat}, ${lng})`);
    }

    checkLocalizedText(errors, `${where}.name`, place?.name);
    checkLocalizedText(errors, `${where}.summary`, place?.summary);
    checkLocalizedText(errors, `${where}.description`, place?.description);
    checkLocalizedText(errors, `${where}.area`, place?.area);
    checkLocalizedList(errors, `${where}.tips`, place?.tips);
    if (place?.hours !== undefined) checkLocalizedText(errors, `${where}.hours`, place.hours);
    if (place?.transportNote !== undefined) {
      checkLocalizedText(errors, `${where}.transportNote`, place.transportNote);
    }

    if (!nonEmpty(place?.lastVerified) || !DATE_RE.test(place.lastVerified)) {
      errors.push(`${where}: lastVerified must be YYYY-MM-DD`);
    } else if (Number.isNaN(Date.parse(place.lastVerified))) {
      errors.push(`${where}: lastVerified is not a real date`);
    }
    if (place?.officialUrl !== undefined) {
      if (!nonEmpty(place.officialUrl) || !/^https:\/\//.test(place.officialUrl)) {
        errors.push(`${where}: officialUrl must be an https URL`);
      }
    }
    if (place?.image !== undefined) {
      const img = place.image;
      if (!img || !nonEmpty(img.src) || !nonEmpty(img.credit) || !nonEmpty(img.license)) {
        errors.push(`${where}.image: requires src, credit, and license`);
      } else if (img.src.startsWith("/") && !existsSync(join(root, "public", img.src))) {
        errors.push(`${where}.image.src: file not found under public${img.src}`);
      }
    }
    if (place?.sources !== undefined) {
      if (!Array.isArray(place.sources) || !place.sources.every((s) => /^https:\/\//.test(s))) {
        errors.push(`${where}.sources: must be an array of https URLs`);
      }
    }
  });

  for (const region of REGIONS) {
    if (!regionsCovered.has(region)) {
      errors.push(`places.json: no place covers region "${region}"`);
    }
  }
  if (places.length < 40) {
    errors.push(`places.json: expected at least 40 seeded places, found ${places.length}`);
  }

  const basicSlugs = new Set();
  basics.forEach((article, index) => {
    const id = article?.slug ?? `#${index}`;
    const where = `basics[${id}]`;
    if (!nonEmpty(article?.slug)) errors.push(`${where}: missing slug`);
    if (nonEmpty(article?.slug) && !SLUG_RE.test(article.slug)) {
      errors.push(`${where}: slug must be lowercase kebab-case`);
    }
    if (basicSlugs.has(article?.slug)) errors.push(`${where}: duplicate slug`);
    basicSlugs.add(article?.slug);
    if (!nonEmpty(article?.icon)) errors.push(`${where}: missing icon`);
    checkLocalizedText(errors, `${where}.title`, article?.title);
    checkLocalizedText(errors, `${where}.summary`, article?.summary);
    checkLocalizedList(errors, `${where}.paragraphs`, article?.paragraphs);
    if (!nonEmpty(article?.lastVerified) || !DATE_RE.test(article.lastVerified)) {
      errors.push(`${where}: lastVerified must be YYYY-MM-DD`);
    }
  });
  if (basics.length < 8) {
    errors.push(`basics.json: expected at least 8 visitor-basics articles, found ${basics.length}`);
  }

  return errors;
}

function runCli() {
  const places = JSON.parse(
    readFileSync(join(ROOT, "src/content/guidebook/places.json"), "utf8"),
  );
  const basics = JSON.parse(
    readFileSync(join(ROOT, "src/content/guidebook/basics.json"), "utf8"),
  );
  const errors = validateGuidebookData(places, basics);
  if (errors.length > 0) {
    console.error(`Guidebook validation failed (${errors.length} issue(s)):`);
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
  }
  const counts = places.reduce((acc, place) => {
    acc[place.category] = (acc[place.category] ?? 0) + 1;
    return acc;
  }, {});
  console.log(
    `Guidebook validation passed: ${places.length} places ` +
      `(${Object.entries(counts)
        .map(([key, value]) => `${key}: ${value}`)
        .join(", ")}) and ${basics.length} basics articles.`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
