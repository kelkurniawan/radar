# Guidebook for Visitors & Newcomers — Requirements Plan

Status: **Phases A–C shipped in Pass 12; public read-only in Pass 13; Phase D open** · Owner: RADAR maintainers · Created 2026-12-16

> **Implementation note (2026-12-21, updated Pass 13):** the guidebook is public and read-only (`/guidebook`, `/guidebook/[slug]`, `/guidebook/panduan`) and needs no account; signed-out visitors are never redirected. The seed dataset contains 50 places across all six regions (26 sightseeing, 13 food, 11 accommodation) and 10 visitor-basics articles, all bilingual ID/EN. Phases A–C are implemented with schema validation, search/filter/map browsing, detail pages with nearest GTFS transit, `/routes?to=<slug>` destination prefill, and `radar.guide.lang` cookie persistence. Phase D items and the open content questions in §13 remain to confirm.

## 1. Purpose

RADAR today helps commuters move around Jabodetabek. This plan extends it into a **guidebook for tourists and newcomers**: what to see, where to eat, where to stay, and — because it lives inside RADAR — **how to get there** using public transport or ride-hailing, with realistic time and cost estimates and live disruption awareness.

The differentiator is not another review site. It is a guide that answers *"what is worth my time here, and how do I actually reach it without a car?"* in one place, bilingually, with honest, attributed data.

## 2. Locked decisions (2026-12-16)

| Decision | Choice |
| --- | --- |
| Placement | **New bottom-tab destination** (`Panduan`) with its own browse screen, map, and detail pages; deep-links into the route planner for "Cara ke sini" |
| Content source | **Curated, human-reviewed dataset in the repo** plus OpenStreetMap/Photon for coordinates and lookups; no paid APIs |
| Language | **English + Bahasa Indonesia toggle** for guide content and guide UI (existing app UI remains Indonesian); choice remembered |
| Coverage | **All Jabodetabek** from the first release (Jakarta, Bogor, Depok, Tangerang, Bekasi, Kepulauan Seribu), using a seed dataset expanded by contributors |

## 3. Personas

1. **Short-stay tourist** — 2–5 days in Jakarta/Bandung gateway; wants top sights, food streets, a safe neighbourhood to stay, and how to get around without renting a car. Mostly on a phone, often on hotel/airport Wi-Fi, sometimes in the rain.
2. **New resident / expat / student** — just moved to Jabodetabek; needs everyday orientation: e-money payments, apps, etiquette, which stations connect, weekend escapes (Bogor, Kepulauan Seribu).
3. **Local showing visitors around** — knows the city but wants a curated shortlist and travel-time estimates to plan a day.
4. **Contributor** — adds or verifies a place via pull request without needing to touch app code.

## 4. Goals and non-goals

**Goals**

- Find a place by category, area, or free-text search in either language, and see it on a map.
- Read a concise, original overview per place: why go, practical tips, price band, hours, accessibility, and area context.
- Get from "here" (or a chosen origin) to the place with one tap: prefilled route search, transit access, and ride-hailing handoff.
- Learn visitor basics (payments, arrival, etiquette, safety, emergency, connectivity, weather) in short bilingual articles.
- Keep data honest: verified dates, official links, attribution, no copied reviews or scraped listings.
- Make contributing content as easy as adding a JSON entry that passes validation.

**Non-goals (v1)**

- Booking or payments (hotels, tickets, restaurants).
- Live room availability, real-time table booking, or ticket resale.
- Copied ratings, photos, or review text from Google, TripAdvisor, or similar.
- Public user-generated reviews and moderation.
- Coverage outside Jabodetabek (Bandung, Yogyakarta, etc.) — links may be added later.

## 5. Information architecture & UX

### 5.1 Navigation

- Add a fifth item to `PrimaryNav` (`src/components/PrimaryNav.tsx`): route `/guidebook`, test id `nav-guidebook`, icon e.g. `Compass`, labels `Panduan` / short `Panduan`. The grid changes from `grid-cols-4` to `grid-cols-5`; verify tab labels still fit at 360px without overflow.
- `/routes` stays the planner; the guide links into it rather than duplicating planning logic.

### 5.2 Screens

