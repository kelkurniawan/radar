<div align="center">

# RuteKita

**One route, one plan for Jabodetabek.**
An open-source commuter companion that pulls ride-hailing, taxis, KRL, MRT, LRT, TransJakarta, feeder buses, and live disruption alerts into one honest, mobile-first view.

[![CI](https://github.com/kelkurniawan/rutekita/actions/workflows/ci.yml/badge.svg)](https://github.com/kelkurniawan/rutekita/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Next.js 16](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)](tsconfig.json)
[![Tests: 238 passing](https://img.shields.io/badge/tests-238%20passing-brightgreen.svg)](tests)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-ff69b4.svg)](CONTRIBUTING.md)

**Live demo:** [rutekita-seven.vercel.app](https://rutekita-seven.vercel.app) · [Quick start](#quick-start) · [Features](#feature-tour) · [Roadmap](docs/ROADMAP.md) · [Contributing](CONTRIBUTING.md) · [Technical reference](docs/REFERENCE.md)

</div>

![RuteKita live monitor on desktop](docs/screenshots/monitor-desktop.png)

## Why RuteKita exists

Getting around Jabodetabek means stitching together ride-hailing apps, taxis, KRL, MRT, LRT, TransJakarta, feeders, and park-and-ride — often while a flood, landslide, or stalled train changes the plan. RuteKita is an open project to improve that integration for people who live and commute here: one place to compare cost and travel time, hand off to the right app, see what is happening on the network right now, and share rides with neighbours.

Everything core works **without API keys or paid services**, and every estimate is labelled as an estimate. Where data is unavailable, the app says so instead of inventing it.

> **Guidebook:** RuteKita now includes a sign-in-gated, bilingual guidebook for visitors and newcomers to Jabodetabek — 50 curated spots for sightseeing, food, and accommodation across six regions, visitor basics, and one-tap handoff into the route planner. See the [roadmap](docs/ROADMAP.md#3-tourist--newcomer-guidebook--phase-d-follow-ups) for what comes next.

## What you can do

| | |
| --- | --- |
| **Live network pulse** — soft map of schedule-based vehicles (7 transit networks), PetaBencana.id citizen reports, Indonesian news incident alerts, optional Waze for Cities feed, optional TomTom Traffic live road feed (incidents + flow tiles), community reports | **Plan a trip** — street-address search from OpenStreetMap, 13–15 options (ride-hailing, 5 taxis, KRL, TransJakarta, park-and-ride, combinations), real road routing, fares in IDR |
| **Hand off and go** — mobile opens provider apps (or verified store listings), desktop opens official sites; copy fallback always available | **Ride together** — optional accounts, co-ride board with seats, requests, and privacy rules for exact pickup points |
| **Scheduled trips & reminders** — save a departure, reminder lead, and note; in-app toast plus optional browser notification | **Official X panel** — six official Jakarta traffic/transport accounts, lazy-loaded only when you press *Muat feed* |
| **Guidebook for visitors & newcomers** — sign-in-gated, bilingual ID/EN guide to 50 curated places (sightseeing, food, accommodation) across six regions, with search, filters, list/map views, nearest public transport, and one-tap route planner handoff | **Visitor basics** — 10 bilingual practical articles: arrival at CGK, public transport 101, payments & QRIS, apps, etiquette and safety, rainy season, peak hours, halal food, SIM/connectivity, and health/emergency |

<table>
  <tr>
    <td width="62%"><img src="docs/screenshots/routes-desktop.png" alt="Route planner with 15 options and map"></td>
    <td width="38%"><img src="docs/screenshots/monitor-mobile.png" alt="Live monitor on a 390px phone: sources and social panel"></td>
  </tr>
  <tr>
    <td align="center"><em>Route planner: Cibubur → SCBD, 15 options</em></td>
    <td align="center"><em>Live monitor on mobile</em></td>
  </tr>
</table>

## Quick start

```bash
git clone https://github.com/kelkurniawan/rutekita.git
cd rutekita
npm install
npm run dev
```

Open <http://localhost:3000>. No environment variables are needed — place search, routing, the map, transit schedules, and the live alert feeds all work keyless. The guidebook at `/guidebook` needs a quick sign-up or sign-in (local file store). To use optional Google Maps, a Waze for Cities feed, or TomTom Traffic live road feed, copy `.env.example` to `.env.local`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run typecheck` | Strict TypeScript check |
| `npm test` | Vitest unit suite — 238 tests, no network calls |
| `npm run test:e2e` | Playwright suite — 30 tests, uses installed Google Chrome |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |

<details>
<summary><b>Try this first: a two-minute tour</b></summary>

1. **Peta live (`/`)** — scroll the left map and the right panel. Filter *Sumber* by **PetaBencana**, **Berita**, **Waze**, or **TomTom** (Waze shows *Belum dikonfigurasi* until `WAZE_FEED_URL` is set; TomTom shows *Belum dikonfigurasi* until `TOMTOM_API_KEY` is set). Click a marker to see where, when, and the source. Toggle map layers and try the 2D/3D button.
2. **Cari rute (`/routes`)** — type `Jl. Swadaya Dalam No. 24` or pick a quick sample such as *Cibubur Junction → Sudirman*, press **Cari rute**, then compare options on the map (tap shadow lines to switch) and open a handoff panel.
3. **Co-ride (`/coride`)** — sign up with any email (local file store on your machine), post a ride, or open a second browser profile to request a seat.
4. **Jadwal (`/scheduled`)** — press **Jadwalkan** on a route card and wait for the reminder toast.
5. **Panduan wisata (`/guidebook`)** — sign up or sign in, then search or filter 50 places, switch ID/EN, open a place and press **Buka di Cari rute** to prefill the planner, and read **Panduan praktis untuk pendatang** at `/guidebook/panduan`.

</details>

## Feature tour

<details>
<summary><b>Live monitor — where, when, and the source for every alert</b></summary>

- **PetaBencana.id** citizen reports (keyless API, last 6 hours, Jabodetabek): point and time from the reporter, city, flood depth/text, photo when supplied. Attribution: PetaBencana.id (CC BY-NC 4.0 / CC BY 4.0).
- **News incident alerts** from six public Indonesian RSS feeds (Detik, CNN Indonesia, Antara, Tribun Jakarta, Warta Kota, CNBC Indonesia), classified into flood, accident, road closure, transit disruption, or congestion. Each card links to the original article and marks its location as **Lokasi perkiraan** — a headline-keyword approximation, never a precise claim.
- **Official X panel** for TMC Polda Metro Jaya, KAI Commuter, Jasa Marga, BPBD DKI Jakarta, Dishub DKI Jakarta, and TransJakarta. Nothing loads from X until you press **Muat feed**; the official embed appears with a direct `x.com` link and an honest fallback message. No scraping, no stored posts.
- **Waze for Cities** feed for alerts and jam lines on our own map (set `WAZE_FEED_URL`); Waze opens in a new tab, never embedded.
- **TomTom Traffic** live road feed (optional free key: set `TOMTOM_API_KEY`): Jabodetabek road incidents (accidents, jams with estimated delay, closures, roadworks, flooding) plus live traffic-flow tiles in TomTom's `relative0` colour ramp on our own map. A server-side proxy keeps the key off the client; when active, the flow tiles replace the heuristic corridor estimate and the legend switches to **Arus lalu lintas TomTom · live** with **© TomTom** attribution. The free "Start building" plan needs no credit card and includes 2,500 incident requests and 50,000 tile requests per day. TomTom caps an incident bbox at 10,000 km², so the Jabodetabek box is queried as two adjacent halves and merged. Nothing is scraped.
- **Community reports** from signed-in users, active for 3 hours, with duplicate and rate limits.
- **Schedule-based vehicles** for KRL, MRT, LRT, TransJakarta, Transjabodetabek, JakLingko, Royaltrans, and Bus Integrasi, computed from bundled GTFS timetables and clearly labelled as estimates — not operator GPS.
- Every card shows a source chip (`PetaBencana · Laporan warga`, `Detik · Berita`, `Waze · Otomatis`, `TomTom Traffic · Otomatis`), place, relative time + `HH:MM WIB`, and outlet links.

</details>

<details>
<summary><b>Route search — Indonesian addresses, real roads, and honest options</b></summary>

- **Place search** merges 52 curated commuter locations with live OpenStreetMap results from Photon and Nominatim (bounded to Jabodetabek, deduped). Indonesian address parsing understands `Jl.`, house numbers, RT/RW, kelurahan, kecamatan, kode pos, and OSM alternative street names.
- **Routing** asks OSRM (driving) with a Valhalla fallback for road distance, duration, and geometry, then falls back to an offline heuristic if both are unreachable — and says which source it used.
- **Options** cover GoRide, GrabBike, GoCar, GrabCar, inDrive, SMDrives, Blue Bird, Silver Bird, Express Taxi, GrabTaxi, Green SM, KRL, TransJakarta, KRL + GoRide, and Park & Ride + KRL.
- **Fares and scoring** are deterministic heuristics in IDR (never official quotes). The engine highlights *Best overall*, *Cheapest*, *Fastest*, and *Least macet*.
- **Map** uses MapLibre GL JS with the keyless OpenFreeMap tiles and the local RuteKita Soft style; optional Google Maps key supported; offline schematic fallback when WebGL or style fails.

</details>

<details>
<summary><b>Handoff, co-ride, and scheduled trips</b></summary>

- **Handoff** opens the provider app on phones (documented schemes or verified store listings — never invented) and the official website on desktop; the other target stays visible, and **Salin detail** copies a plain-text summary.
- **Co-ride** lets signed-in commuters post seats, request seats, and accept or decline. Exact pickup/dropoff text is revealed only to the post owner or an accepted requester.
- **Scheduled trips** live in `localStorage` for guests and on the server for signed-in users, with a 25-second reminder poll, in-app toasts, and optional browser notifications while the app is open.

</details>

<details>
<summary><b>Guidebook for visitors & newcomers — sign-in gated, bilingual, linked to the planner</b></summary>

- **50 curated places across six regions** — Jakarta, Bogor, Depok, Tangerang, Bekasi, and Kepulauan Seribu, split into sightseeing (26), food (13), and accommodation (11), all bilingual in `src/content/guidebook/places.json`. `scripts/validate-guidebook.mjs` checks unique slugs, Jabodetabek bounds, both languages, taxonomy, `lastVerified`, and basics articles.
- **Sign-in gate** — `/guidebook`, `/guidebook/[slug]`, and `/guidebook/panduan` redirect signed-out visitors to `/signin?next=…`; after sign-in or sign-up you return to the requested page. Guidebook pages also accept the signed session cookie directly, so the guide keeps working for the 7-day session on serverless hosting where the account file store is ephemeral (see the hosting note below).
- **Browse, filter, and map** — free-text search across names, summaries, areas, and tags in both languages; category and six-region filters; result count, reset, and empty state; list/map toggle with category-coloured MapLibre markers and a schematic fallback.
- **Bilingual ID/EN toggle** — cookie `rutekita.guide.lang` (1 year) switches guide UI and content; the existing commuter screens stay Indonesian.
- **Place detail** — description, practical tips, hours, price band, accessibility, last verified, official and source links, nearby places, and a **Cara ke sini** block with nearest public transport from the bundled GTFS snapshot (labelled as an estimate) and **Buka di Cari rute** → `/routes?to=<slug>`.
- **Route planner handoff** — `/routes?to=<slug>` resolves the guide place server-side, prefills it as the destination, and returns normal route options; an unknown slug shows an inline notice and keeps the sample route.
- **Visitor basics** — 10 bilingual articles at `/guidebook/panduan`: arrival at CGK, public transport 101, payments (e-money/QRIS), apps to install, etiquette and safety, rainy season, peak hours, halal food, connectivity/SIM, and health/emergency.

</details>

<details>
<summary><b>Developer-friendly API surface</b></summary>

| Endpoint | Purpose |
| --- | --- |
| `POST /api/routes/search` | Route options, fares, scoring, handoff payloads, `dataSources` |
| `GET /api/locations/search?q=&limit=` | Curated + OpenStreetMap place search |
| `GET /api/monitor` | Reports, automatic alerts, source statuses, disclaimer |
| `POST /api/monitor/reports`, `PATCH /api/monitor/reports/:id` | Create / resolve community reports |
| `GET /api/traffic/waze` | Waze for Cities jam lines (raw or GeoJSON payloads) |
| `GET /api/traffic/tomtom/:z/:x/:y` | Server-side proxy for TomTom flow tiles (transparent PNG when unconfigured) |
| `/api/auth/*`, `/api/coride/*`, `/api/scheduled/*` | Optional accounts, co-ride, scheduled trips |
| `/guidebook`, `/guidebook/[slug]`, `/guidebook/panduan` | Sign-in-gated bilingual guidebook pages (server-rendered from bundled JSON; redirect to `/signin?next=…`) |

Full request/response contracts: [Technical reference — APIs](docs/REFERENCE.md#search-api).

</details>

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Next.js App (browser)"]
    M["Peta live /"] --- R["Cari rute /routes"] --- C["Co-ride /coride"] --- S["Jadwal /scheduled"] --- G["Panduan /guidebook"]
    ML["MapLibre + RuteKita Soft style"] --- X["Lazy X embed (optional)"]
  end
  subgraph Server["Next.js API routes (server)"]
    RS["/api/routes/search"] --- LS["/api/locations/search"] --- MS["/api/monitor"] --- AU["/api/auth · /api/coride · /api/scheduled"] --- GU["/guidebook pages (auth-gated)"]
  end
  subgraph Feeds["External sources"]
    OSM["Photon · Nominatim · OSRM · Valhalla (OpenStreetMap)"]
    GTFS["Bundled GTFS schedules"]
    PB["PetaBencana.id reports"]
    RSS["Indonesian news RSS (6 outlets)"]
    WZ["Waze for Cities feed (optional)"]
    TT["TomTom Traffic (optional key)"]
    GM["Google Maps (optional key)"]
    GB["Bundled guidebook JSON (50 places · 10 basics)"]
  end
  Browser --> Server
  RS --> OSM
  RS --> GTFS
  LS --> OSM
  MS --> PB
  MS --> RSS
  MS --> WZ
  MS --> TT
  AU --> FS["File store (.data) — local; DB adapter next"]
  GU --> GB
  Browser --> ML
  ML --> Tiles["OpenFreeMap vector tiles"]
  ML --> TPROXY["/api/traffic/tomtom/:z/:x/:y"]
  TPROXY --> TT
```

## Data sources and attribution

| Source | Access | Used for |
| --- | --- | --- |
| OpenStreetMap — Photon, Nominatim, OSRM, Valhalla, OpenFreeMap | Free, keyless | Place search, addresses, road routing, map tiles |
| Open-KRL & public GTFS schedules (TransJakarta, ModaHub MRT/LRT) | Bundled snapshot | Transit route planning and schedule-based vehicle estimates |
| PetaBencana.id | Free, keyless API | Citizen reports on the live monitor |
| Detik, CNN Indonesia, Antara, Tribun Jakarta, Warta Kota, CNBC Indonesia RSS | Free public RSS | News incident alerts, linked back to each outlet |
| X official timeline (`platform.twitter.com/widgets.js`) | Free official embed | Official accounts panel, loaded only on request |
| Waze for Cities | Partner URL/token (optional) | Automatic alerts and jam lines (never embedded/scraped) |
| TomTom Traffic | Free tier key, server-only (optional) | Live road incidents and flow tiles; attribution **© TomTom** |
| Google Maps JavaScript API | Optional key, billing required | Optional map/traffic layer |

Attribution is preserved in the UI and must stay that way when you contribute. See [CONTRIBUTING.md](CONTRIBUTING.md) for the ground rules — especially: **never scrape unofficial endpoints**.

## Deploying and hosting notes

The app is a standard Next.js app and deploys to [Vercel](https://vercel.com/new/clone?repository-url=https://github.com/kelkurniawan/rutekita) as-is. Set `AUTH_SECRET` to a long random value in production; the search, map, and core alert feeds need no keys. Optional live traffic is enabled by setting `TOMTOM_API_KEY` (server-only) in the deployment's environment variables.

> **Known limitation on serverless hosting:** accounts, co-ride posts/requests, community reports, and server-side scheduled trips use a JSON file store (`.data/rutekita-store.json` locally). On Vercel that filesystem is ephemeral, so those features are **demo-only** in the hosted preview. The sign-in-gated guidebook keeps working for the 7-day signed session after sign-up/sign-in because its pages accept the signed session token directly, but creating an account or signing in again still needs a store that persists. Live map feeds, route planning, handoff, place search, and guest scheduled trips work fully. A database adapter is the first item on the [roadmap](docs/ROADMAP.md#1-persistent-database-for-hosted-deployments).

## Roadmap

- [x] Passes 1–12: route search, handoff, accounts/co-ride, live monitor, soft map, GTFS schedule vehicles, real routing, scheduled trips, Indonesian addresses, taxis, PetaBencana/news/X alerts, TomTom live road incidents and flow tiles (optional free key), and the sign-in-gated bilingual Jabodetabek guidebook
- [ ] Persistent database adapter for hosted deployments (Postgres/Redis free tier, file store stays local default)
- [ ] Multi-location trips (chained legs or up to 10 stops)
- [ ] **Guidebook Phase D** — saved places/itineraries, contributor freshness workflow, licensed photos, editorial picks ([plan](docs/GUIDEBOOK_PLAN.md) · [roadmap notes](docs/ROADMAP.md#3-tourist--newcomer-guidebook--phase-d-follow-ups))
- [ ] More official alert sources (BMKG/BPBD where a public interface exists) and real-time arrivals if an official feed becomes available
- [ ] Translate remaining English option summaries, remove the legacy `wazeEmbed` flag, accessibility polish

Have an idea? Open a [feature request](https://github.com/kelkurniawan/rutekita/issues/new/choose).

## Contributing and collaborators

Contributions are welcome — code, data sources, design, Indonesian copy, documentation, or testing on real phones.

- Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, ground rules, and how to add a feed.
- Browse [open issues](https://github.com/kelkurniawan/rutekita/issues) or the [roadmap](docs/ROADMAP.md) for something to pick up.
- Find the full pass-by-pass history and API reference in [docs/REFERENCE.md](docs/REFERENCE.md).

Maintainers can add collaborators with write access:

```bash
gh api -X PUT repos/kelkurniawan/rutekita/collaborators/<github-username> -f permission=push
```

## Verification

- `npm run typecheck` — clean
- `npm test` — 238/238 passing across 15 files (hermetic; remote calls injected or stubbed), plus `node scripts/validate-guidebook.mjs` validating 50 places and 10 basics articles
- `npm run build` — production build succeeds
- `npm run test:e2e` — 30/30 passing in Google Chrome (desktop + mobile flows, including Pass 12 guidebook gate, browse/search/filter/map/language/detail/route-prefill/basics and 390px overflow checks; Pass 11 TomTom active/unconfigured flows use mocked snapshots and tiles because no real key is committed)
- Live checks in Chrome at 1440×1000 and 390×844 (iPhone UA, touch, DPR 3): zero horizontal overflow, zero page errors; hosted preview returns 200 and live PetaBencana/news feeds active

Detailed verification logs for each pass are in [docs/REFERENCE.md](docs/REFERENCE.md#verification).

<details>
<summary><b>FAQ</b></summary>

**Is the data live?** Partly. Place search, road routing, PetaBencana reports, news alerts, and (when configured) Waze and TomTom Traffic are fetched live. Transit vehicle positions are computed from GTFS timetables and labelled as estimates. Without a TomTom key, road traffic corridors and fare multipliers are heuristics, not operator quotes or sensors.

**Do I need API keys?** No. Optional keys/feeds — including `TOMTOM_API_KEY` for live road incidents and flow tiles — are documented in `.env.example`.

**Why do sign-up/co-ride not persist on the Vercel demo?** Serverless filesystems are ephemeral; the file store works locally. A database adapter is the next roadmap item.

**Why can't I see live GPS positions for KRL or TransJakarta?** No free official real-time vehicle feed is available, and unofficial reverse-engineered endpoints are excluded on purpose. An official adapter can plug into the existing vehicle snapshot interface.

**Can I add another alert source or city?** Yes — follow the feed pattern described in [CONTRIBUTING.md](CONTRIBUTING.md#adding-a-feed) and keep attribution and honesty rules intact.

</details>

## License

Code is released under the [MIT License](LICENSE). Data and embeds remain subject to their own terms and attribution (OpenStreetMap, OpenFreeMap, PetaBencana.id CC BY-NC 4.0 / CC BY 4.0, Open-KRL CC-BY-4.0, news outlets, X, Waze for Cities, TomTom, Google).
