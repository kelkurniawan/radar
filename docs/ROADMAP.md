# RuteKita Roadmap

RuteKita exists to make it easier to move around Jabodetabek without a car — connecting ride-hailing, taxis, KRL, MRT, LRT, TransJakarta, Transjabodetabek, JakLingko, and park-and-ride into one comparison, plus a live picture of disruptions. The roadmap below is a living list; open an issue or start a discussion if you want to own one of these.

## Shipped (Passes 1–12)

- [x] Route discovery with 13–15 options per search, fares in IDR, optimal-route scoring
- [x] Ride-hailing app handoff (mobile app links, desktop web links, copy fallback)
- [x] Optional accounts, co-ride board with privacy rules
- [x] Live monitor: community reports + Waze for Cities feed (when configured)
- [x] MapLibre + OpenFreeMap soft map, 2D/3D, offline schematic fallback
- [x] GTFS schedule-based public-transport positions across seven networks
- [x] Real road routing (OSRM/Valhalla) and live place search (Photon/Nominatim)
- [x] Indonesian street-address parsing, scheduled trips, in-app reminders
- [x] PetaBencana.id citizen reports, six Indonesian news RSS feeds, lazy official X timeline
- [x] TomTom Traffic live road incidents and flow tiles on the live map (optional free-tier key, server-side proxy, © TomTom attribution)
- [x] Sign-in-gated bilingual Jabodetabek guidebook (Pass 12): 50 curated places across six regions, search/filter/list-map views, detail pages with nearest public transport, `/routes?to=<slug>` handoff, 10 visitor-basics articles, ID/EN toggle

## Next up

### 1. Persistent database for hosted deployments

On Vercel the local JSON file store (`.data/rutekita-store.json`) does not survive between serverless requests, so accounts, co-ride posts/requests, community reports, and server-side scheduled trips are demo-only there. The sign-in-gated guidebook keeps working for the 7-day signed session after signup/signin (guidebook pages accept signed session claims directly), but creating an account or signing in again still needs a persistent store. Add a storage adapter (for example PostgreSQL/Neon or an Upstash/Vercel KV-compatible service on its free tier) behind the existing store interface in `src/lib/server/store.ts`, selected by `DATABASE_URL`, while keeping the file store as the zero-config local default. Add migrations or schema initialisation and tests that run against the adapter or an in-memory double.

### 2. Multi-location trips

Support planning with more than one place — chained A → B → C legs, one origin with several destinations, or up to 10 stops via OSRM waypoints — without breaking the current single-pair flow. Scope is not yet decided (see the open issue when filed).

### 3. Tourist & newcomer guidebook — Phase D follow-ups

> **Shipped in Pass 12 (Phases A–C):** the sign-in-gated `Panduan` tab now covers 50 curated bilingual places across all six Jabodetabek regions, list/map browsing with search and filters, detail pages with nearest public transport, `/routes?to=<slug>` handoff into the planner, and 10 visitor-basics articles. **Plan:** [GUIDEBOOK_PLAN.md](GUIDEBOOK_PLAN.md).

Ideas for the next phase (not started):

- Saved places and simple itineraries (guest `localStorage`, then server after the database adapter)
- Contributor workflow: issue template, `lastVerified` staleness report, and optional editorial "RuteKita pick" badge
- Licensed or Wikimedia photos with credit, replacing text-only place cards where useful
- Multi-day or half-day itineraries that reuse the route planner
- Places near a station or route inside `/routes`, and live alerts surfaced near a guide place
- Open, attributed data sources (OpenStreetMap, official tourism boards) with clear provenance — never copied reviews or scraped listings

### 4. More official alert sources

- Optional BMKG earthquake/weather and BPBD feeds where an official public interface exists
- Real-time operator arrivals only if an official free GTFS-RT or API feed becomes available; otherwise keep timing positions clearly labelled as schedule estimates

### 5. Polish and accessibility

- Translate remaining English option summaries in `RIDE_SPECS`
- Remove the legacy `wazeEmbed` flag from `/api/monitor`
- Expand keyboard and screen-reader coverage; add Indonesian/English language toggle

## How to propose changes

Open a feature request issue with the problem, the user segment you are helping, and the data source you would use (including its license/terms). Please keep the [contributing ground rules](CONTRIBUTING.md) in mind — especially: no scraping unofficial endpoints, honest labelling of estimates, and keyless-by-default.