| Screen | Path | Content |
| --- | --- | --- |
| Guide home / browse | `/guidebook` | Hero with language switch, search field, category filter (Sightseeing, Food, Accommodation, Practical), area filter (Jakarta, Bogor, Depok, Tangerang, Bekasi, Kepulauan Seribu), result count, place cards, and a map/list toggle |
| Guide map | part of `/guidebook` | MapLibre RADAR Soft map with category-coloured markers, schematic fallback; tapping a marker selects a card in sync with the list |
| Place detail | `/guidebook/[slug]` | Title (EN/ID), area breadcrumb, overview, "why go" bullets, tips, practical row (hours, price band, accessibility, last verified), "Cara ke sini" transport block, map, nearby places, official link |
| Visitor basics | `/guidebook/panduan` (or `/guidebook/basics`) | Short bilingual articles: getting from airports/stations, public transport 101, payments (e-money/QRIS), apps to install, etiquette, safety, weather/rainy season, health/emergency numbers, connectivity/SIM, language phrases, halal food, tipping, peak-hour warnings |
| Transport handoff | `/routes` with prefilled destination | "Cara ke sini" opens the route planner with the guide place as destination; origin can be picked or geolocated later |

### 5.3 Place detail — "Cara ke sini"

- Compute nearest public-transport access from existing data: nearest stations/stops from the bundled GTFS snapshot and `COMMUTER_LOCATIONS`, walking estimate (existing haversine/access heuristic), and common lines serving them.
- Primary action **Buka di Cari rute** → `/routes?to=<slug>` (new deep-link contract): server resolves the guide place and prefills `destinationPlace` (`{ name, lat, lng, area, region, address? }`), preserving the address-search contract already accepted by `POST /api/routes/search`.
- Secondary action: ride-hailing handoff reuses `RouteHandoff` once a route is computed; on the detail page, a simple app-launch block for Gojek/Grab can be considered in Phase C.
- If live alerts are active near the place (flood, closure), surface a small notice linking to `/` (optional in Phase C).

### 5.4 Language toggle

- Language scope: guidebook pages + guide content only; existing commuter screens stay Indonesian.
- Mechanism: `lang` query handling plus a cookie (`radar.guide.lang`, `id` | `en`, 1 year) so the preference survives navigation; server components read the cookie and render the matching field. Default `id`, with `en` available in one tap.
- All dataset entries carry `name`, `summary`, `description`, `tips`, and article bodies in both languages; validation rejects missing translations.

### 5.5 States, responsive, accessibility

- Loading skeleton, empty-filter state with reset, error state with retry, map-unavailable schematic fallback (reuse existing pattern).
- Mobile-first: cards stack at 360–390px, filters scroll horizontally like the monitor layer bar, no horizontal overflow. Desktop 1440px: list + map side by side.
- Keyboard-reachable filters and markers, visible focus, semantic headings, alt text for images, `lang` attribute reflects chosen language.

## 6. Content model (curated dataset)

Location: `src/content/guidebook/` (checked into the repo). Suggested files:

- `places.json` — array of place records.
- `areas.json` — area metadata (slug, region, display names, short intro, hero note).
- `basics.json` — practical articles.
- `taxonomy.ts` — category/sub-category/area enums and labels in both languages.

Place record (draft):

```json
{
  "id": "jakarta-kota-tua",
  "slug": "kota-tua",
  "category": "sightseeing",
  "subcategory": "heritage",
  "area": "jakarta-barat",
  "region": "Jakarta",
  "lat": -6.1376,
  "lng": 106.8133,
  "name": { "id": "Kota Tua Jakarta", "en": "Jakarta Old Town" },
  "summary": { "id": "…", "en": "…" },
  "description": { "id": "…", "en": "…" },
  "tips": { "id": ["…"], "en": ["…"] },
  "hours": "Tue–Sun 09:00–17:00 (museum hours vary)",
  "priceBand": "free | cheap | moderate | premium",
  "accessibility": ["wheelchair-partial", "stroller-ok"],
  "tags": ["heritage", "museum", "walkable"],
  "transport": {
    "nearest": ["jakarta-kota"],
    "notes": { "id": "…", "en": "…" }
  },
  "officialUrl": "https://…",
  "image": { "src": "/guidebook/kota-tua.jpg", "credit": "…", "license": "CC BY-SA 4.0" },
  "lastVerified": "2026-12-16",
  "sources": ["https://…"]
}
```

Rules:

- Coordinates must fall inside Jabodetabek bounds (same bounding logic as the monitor feeds) and be checked against OpenStreetMap/Photon or official coordinates.
- `transport.nearest` ids must exist in the bundled GTFS snapshot or `COMMUTER_LOCATIONS`; unknown ids fail validation.
- Both languages required for `name`, `summary`, `description`, `tips`, and transport notes.
- Original writing only. No copied review/description text; factual details (hours, prices, official links) cite a source and `lastVerified`.
- Images: own/licensed photos with credit and license, or Wikimedia Commons images with attribution and license, or no image (designed soft icon placeholder). Never hotlink maps or scrape photos from review sites.
- Price bands are bands, not exact ticket prices, unless an official source is linked. No invented ratings; an optional editorial badge (e.g. "RADAR pick") may be used in Phase D if desired.

