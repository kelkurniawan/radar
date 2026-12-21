#!/usr/bin/env node
/**
 * Resolves a Google Place ID for every guidebook place and writes
 * src/content/guidebook/google-place-ids.json.
 *
 * Usage:
 *   GOOGLE_PLACES_API_KEY=... npm run sync:places
 *   GOOGLE_PLACES_API_KEY=... npm run sync:places -- --force
 *   GOOGLE_PLACES_API_KEY=... npm run sync:places -- --slug monas
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const ROOT = process.cwd();
const PLACES_PATH = join(ROOT, "src/content/guidebook/places.json");
const IDS_PATH = join(ROOT, "src/content/guidebook/google-place-ids.json");
const ENDPOINT = "https://places.googleapis.com/v1/places:searchText";
const FIELDS = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.rating",
  "places.userRatingCount",
].join(",");

const ARGS = new Set(process.argv.slice(2));
const FORCE = ARGS.has("--force");
const slugIndex = process.argv.indexOf("--slug");
const ONLY_SLUG = slugIndex >= 0 ? process.argv[slugIndex + 1] : null;

const key = process.env.GOOGLE_PLACES_API_KEY;
if (!key) {
  console.error("GOOGLE_PLACES_API_KEY is not set. Export it before running this script.");
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

async function search(place) {
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": FIELDS,
    },
    body: JSON.stringify({
      textQuery: `${place.name.en}, ${place.area.en}`,
      languageCode: "en",
      pageSize: 5,
      locationBias: {
        circle: {
          center: { latitude: place.lat, longitude: place.lng },
          radius: 1500,
        },
      },
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Places search failed for ${place.slug} (${response.status}): ${detail.slice(0, 160)}`);
  }
  const body = await response.json();
  return Array.isArray(body.places) ? body.places : [];
}

function pick(candidates, place) {
  let best = null;
  for (const candidate of candidates) {
    const lat = candidate.location?.latitude;
    const lng = candidate.location?.longitude;
    if (typeof lat !== "number" || typeof lng !== "number" || !candidate.id) continue;
    const distanceKm = haversineKm(place.lat, place.lng, lat, lng);
    if (distanceKm > 2) continue;
    if (!best || distanceKm < best.distanceKm) {
      best = {
        id: candidate.id,
        name: candidate.displayName?.text ?? "",
        distanceKm,
        rating: candidate.rating ?? null,
        reviewCount: candidate.userRatingCount ?? null,
      };
    }
  }
  return best;
}

const places = JSON.parse(await readFile(PLACES_PATH, "utf8"));
let ids = {};
try {
  ids = JSON.parse(await readFile(IDS_PATH, "utf8"));
} catch {
  ids = {};
}

const targets = ONLY_SLUG ? places.filter((place) => place.slug === ONLY_SLUG) : places;
if (targets.length === 0) {
  console.error(`No place matches slug "${ONLY_SLUG}".`);
  process.exit(1);
}

const unmatched = [];
let resolved = 0;
let skipped = 0;

for (const place of targets) {
  if (ids[place.slug] && !FORCE) {
    skipped += 1;
    continue;
  }
  try {
    const candidates = await search(place);
    const best = pick(candidates, place);
    if (!best) {
      unmatched.push({ slug: place.slug, reason: "no candidate within 2 km" });
    } else {
      ids[place.slug] = best.id;
      resolved += 1;
      const distance = best.distanceKm.toFixed(2);
      console.log(
        `✓ ${place.slug} → ${best.name} (${distance} km, ${best.rating ?? "?"}★ / ${best.reviewCount ?? "?"})`,
      );
    }
  } catch (error) {
    unmatched.push({ slug: place.slug, reason: error.message });
  }
  await sleep(160);
}

const sorted = Object.fromEntries(Object.entries(ids).sort(([a], [b]) => a.localeCompare(b)));
await writeFile(IDS_PATH, `${JSON.stringify(sorted, null, 2)}\n`);

console.log(`\nResolved ${resolved}, skipped ${skipped}, unresolved ${unmatched.length}.`);
if (unmatched.length > 0) {
  console.log("Review these by hand in google-place-ids.json:");
  for (const item of unmatched) console.log(` - ${item.slug}: ${item.reason}`);
}
