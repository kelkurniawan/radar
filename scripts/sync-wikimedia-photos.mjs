#!/usr/bin/env node
/**
 * Resolves openly licensed photos for every Panduan place from Wikimedia Commons.
 *
 *   npm run sync:photos
 *   npm run sync:photos -- --force
 *   npm run sync:photos -- --slug monas
 *   npm run sync:photos -- --radius 600
 *
 * Writes src/content/guidebook/photos.json. No key is needed: Commons is a public
 * API and every file carries its author, license, and file page for attribution.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PLACES_PATH = path.join(ROOT, "src/content/guidebook/places.json");
const OUTPUT_PATH = path.join(ROOT, "src/content/guidebook/photos.json");
const API = "https://commons.wikimedia.org/w/api.php";
const USER_AGENT =
  "RADAR-guidebook-photo-sync/1.0 (https://rutekita-seven.vercel.app; https://github.com/kelkurniawan/radar)";

const THUMB_WIDTH = 1024;
const MAX_PHOTOS = 6;
const DELAY_MS = 200;

const args = process.argv.slice(2);
const force = args.includes("--force");
const slugFlag = args.indexOf("--slug");
const slugOnly = slugFlag >= 0 ? args[slugFlag + 1] : null;
const radiusFlag = args.indexOf("--radius");
const radius = radiusFlag >= 0 ? Number(args[radiusFlag + 1]) : 1400;

const STOP_WORDS = new Set([
  "the", "and", "of", "di", "dan", "de", "la", "in", "at", "ke", "yang",
  "file", "jpg", "jpeg", "png", "indonesia", "jakarta", "jawa", "barat",
  // City and trip words are too broad: without them "Bogor" matches a school and "Tangerang" a church.
  "bogor", "depok", "bekasi", "tangerang", "serpong", "banten", "menginap", "staying",
]);
const REJECT_TITLE = /(logo|map|peta|denah|diagram|chart|graph|flag|coat[ _]of[ _]arms|stamp|screenshot|poster|banner|signage|nissan|mazda|toyota|honda|suzuki|daihatsu|mitsubishi|hyundai|bmw|mercedes|tesla|wuling|chevrolet)/i;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function tokensOf(text) {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
}

function stripHtml(value) {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function creditOf(extmetadata) {
  const raw = stripHtml(extmetadata?.Artist?.value ?? "");
  if (!raw) return "Wikimedia Commons contributor";
  return raw.length > 60 ? `${raw.slice(0, 57).trimEnd()}…` : raw;
}

async function fetchCommons(lat, lng, radiusM) {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    generator: "geosearch",
    ggscoord: `${lat}|${lng}`,
    ggsradius: String(radiusM),
    ggsnamespace: "6",
    ggslimit: "24",
    prop: "imageinfo",
    iiprop: "url|mime|size|extmetadata",
    iiurlwidth: String(THUMB_WIDTH),
  });
  const url = `${API}?${params.toString()}`;
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { "User-Agent": USER_AGENT, "Api-User-Agent": USER_AGENT } });
      if (!response.ok) {
        lastError = `HTTP ${response.status}`;
        await sleep(1500);
        continue;
      }
      const data = await response.json();
      return Array.isArray(data?.query?.pages) ? data.query.pages : [];
    } catch (error) {
      lastError = error instanceof Error ? error.message : "network error";
      await sleep(1500);
    }
  }
  throw new Error(`Commons request failed: ${lastError}`);
}

function rankPhotos(pages, placeTokens) {
  const ranked = [];
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info) continue;
    const mime = info.mime ?? "";
    if (mime !== "image/jpeg" && mime !== "image/png") continue;
    if (!info.thumburl || !info.descriptionurl) continue;
    if ((info.width ?? 0) < 1000 || (info.height ?? 0) < 600) continue;
    if (REJECT_TITLE.test(page.title ?? "")) continue;
    const titleTokens = new Set(tokensOf((page.title ?? "").replace(/^File:/i, "")));
    let score = 0;
    for (const token of placeTokens) {
      if (titleTokens.has(token)) score += token.length >= 5 ? 2 : 1;
    }
    if (score <= 0) continue;
    ranked.push({ page, info, score });
  }
  ranked.sort((a, b) => b.score - a.score || (b.info.width ?? 0) - (a.info.width ?? 0));
  return ranked.slice(0, MAX_PHOTOS).map(({ page, info }) => {
    const ext = info.extmetadata ?? {};
    return {
      url: info.thumburl,
      credit: creditOf(ext),
      license: stripHtml(ext.LicenseShortName?.value ?? "Wikimedia Commons license"),
      licenseUrl: typeof ext.LicenseUrl?.value === "string" ? ext.LicenseUrl.value : "",
      pageUrl: info.descriptionurl,
      title: page.title,
    };
  });
}

async function main() {
  const places = JSON.parse(readFileSync(PLACES_PATH, "utf8"));
  let previous = {};
  // --force rebuilds every place, but a single-place refresh must keep the other entries.
  if (!force || slugOnly) {
    try {
      previous = JSON.parse(readFileSync(OUTPUT_PATH, "utf8"));
    } catch {
      previous = {};
    }
  }
  const output = { ...(previous.places ?? {}) };

  const targets = places.filter((place) => !slugOnly || place.slug === slugOnly);
  if (targets.length === 0) {
    console.error(`No place matches --slug ${slugOnly}`);
    process.exit(1);
  }

  let withPhotos = 0;
  const empty = [];
  for (let index = 0; index < targets.length; index += 1) {
    const place = targets[index];
    const placeTokens = [...new Set([
      ...tokensOf(place.name?.id ?? ""),
      ...tokensOf(place.name?.en ?? ""),
      ...tokensOf(place.slug.replace(/-/g, " ")),
    ])];
    try {
      const pages = await fetchCommons(place.lat, place.lng, radius);
      const photos = rankPhotos(pages, placeTokens);
      if (photos.length > 0) {
        output[place.slug] = photos;
        withPhotos += 1;
      } else {
        delete output[place.slug];
        empty.push(place.slug);
      }
      process.stdout.write(`[photos] ${index + 1}/${targets.length} ${place.slug}: ${photos.length}\n`);
    } catch (error) {
      console.warn(`[photos] ${place.slug}: ${error instanceof Error ? error.message : "failed"} (kept previous entry)`);
      if (output[place.slug]) withPhotos += 1;
    }
    if (index < targets.length - 1) await sleep(DELAY_MS);
  }

  const sorted = Object.fromEntries(Object.keys(output).sort().map((slug) => [slug, output[slug]]));
  const payload = {
    generatedAt: new Date().toISOString(),
    source: "Wikimedia Commons",
    note: "Foto berlisensi terbuka dari Wikimedia Commons. Setiap foto mencantumkan pembuat, lisensi, dan tautan halaman berkas untuk atribusi.",
    places: sorted,
  };
  writeFileSync(OUTPUT_PATH, `${JSON.stringify(payload, null, 2)}\n`, "utf8");

  console.log(`\n[photos] ${withPhotos}/${targets.length} tempat punya foto (radius ${radius} m)`);
  if (empty.length > 0) console.log(`[photos] tanpa foto yang cocok: ${empty.join(", ")}`);
  console.log(`[photos] wrote ${path.relative(ROOT, OUTPUT_PATH)}`);
}

await main();