Transport access derivation:

- Map `area` to the existing `Region` values (`Jakarta | Bogor | Depok | Tangerang | Bekasi`), adding `Kepulauan Seribu` only if needed for guide metadata; coordinates are used for nearest-stop calculation.
- Add a small shared helper that, given `lat/lng`, returns the nearest 3–5 GTFS stations/stops with line names and walking distance. Reuse it in the detail page.

Validation tooling:

- `scripts/validate-guidebook.mjs` (or TS test) checks schema, unique ids/slugs, bounds, translation completeness, transport id existence, image files present, and `lastVerified` format.
- Run it in `npm test` and CI; contributors get precise error messages.

## 7. Routing and API design

- Content is static and read at build/request time from `src/content/guidebook/` — no database needed for browsing.
- Server helpers: `src/lib/guidebook/` with `getPlaces(filters)`, `getPlaceBySlug(slug)`, `searchGuidePlaces(query, lang)` (accent/case-insensitive over names, summaries, tags, area), `getNearby(lat, lng, category?)`, `getBasics(lang)`.
- Optional API for client-side filtering/map: `GET /api/guidebook/places?q=&category=&area=&lang=` returning lightweight markers/cards; detail pages remain server-rendered for SEO. Decide during Phase B whether client filtering over a build-time index is sufficient (preferred: no API needed for initial dataset size).
- Deep link `GET /routes?to=<slug>`: validate slug, resolve the place, prefill destination; unknown slug shows a gentle inline notice and an empty planner. Must not break existing route-search flows; add E2E coverage.
- SEO: metadata per locale, Open Graph title/description, canonical URLs, JSON-LD `TouristAttraction` / `LocalBusiness`/`LodgingBusiness`/`Restaurant` where appropriate.

## 8. Data sources, licensing, attribution

| Data | Source | Terms / handling |
| --- | --- | --- |
| Place descriptions & tips | Original writing by contributors | Dataset license to be confirmed before Phase B (proposal: CC BY-SA 4.0 for content, MIT for code) |
| Coordinates & map | OpenStreetMap / Photon / OpenFreeMap | ODbL attribution in UI; verify coordinates, never bulk-copy OSM descriptions |
| Transit access | Bundled GTFS snapshot, `COMMUTER_LOCATIONS` | Already attributed (Open-KRL, TransJakarta GTFS, ModaHub) |
| Photos | Own/licensed or Wikimedia Commons | Credit + license in data; store optimized local files under `public/guidebook/` |
| Hours, prices, official info | Official venue/tourism sites | Link `officialUrl` + `sources`, record `lastVerified`; review yearly |
| Live alerts near a place | Existing monitor pipeline | Reuse; no new third-party dependency |

Explicitly excluded: Google/TripAdvisor/Foursquare review text or ratings, scraped directories, paid places APIs, invented schedules or prices.

## 9. Delivery phases

Each phase ends with typecheck, unit tests, production build, E2E (Playwright, Chrome), and a Chrome check at 1440×1000 and 360–390px with no overflow.

### Phase A — Content foundation (shipped in Pass 12)

- Add taxonomy, types, server helpers, validation script, unit tests.
- Seed dataset: all six regions represented; target **~50–60 places** (sightseeing ~22, food ~16, accommodation ~10, plus a few practical/hub entries) and **8–12 visitor-basics articles**, all bilingual, with coordinates checked and `lastVerified` set.
- Suggested seed spread: Jakarta (Monas, Kota Tua, museums, Sudirman/SCBD, Kemang, Blok M, Chinatown, Ancol, TMII, Ragunan, etc.), Bogor (Botanical Gardens, Puncak gateway, Suryakencana food street), Depok (Margonda food, campus area), Tangerang (BSD, Kota Tangerang heritage, Soekarno-Hatta access), Bekasi (Summarecon, heritage streets), Kepulauan Seribu (Pulau Pari/Macán access via Ancol).
- Acceptance: validation passes; every record bilingual; every place has at least one valid transport reference or an explicit "ride-hailing only" note.

### Phase B — Guide UI (shipped in Pass 12)

- Add fifth tab in `PrimaryNav`; `/guidebook` browse with search, category/area filters, list + map toggle, guide markers; detail page `/guidebook/[slug]`; visitor basics pages; language toggle with cookie persistence; "Cara ke sini" link stub to `/routes`.
- i18n string table for guide UI only; existing app copy untouched.
- Acceptance: filters/search work on seed data; mobile 360/390 no overflow; keyboard operable; E2E covers browse → detail → language switch; screenshots for README/docs.

### Phase C — Route integration (shipped in Pass 12)

- Deep link `/routes?to=<slug>` prefilling destination; nearest-transit helper shown on detail ("Cara ke sini": nearest stations/stops, lines, walking estimate) and link to open planner; empty/unknown slug handling; optional nearby-alert notice.
- Acceptance: detail → planner produces route options with the guide place as destination; E2E covers desktop and mobile; existing Pass 1/8/9 route flows unchanged.

### Phase D — Community & personalization (planned; needs the database adapter)

- Saved places / simple itinerary list (guest `localStorage` first, then server for signed-in users after the DB adapter ships).
- Contributor workflow: issue template for new/updated places, `lastVerified` staleness report (highlight entries older than 12 months), optional "RADAR pick" editorial badge.
- Optional: "Places near this station/route" suggestions inside `/routes`.

## 10. Functional requirements (traceable)

| ID | Requirement | Phase |
| --- | --- | --- |
| GB-01 | Browse places by category and area in both languages | B |
| GB-02 | Free-text search across names, summaries, tags, areas | B |
| GB-03 | Map view with category markers and schematic fallback | B |
| GB-04 | Place detail with summary, description, tips, practical info, official link | B |
| GB-05 | "Cara ke sini" transport block with nearest transit and planner deep link | C |
| GB-06 | Visitor basics articles in both languages | B |
| GB-07 | Language toggle persisted across sessions | B |
| GB-08 | Dataset validation (schema, bounds, translations, transport ids, images) in tests/CI | A |
| GB-09 | Seed dataset covering all six Jabodetabek regions | A |
| GB-10 | Deep link `/routes?to=<slug>` prefills destination safely | C |
| GB-11 | Saved places / itinerary for guests and signed-in users | D |
| GB-12 | Freshness workflow: `lastVerified`, staleness report, contributor issue template | D |
| GB-13 | SEO metadata and structured data per place and locale | B/C |
| GB-14 | Attribution for OSM, photos, and external sources | B |

## 11. Non-functional requirements

- Keyless by default; content works without network beyond map tiles (schematic fallback still shows the guide).
- Honest labelling: hours/prices/price bands show `lastVerified`; transport times are estimates labelled as such; no fake ratings.
- Performance: dataset bundled or statically imported; guide pages server-rendered/cached; images optimized and lazy.
- Accessibility: semantic landmarks, labels, focus states, contrast, `lang` attribute, keyboard-operable filters.
- Mobile-first: all guide screens verified at 360–390px and 1440px, zero horizontal overflow, bottom tab fits five items.
- Tests hermetic; validation and browsing logic unit-tested; E2E uses mocked map style like existing monitor specs.
- Open content: adding a place requires only editing JSON and running validation; no schema migrations.

## 12. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Stale hours/prices or closed venues | `lastVerified` + official links; yearly review; show "check official page" note; no exact prices without source |
| Copied text / license problems | Original writing rule; source URLs recorded; images only own/Commons with credit; review checklist in CONTRIBUTING |
| All-Jabodetabek breadth vs quality | Seed target sized to ~50–60 verified places; region filter visible; contributors expand via PRs; "coverage" indicated instead of pretending completeness |
| Translation drift between ID/EN | Validation requires both; PR checklist asks bilingual review; UI fallback never blank |
| OSM/Photon rate limits or downtime | Coordinates verified at contribution time and stored; runtime does not depend on live geocoding for guide pages |
| Map performance with many markers | Category/area filtering, clustering if count grows; initial dataset small |
| Bottom nav crowding at 360px | 5-item grid with short labels; verify in Phase B mobile E2E |
| Content dataset license unclear | Decide dataset license before Phase B (proposal CC BY-SA 4.0) and add to README/CONTRIBUTING |

## 13. Open questions to confirm before Phase B

1. **Dataset license** for written guide content (proposal: CC BY-SA 4.0 for content, MIT stays for code).
2. **Photos**: invest in licensed/Wikimedia photos for the seed set, or ship with designed soft illustrations/placeholders first?
3. **Editorial picks**: include an editorial "RADAR pick" badge/label from the start, or keep the guide purely descriptive initially?
4. **Guide UI naming**: tab label `Panduan` (Indonesian) with English toggle `Guide`; confirm preferred label.
5. **Phase order**: guidebook phases B–C before the database adapter, or database adapter first (needed for accounts/reports/server-synced trips on Vercel and for Phase D saved places)?
