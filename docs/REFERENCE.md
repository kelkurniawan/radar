# RADAR — Technical Reference & Pass History

> This document keeps the full pass-by-pass feature log, API reference, architecture tree, estimation rules, and verification history. For the project overview, quick start, roadmap, and contributing guide, start at the [README](../README.md).

## Project summary

A focused, mobile-first route-discovery web app for Jabodetabek commuters: the landing screen (`/`) is a live monitoring map of road conditions, incidents, transit lines, and public-transport vehicle progress estimated from real GTFS schedules, while `/routes` lets you search an origin and destination by street address, compare 5–15 route and accommodation options (ride-hailing, metered taxis, KRL, TransJakarta, and combinations), inspect estimated fares and travel times, and hand off ride-hailing trips to provider apps. The mobile-app-first map home (`/`) pairs a full-screen map with a draggable bottom sheet (Laporan, Pengingat, Armada, Info) and a **+ Lapor** dialog, the standalone landing page (`/mulai`) explains the product, and a public, read-only bilingual Jabodetabek guidebook (`/guidebook`) adds 50 curated sightseeing, food, and accommodation places across six regions, visitor basics, and one-tap handoff into the route planner.

The live map uses a friendly, illustrated **RADAR Soft** visual language (pastel map, rounded icons, gentle alert signs) designed to translate cleanly into a mobile app. Public-transport positions come from GTFS Schedule timetables (KRL, MRT, LRT, TransJakarta, Transjabodetabek, JakLingko, Royaltrans, Bus Integrasi) and are clearly labelled as schedule estimates — not official operator GPS or live sensors. Ride-hailing platforms (Gojek, Grab, inDrive, SMDrives) are never live-tracked; they only appear in route search and app handoff.

Built with **Next.js 16 (App Router) + TypeScript + Tailwind CSS v4**, following the BRD, PRD, and TRD/FSD.

## What is included

### Pass 1 — Route discovery

- **Jabodetabek search** — 52 curated commuter locations across Jakarta, Bogor, Depok, Tangerang, and Bekasi, plus live OpenStreetMap (Photon) lookup for any other station, neighbourhood, or landmark inside Jabodetabek. Autocomplete merges both sources, free text is geocoded server-side, and there are five one-click quick samples.
- **5–15 route/accommodation options** per search, mixing GoRide, GrabBike, GoCar, GrabCar, inDrive, SMDrives, metered taxis (Blue Bird, Silver Bird, Express Taxi, GrabTaxi, Green SM), KRL Commuter Line, TransJakarta, KRL + GoRide, and Park & Ride + KRL. Typical searches return 13 or 15 options.
- **Estimated pricing in IDR** — provider base fares, per-km rates, minimum fares, distance-based KRL fares, flat TransJakarta fares, peak surge, and combined first/last-mile fares. Every option includes a fare range and leg-by-leg breakdown.
- **Optimal route scoring** — weighted blend of cost, duration, traffic risk, and fare risk (`0.42 / 0.38 / 0.10 / 0.10`), with one clearly highlighted **Best overall** option plus Cheapest, Fastest, and Least macet highlights.
- **Map panel** — uses Google Maps JavaScript API when `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` is set. Without a key (the default) it renders the MapLibre **RADAR Soft** map with real road geometry: every option is drawn faintly and the selected one is highlighted. If WebGL, the worker, or the vector style fails, it degrades to the designed schematic Jabodetabek map.
- **Departure context** — leave now, 07:30 WIB, or 17:30 WIB. The engine evaluates morning/evening weekday peaks in `Asia/Jakarta`, adjusting traffic and surge estimates.
- **Graceful states** — loading shimmer, abortable searches, stale-response protection, retry, clear API errors, and empty state.

### Pass 2 — App handoff and alert badges

- **Ride-hailing handoff panel** on direct ride options (GoRide, GoCar, GrabBike, GrabCar, inDrive, SMDrives) and on the GoRide leg of a combined KRL + GoRide trip:
  - App-scheme deep link (`gojek://`, `grab://`, `indrive://`, `smdrives://`) carrying service, scope, pickup/dropoff names and coordinates, fare estimate, departure time, and `source=radar`.
  - Official web fallback link where a public site is confirmed (Gojek, Grab, inDrive); SMDrives intentionally has no fallback link.
  - **Salin detail** button copies a plain-text trip summary (Clipboard API with hidden-textarea fallback) in case the app link does not open.
  - Clear disclosure that app links are best-effort, only open the app when installed, and never book automatically.
  - Combined KRL + GoRide handoffs cover only the last-mile GoRide leg (station → destination) and use that leg's fare, not the trip total. Pure transit options have no handoff.
- **High macet / High fare badges** with short reasons on route cards, driven by the engine's deterministic traffic and fare evaluation (`macetStatus === "high"`, `fareAlert` and `fareLevel`). Badges stay visible on collapsed cards.

### Pass 3 — Accounts

- **Authentication** — sign up (`name`, `email`, `password`, `homeArea`), sign in, sign out, and session lookup. Passwords are hashed with scrypt; sessions use an HMAC-SHA256 signed, `HttpOnly`, `SameSite=Lax` cookie valid for 7 days.
- **What accounts unlock** — sending community road reports (`POST /api/monitor/reports`) and server-synced scheduled trips and reminders (`/api/scheduled`). Guests can still use the map, route search, the public guidebook, and browser-only scheduled trips.
- **Persistence** — lightweight file-backed JSON store at `.data/radar-store.json` (override with `RADAR_DATA_FILE`; legacy `RUTEKITA_DATA_FILE` is still accepted as a fallback), with serialized transactions, atomic temp-file rename, `0600` file mode, and corrupt-file protection (never overwritten automatically).
- **Co-ride removed (Pass 13)** — the Co-ride board, API routes, components, server helpers, types, tests, and copy were deleted. Stored legacy `posts`/`requests` keys in old store files are ignored.

### Pass 4 — Live monitor

- **Public landing page `/`** (legacy `/monitor` redirects here) — anyone can view active road conditions and the live soft map; signed-in commuters can submit reports. Polling refreshes the snapshot every 30 seconds while the tab is visible.
- **Community reports** — type (macet, banjir, kecelakaan, penutupan jalan, gangguan transit, lainnya), severity (rendah/sedang/tinggi), curated location, optional landmark, and description. Reports expire after 3 hours, are pruned after 7 days, cap at 5 active reports per user, and reject duplicate active reports for the same reporter/location/type. Owner-only resolution marks a report selesai.
- **Automatic sources** — optional Waze for Cities GeoJSON feed (`WAZE_FEED_URL`, optional `WAZE_FEED_TOKEN`) parsed into Jabodetabek-bounded alerts with a 120s success / 30s error cache, stale-alert retention on refresh failure, and honest `not-configured` / `error` source states. Waze itself is never embedded: there is one map (ours), with a **Buka Waze** link that opens Waze in a new tab. An unofficial Waze endpoint is never scraped.
- **Privacy** — report responses expose only the reporter's display name, never email; resolving is restricted to the report owner inside the serialized store transaction.
- **Persistence** — reports live in the same file-backed JSON store as auth and scheduled-trip data, with backward-compatible migration for older store files.

### Pass 5 — Free interactive map and animation

- **MapLibre GL JS + OpenFreeMap** — keyless, free interactive vector map driven by the local **RADAR Soft** style (`/map/soft-style.json`, OpenMapTiles / OpenStreetMap data from OpenFreeMap). No API key or billing account is required.
- **2D/3D view** — opens flat in 2D for clarity; the `Tampilan 2D` / `Tampilan 3D aktif` toggle eases to a tilted 3D view (`pitch 48`, `bearing -14`). The soft style includes cream extruded buildings at zoom ≥ 14 using `render_height`/`render_min_height`. MapLibre controls provide zoom, compass, and attribution.
- **Anime.js motion** — new incident markers pop in with a staggered scale/fade, the selected marker pulses, and incident cards stagger in on filter/refresh changes. All motion respects `prefers-reduced-motion`.
- **Deterministic fallback** — if WebGL is unavailable or the vector style cannot load within 10 seconds, the panel degrades to an offline soft schematic map that still draws traffic corridors, rail/bus lines, stations, vehicles, and alerts with an honest offline badge.
- **Optional Google Maps mode** — when `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` is set, the RADAR map tab uses Google Maps with a native traffic layer and falls back to the schematic on failure. Without a key, MapLibre + RADAR Soft is used.
- **Worker asset** — `postinstall` copies the MapLibre v6 worker to `public/maplibre-gl-worker.mjs`; the component calls `maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs")` so the worker works under Next.js/Turbopack.

### Pass 6 — RADAR Soft design, and mobile-first shell

- **Soft map design system** — warm paper base (`#F4EFE4`), pastel water/parks/landcover, cream road ribbons, dashed rail, sand-toned 3D buildings, and Noto Sans labels. The map reads like an illustrated transit diagram rather than a satellite/real-estate map.
- **Soft vehicle icons** — distinct rounded SVG glyphs for KRL, MRT, LRT, and bus inside pastel circular badges tinted by line colour. The same glyphs render in React cards and MapLibre DOM markers.
- **Soft alert / monitoring signs** — six incident types (macet, banjir, kecelakaan, penutupan, gangguan-transit, lainnya) each with its own rounded glyph and pastel theme, plus a severity ring and pip (low mint, medium amber, high coral with a soft pulse when selected). Used consistently on the map, detail popover, and report cards.
- **Live landing experience** — `/` shows the map first, layer toggles (`Lalin`, `Bus`, `Rel`, `Armada`), a horizontally scrollable "Kendaraan berjalan" rail with progress cards, selectable vehicle detail (direction, next stop, progress bar, ETA/speed), and the active-action feed beside it. Selecting an incident or vehicle updates the shared map/detail state; Escape clears vehicle selection.
- **Mobile-first navigation** — a single global bottom tab bar on every screen size with safe-area padding (Peta, Rute, Panduan, Jadwal since Pass 12; hidden on `/mulai` since Pass 13), rendered once by the root layout. Card grids collapse to one column, and every page was checked for zero horizontal overflow at 360px and 390px. The Pass 13 map shell supersedes the earlier rail layout with a full-height map, bottom sheet, and report dialog.

### Pass 7 — Real GTFS schedule data, public transport only

- **Real transit network from GTFS Schedule** — `scripts/build-transit-schedule.mjs` reads public GTFS feeds and writes `src/lib/transit/schedule-snapshot.json` (32 lines, 64 direction/route patterns): 6 KRL Commuter Line routes, MRT Jakarta, LRT Jakarta, LRT Jabodebek (Bekasi + Cibubur), 9 TransJakarta BRT corridors, 6 Transjabodetabek routes, 4 Mikrotrans/JakLingko routes, 2 Royaltrans routes, and 1 Bus Integrasi route. Each carries real stop sequences, station coordinates, simplified shapes, service calendars, and trip/frequency schedules.
- **Schedule-based vehicle positions** — `src/lib/softmap/network.ts` resolves active trips/frequencies at the current `Asia/Jakarta` (WIB) time, including previous-day trips after midnight, and interpolates position along the shape with progress, bearing, next stop, ETA, and average speed. Service bitmasks respect weekday/weekend rules (e.g. Open-KRL is weekday-only). At most 2 vehicles are displayed per line to keep the mobile map legible.
- **No simulated road vehicles** — tracked vehicles are public transport only (KRL, MRT, LRT, TransJakarta, Transjabodetabek, JakLingko, Royaltrans, Bus Integrasi). Road traffic corridors remain as an estimated traffic layer and are labelled as estimates; ride-hailing is never tracked.
- **Honest labels** — UI copy, vehicle details, source cards, and disclaimers state "Menurut jadwal · estimasi, bukan GPS resmi" and show the schedule snapshot date and data sources. No free official real-time GPS/GTFS-RT feed was available for these Jakarta operators, so no operator live GPS is claimed. The runtime resolver is isolated so an official real-time adapter can be added later behind the same `SoftVehicleSnapshot` shape without changing UI components.
- **Snapshot provenance** — Open-KRL GTFS (CC-BY-4.0, weekday schedules only), TransJakarta GTFS (public feed), and ModaHub/PetakPeta community GTFS for MRT Jakarta and LRT Jakarta/Jabodebek (unofficial, not from operators). Regenerate with `npm run sync:transit`; downloaded feeds are cached in `.cache/transit-gtfs`.

### Pass 8 — Real routing data, live place search, and scheduled trips

- **Real road routing** — `src/lib/engine/live.ts` resolves the places, then asks the keyless OSRM demo server (driving profile) for distance, duration, and geometry, falling back to the FOSSGIS Valhalla instance and finally to the offline heuristic. Ride, combined, and park-and-ride options use the returned road distance, time, and shape; the first/last-mile legs of combined trips are routed separately. Responses carry `dataSources` and the results header shows chips such as `Jalan · OpenStreetMap (osrm)`, `Angkutan umum · jadwal GTFS`, and `Lokasi · OpenStreetMap`.
- **Live place search** — `GET /api/locations/search?q=&limit=` returns curated matches first, then Photon and Nominatim (OpenStreetMap) results bounded to Jabodetabek and deduped by name (see Pass 9 for Indonesian address parsing). The combobox debounces the lookup, marks live results with an `OSM` badge, and reports a degraded geocoder honestly. Free-text queries are geocoded server-side, and a picked live place is sent as `originPlace` / `destinationPlace` coordinates. Unknown ids are never geocoded.
- **Real transit plans** — KRL and TransJakarta options are built from the GTFS schedule snapshot (boarding/alighting stations, stop counts, scheduled travel time) instead of a fixed hub heuristic.
- **Route map with real geometry** — `RouteMapLibre` draws all option paths faintly plus the selected path highlighted, with clickable lines, origin/destination markers, a legend, and a summary card; it falls back to the schematic map on failure.
- **Scheduled trips and reminders** — the selected route card has a **Jadwalkan** button that stores a departure time, reminder lead, and optional note. Signed-in users store trips server-side (`/api/scheduled`, `/api/scheduled/:id`); guests store them in `localStorage` (`radar.scheduled.v1`). The root layout resolves the session once and hands it to the client (`SignedInProvider`), so signed-out visitors never call the account endpoint and never see 401s in the console. `/scheduled` lists upcoming and past trips with done/cancel/delete actions. `ReminderCenter` polls every 25 s, shows an in-app toast at the reminder time, and mirrors it as a Web Notification when permission is granted (`radar.scheduled.notified.v1` keeps each trip announced once). Reminders only fire while the app is open in that browser — there is no push server, email, or SMS.

### Pass 9 — Indonesian street addresses, one map with Waze, tappable alternates, and taxis

- **Complete Indonesian address search** — `src/lib/address/indonesian.ts` parses a typed query (`Jl. Swadaya Dalam No. 24`, `RT 03/RW 02`, `Kel. …`, `Kec. …`, kode pos) into street, house number, RT/RW, and query variants. `GET /api/locations/search` answers with curated places plus live OpenStreetMap results from Photon **and** Nominatim (`namedetails=1`, so OSM alternative names are searchable), bounded to Jabodetabek, deduped, cached for 6 hours, and ranked so the street the user actually typed comes first. Each suggestion shows the full hierarchy — jalan, nomor rumah, RT/RW, kelurahan, kecamatan, kabupaten, provinsi, kode pos — wrapped (never truncated) on small screens, with an `OSM` badge on live hits. When the typed street is an OSM alternative name the row adds "Nama lain di OSM: …"; when OSM has no house number for that street the row says "Nomor rumah tidak ditemukan di OSM — titik di jalan" instead of inventing one.
- **RT/RW** — shown only when OpenStreetMap maps them, as part of the read-only address under a picked place. The search panel has no RT/RW input columns: everything is typed in the main search box.
- **One map, Waze reachable** — the route map and the live monitor map are ours only: there is no Waze embed and no Waze tab. Each map carries a **Buka Waze** link (`https://www.waze.com/ul?ll=…&navigate=yes`, falling back to `https://www.waze.com/live-map`) that opens Waze in a new tab.
- **Waze congestion drawn on our map** — `GET /api/traffic/waze` reads only the official Waze for Cities feed (`WAZE_FEED_URL`, optional `WAZE_FEED_TOKEN`), accepts raw and GeoJSON jam payloads, keeps Jabodetabek lines (worst 150, decimated to 200 points), caches 120s on success / 30s on error, retains the last good data on failure, and never 500s. Jam lines are drawn on our own map in Waze's five-step colour ramp with a legend and a traffic toggle. Without the feed the map says "Kemacetan Waze belum aktif" and keeps the clearly labelled corridor estimate ("Estimasi kemacetan RADAR · bukan sensor").
- **Tappable shadow alternates** — every non-selected option is drawn as a tappable shadow line on the route map, with badges for the highlighted options; tapping a shadow line or a badge selects that route. The summary card on the map has prev/next buttons and horizontal swipe (touch), and the route list, map highlight, and summary card stay in sync. On phones the selected route is a compact summary card (title, duration, fare, prev/next) instead of the previous broken layout.
- **Taxi options** — five metered taxi options (Blue Bird, Silver Bird, Express Taxi, GrabTaxi, Green SM) join the ride-hailing and transit options, so a search returns 13–15 options. Taxi fares are heuristic metered estimates (flag fall + per-km, minimum fare, rounded to Rp500) and are never presented as official tariffs.
- **Handoff by device** — on a phone the primary booking action opens the provider app (documented scheme, or a verified store listing when no scheme is documented — never an invented scheme); on desktop the primary action is the official website with the app link kept as the secondary action. The other target always stays visible, and **Salin detail** remains the fallback.

### Pass 10 — PetaBencana reports, news incident alerts, and official X panel

- **PetaBencana.id citizen reports** — `src/lib/server/petabencana.ts` reads the keyless public reports API (`https://api.petabencana.id/reports?geoformat=geojson&timeperiod=21600`, 6-hour window, 8 s timeout, 120 s ok / 30 s error cache, last good data retained on failure). Reports are filtered to Jabodetabek, mapped to `banjir`/`lainnya`, severity from reported flood depth (≥70 cm high, ≥30 cm medium), and carry the reporter's point and time, city, depth + text, and photo when present. Source status and attribution (PetaBencana.id, CC BY-NC 4.0 / CC BY 4.0) appear in the monitor sources panel.
- **News RSS incident alerts** — `src/lib/server/newsFeeds.ts` fetches six public Indonesian RSS feeds (Detik, CNN Indonesia, Antara, Tribun Jakarta, Warta Kota, CNBC Indonesia) in parallel, parses CDATA/HTML/entities, classifies headlines into flood, accident, road closure, transit disruption, or congestion, filters to incident headlines inside Jabodetabek, and drops anything older than 12 h. Locations come from a keyword table (latest matching place in the headline wins, so "Bekasi" beats "Jakarta" in "Tol Jakarta-Cikampek, Bekasi"), mapped to approximate coordinates and always marked **Lokasi perkiraan**. Each card links the headline and "Baca di <outlet>" to the original article in a new tab. Partial feed failures are reported honestly (`5/6 media (Detik gagal)`), deduped, capped at 40, sorted newest first.
- **Where, when, and source on every alert** — automatic alert cards show a source chip (`PetaBencana · Laporan warga`, `Detik · Berita`, `Waze · Otomatis`), place, headline/description, relative time plus `HH:MM WIB`, and outlet; the map detail shows the same source kind. The source filter now includes **PetaBencana**, **Berita**, and **Waze**.
- **Official X panel** — `src/components/monitor/SocialFeedPanel.tsx` lists six verified official accounts (TMC Polda Metro Jaya, KAI Commuter, Jasa Marga, BPBD DKI Jakarta, Dishub DKI Jakarta, TransJakarta; override with `SOCIAL_X_ACCOUNTS="handle: Label, …"`). Nothing is requested from X until the user presses **Muat feed @…**; the official `widgets.js` embed is then loaded into the panel, with an honest fallback message and the direct `https://x.com/<handle>` link if the embed cannot load. No posts are scraped, copied, or stored.
- **Disclaimer** — the monitor disclaimer now names Waze for Cities, PetaBencana.id, and online news as third-party sources and states that news locations are headline-keyword approximations.

### Pass 11 — TomTom live road feed (optional free tier)

- **Why TomTom** — none of the checked third-party transit sites or public Jakarta portals offered a keyless official live road feed for Jabodetabek, and unofficial scrapers are excluded by the contributor ground rule. TomTom Traffic's free "Start building" plan (no credit card; 2,500 non-tile requests/day and 50,000 tile requests/day) provides both incidents and flow data through official APIs, so only those APIs are used — no scraping.
- **Incidents** — `src/lib/server/tomtomTraffic.ts` calls TomTom Incident Details v5 with `language=id-ID`, `timeValidityFilter=present`, an 8 s timeout, 120 s success / 30 s error cache, a 2 MB per-response cap, last-good retention on failure, and never throws. TomTom rejects bboxes over 10,000 km², so the Jabodetabek bbox `106.25,-7,107.55,-5.9` (~17,600 km²) is requested as two adjacent halves over the same latitude band (`106.25–106.9` and `106.9–107.55`, ~8,800 km² each), fetched in parallel and merged/deduped by incident ID; both halves must succeed, otherwise the refresh reports an error and keeps the last good data. Incidents map honestly: `iconCategory` 1 accident, 6 jam (with an estimated delay note when TomTom reports `delay`), 7/8/9 closure/lane/roadworks, 11 flooding, others `lainnya`; `magnitudeOfDelay` 3–4 high, 1 low, otherwise medium; geometry is a point or the middle vertex of a LineString/MultiLineString, filtered to the bbox, sorted newest first, deduped, capped at 150. Source `tomtom`, label "TomTom Traffic", cards chip `TomTom Traffic · Otomatis`.
- **Live flow tiles** — `GET /api/traffic/tomtom/[z]/[x]/[y]` proxies TomTom Raster Flow Tiles v4 with the fixed `relative0` style (`tileSize=256`, zoom 0–22, full XYZ range validated; malformed requests answer 400 without touching the network). `TOMTOM_API_KEY` stays server-side: unconfigured requests answer a 1×1 transparent PNG with `no-store`; valid PNG responses are cached 60 s at the edge; upstream errors or non-PNG bodies answer 502 (404 passes through). In MapLibre the raster layer `soft-tomtom-flow` is added with `© TomTom` attribution before the first symbol layer; while active it replaces the heuristic corridor lines, and the legend uses TomTom's five-colour `relative0` ramp (`#2EAB30`, `#F1BF40`, `#F18237`, `#E70704`, `#C1272D`) labelled **Arus lalu lintas TomTom · live**. Turning the Lalin layer off hides it; without a key nothing is requested and the labelled estimate remains.
- **Monitor integration** — `getMonitorSnapshot` merges TomTom alerts with Waze/PetaBencana/news, and `sources.tomtom` reports `not-configured` / `active` / `error` with message and last fetch time. The monitor adds the **Feed lalu lintas TomTom** source row (with `© TomTom` attribution and fetch time when configured), a `tomtom` option in the source filter, and includes TomTom in the disclaimer. A failed refresh keeps the estimate, reports "Gagal dimuat", and retains the last good alerts.
- **Configuration** — optional server-only `TOMTOM_API_KEY` (never `NEXT_PUBLIC_`) in `.env.local` and deployment environment variables; free key from https://developer.tomtom.com/. TomTom recommends its newer Orbis v2 API for new integrations, but v5/v4 remain documented and are used here.

### Pass 12 — Bilingual Jabodetabek guidebook (made public in Pass 13)

- **Public read-only guidebook pages** — `/guidebook`, `/guidebook/[slug]`, and `/guidebook/panduan` need no account and never redirect to sign-in (Pass 13). They stay `force-dynamic` because they read the guide language cookie, and unknown place slugs return 404. `<SiteHeader allowSessionFallback />` still shows the signed-in account when a valid cookie is present. Signed-in fallback session claims from Pass 12 remain in place for API sessions.
- **Serverless-safe guidebook session** — session tokens now embed optional `name` and `homeArea` display claims alongside `sub`/`exp`, signed with `AUTH_SECRET`. `getCurrentUserFromCookies` still prefers the store record, but guidebook pages pass `allowSessionFallback: true` (and `<SiteHeader allowSessionFallback />`) so a valid signed cookie resolves a display-only viewer when Vercel page functions cannot see the ephemeral account file. Other routes keep store-backed auth. Claims are length-validated, tampering fails signature verification, and legacy tokens without claims still verify for API sessions but do not trigger the fallback.
- **Dataset and validation** — `src/content/guidebook/places.json` holds 50 bilingual places (26 sightseeing, 13 food, 11 accommodation) across Jakarta, Bogor, Depok, Tangerang, Bekasi, and Kepulauan Seribu. `basics.json` holds 10 bilingual practical articles: `arriving-cgk`, `public-transport-101`, `payments-emoney-qris`, `apps-to-install`, `etiquette-and-safety`, `rainy-season`, `peak-hours`, `halal-food`, `connectivity-sim`, and `emergency-health`. `scripts/validate-guidebook.mjs` checks counts, unique slugs, region/category coverage, both languages, Jabodetabek bounds, `lastVerified`, and rejects broken records; `tests/guidebook.test.ts` runs it.
- **Taxonomy and helpers** — `src/content/guidebook/taxonomy.ts` defines categories, six regions (including `Kepulauan Seribu` → `Thousand Islands` in English), price bands, and category accent colours. `src/lib/guidebook/data.ts` loads the bundled JSON and exposes `getAllPlaces`, `getAllBasics`, `getPlaceBySlug`, `getBasicsBySlug`, `nearestTransit` (nearest GTFS stations/stops with line, distance, and walking estimate at 4.5 km/h, max 4 km, limit 5), `nearbyPlaces` (same-category/region scoring, limit 4), and `guidePlaceToPlaceInput` (route-planner place with id `geo:guide:<slug>`). `filter.ts` performs case/accent-insensitive bilingual search plus category/region filters; `lang.ts`/`langShared.ts` read and write the `radar.guide.lang` cookie (`id` default, `en` persisted for 1 year); `ui.ts` holds guide-only ID/EN copy.
- **Browse UI** — `GuidebookApp` renders the hero, language toggle, search input, category and region filter chips (horizontally scrollable), result count, reset, empty state with reset, list/map toggle, and basics cards. Place cards show the localized region label. `GuideMap` uses MapLibre with `/map/soft-style.json`, category-coloured markers, `data-status` (`loading`/`ready`/`failed`), a schematic fallback, and a 10 s load timeout; compact cards sit beside the map and stay in sync with the selected marker. The existing `public/maplibre-gl-worker.mjs` worker is reused.
- **Detail page** — `src/app/guidebook/[slug]/page.tsx` shows localized title/area/category, summary, description, tips, hours, price band, accessibility labels, last verified date, transport note, official and source links, nearby places, a MapLibre map, and the **Cara ke sini** block with nearest public transport (labelled as an estimate) and **Buka di Cari rute** → `/routes?to=<slug>`. `generateMetadata` localizes the title and description.
- **Route planner handoff** — `/routes?to=<slug>` resolves the guide place server-side, converts it via `guidePlaceToPlaceInput` and `locationFromPlaceInput`, and passes `destinationPlace` into the route request (live routing, falling back to the offline engine). The planner prefills the destination input and returns normal options. An unknown `to` slug renders an inline `route-guide-notice` and falls back to the sample route. Existing Pass 1–11 planner flows are unchanged.
- **Visitor basics** — `/guidebook/panduan` renders the 10 anchored bilingual articles with the shared language toggle and a back link to the guide.
- **Navigation** — `PrimaryNav` carries **Panduan** (`nav-guidebook`, Compass icon). After Co-ride was removed in Pass 13 the bar has four items in `grid-cols-4` (Peta, Rute, Panduan, Jadwal); verified at 390px without overflow.
- **Auth copy** — the sign-in and sign-up pages explain that the guidebook is public and that an account is for sending community reports and syncing scheduled trips and reminders.

### Pass 13 — RADAR rebrand, public guidebook, mobile map home, and landing page

- **Rename** — visible product name, package name (`radar-jabodetabek`), docs, tests, cookies (`radar_session`, `radar.guide.lang`), localStorage keys (`radar.scheduled.v1`, `radar.scheduled.notified.v1`), handoff `source=radar`, map style name (`RADAR Soft`), and env names moved from RuteKita to RADAR. `RUTEKITA_DATA_FILE` is still read as a fallback so existing deployments keep working. No em dash in UI copy.
- **Brand** — Sweep Pulse logo (`src/components/BrandMark.tsx`, solid dot plus two open concentric arcs in `currentColor`), RADAR wordmark, and simplified favicon (`src/app/icon.svg`). Palette and usage rules live in `DESIGN.md`.
- **Co-ride removed** — pages, API routes, components, helpers, types, and tests deleted; `/coride` returns 404; auth default fallback is `/`.
- **Public guidebook** — removed the sign-in gate from all three guidebook routes; public copy explains the real account benefits (report road conditions, sync scheduled trips and reminders).
- **Mobile-app-first map home** — `src/app/page.tsx` renders `.rk-map-home` at `calc(100dvh - 58px - safe-area)`. `LiveMonitor` adds floating header/search/status controls, a layers popover, 2D/3D toggle, a **+ Lapor** floating action button opening `ReportDialog` (native `<dialog>`, report grid, signed-out gate), and `MapHomeSheet` (peek 90px / half / full on mobile, fixed 400px side panel on desktop) with **Laporan**, **Pengingat**, **Armada**, and **Info** tabs. MapLibre starts at a closer mobile zoom, puts zoom/compass bottom-right and compact attribution bottom-left, both offset clear of the sheet and FAB. Soft badges shrink slightly at ≤ 640px; incident and vehicle hit areas are 44px.
- **Standalone landing page `/mulai`** — product-led page with a real map screenshot (`public/landing/radar-peta.png`, eager + `fetchPriority="high"`), real counts computed from the bundled guidebook JSON (50 places, 10 basics, 6 regions), real controls and external links, and a footer that stays visible on mobile. `PrimaryNav` returns `null` on `/mulai`, and `body:has(.rk-landing)` removes the bottom-nav padding.

### Not included (out of documented scope)

- Live tracking inside Gojek, Grab, inDrive, or SMDrives — those platforms are excluded from live tracking and appear only in route search and app handoff; in-app chat; payments; production database; email verification/password reset.
- Official operator live GPS / GTFS-RT feeds — no free official real-time vehicle feed was available for KRL, MRT, LRT, TransJakarta, Transjabodetabek, or JakLingko, so public-transport positions are schedule-based estimates from public GTFS timetables, not live GPS. An official adapter can be added later behind the existing vehicle snapshot interface.
- Official Waze/Google/TomTom credentials — Waze alerts require your own `WAZE_FEED_URL` (and token if needed), and live TomTom incidents/flow tiles require your own free `TOMTOM_API_KEY`. Without them the feeds report "Belum dikonfigurasi" honestly. No unofficial endpoint is scraped.

## Quick start

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) — the map home is the live soft map; route planning lives at `/routes`, scheduled trips at `/scheduled`, the public bilingual guidebook at `/guidebook` (with visitor basics at `/guidebook/panduan`), and the standalone landing page at `/mulai`. The app works without any environment variables: route search uses keyless OpenStreetMap geocoding (Photon) and road routing (OSRM with a Valhalla fallback) and degrades to the offline heuristic when those services are unreachable, route maps use MapLibre + OpenFreeMap with the local RADAR Soft style, transit schedules are bundled from `src/lib/transit/schedule-snapshot.json`, data persists to the local file store, and a local auth secret is auto-generated.

Optional configuration:

```bash
cp .env.example .env.local
```

- `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` — optional. Enables Google Maps for route maps and the monitor map's traffic layer. A Google Cloud billing account and referrer-restricted browser key are required; Google's free monthly usage tier applies. When empty, route maps and `/` use MapLibre + OpenFreeMap with RADAR Soft (free, no key).
- `WAZE_FEED_URL` — optional. Waze for Cities feed URL. Alerts feed the monitor, and jam lines are drawn on our own route map. Empty shows the feed as "Belum dikonfigurasi".
- `WAZE_FEED_TOKEN` — optional Bearer token sent with `WAZE_FEED_URL` requests.
- `TOMTOM_API_KEY` — optional but recommended for live road data. Server-only free-tier TomTom Traffic key ("Start building" plan, no credit card: 2,500 non-tile requests/day and 50,000 tile requests/day). Enables Jabodetabek incidents and `relative0` flow tiles on the live map; empty keeps TomTom off and the labelled corridor estimate on. Never prefix with `NEXT_PUBLIC_`.
- `SOCIAL_X_ACCOUNTS` — optional. Comma-separated `handle: Label` pairs for the official X panel (defaults to six verified Jakarta traffic/transport accounts).
- `AUTH_SECRET` — secret used to sign the session cookie. Set a long random value for deployments. If empty, a random 32-byte secret is generated once and stored at `.data/auth-secret` (mode `0600`) so local sessions survive restarts.
- `RADAR_DATA_FILE` — overrides the JSON store path (default `.data/radar-store.json`). Useful for isolating tests.
- `DATABASE_URL` — reserved and unused; the MVP persists to the file-backed store.

Production locally:

```bash
npm run build
npm run start -- --hostname 127.0.0.1 --port 3000
```

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Production build |
| `npm run start` | Start the production server |
| `npm run typecheck` | Strict TypeScript check |
| `npm run sync:transit` | Rebuild `src/lib/transit/schedule-snapshot.json` from public GTFS feeds (cached under `.cache/transit-gtfs`) |
| `node scripts/validate-guidebook.mjs` | Validate the bundled guidebook dataset (50 places, 10 basics, bilingual fields, bounds, slugs) |
| `npm test` | Vitest unit tests (engine, API handlers, handoff, auth, monitor, TomTom feed/tile proxy, GTFS schedule network/style, guidebook dataset/search/helpers) |
| `npm run test:e2e` | Playwright browser tests using installed Google Chrome (starts dev server on port 3100) |
| `postinstall` | Copies the installed MapLibre worker to `public/maplibre-gl-worker.mjs` |

## Architecture

```
src/
  app/
    page.tsx                         Map home (/): full-screen map + bottom sheet + report dialog
    mulai/page.tsx                   Standalone landing page (no bottom nav)
    routes/page.tsx                  Route planner and results
    signin/, signup/                 Auth pages (redirect signed-in users)
    guidebook/page.tsx               Public guidebook browse (search, filters, list/map)
    guidebook/[slug]/page.tsx        Public guidebook place detail + "Cara ke sini"
    guidebook/panduan/page.tsx       Public guidebook visitor basics articles
    scheduled/page.tsx               Scheduled trips list
    monitor/page.tsx                 Legacy redirect to /
    icon.svg                         Simplified Sweep Pulse favicon
    api/routes/search/route.ts       POST /api/routes/search
    api/locations/search/route.ts    GET /api/locations/search (curated + OpenStreetMap)
    api/scheduled/route.ts           GET/POST scheduled trips (auth)
    api/scheduled/[id]/route.ts      PATCH/DELETE a scheduled trip (owner)
    api/auth/{signup,login,logout,me}/route.ts
    api/monitor/route.ts             GET public monitor snapshot
    api/monitor/reports/route.ts     POST create community report (auth)
    api/monitor/reports/[id]/route.ts PATCH resolve report (owner)
    api/traffic/waze/route.ts        GET Waze for Cities jam lines for our own map
    api/traffic/tomtom/[z]/[x]/[y]/route.ts  GET TomTom flow tile proxy (server-side key, validated XYZ)
    layout.tsx, globals.css          Fonts, theme tokens, base styles, soft badge/marker styles
  components/
    CommuterApp.tsx                  Client orchestration, fetch lifecycle, selection, sorting
    PrimaryNav.tsx                   Global bottom tab bar (Peta, Rute, Panduan, Jadwal; hidden on /mulai)
    SearchPanel.tsx, LocationCombobox.tsx (curated + live OpenStreetMap lookup)
    RouteList.tsx, RouteCard.tsx     Results, cards, badges, leg timeline, schedule action
    RouteHandoff.tsx                 Handoff panel, clipboard fallback, disclosure
    ReminderCenter.tsx               Global reminder toasts + browser notifications
    scheduled/                       ScheduleTripButton, ScheduledTripsView, BrowserNotificationButton
    map/                             MapPanel switcher, RouteMapLibre, GoogleRouteMap, FallbackMap,
                                     MapOverlays, geometry
    monitor/                         LiveMonitor, MapHomeSheet, ReportDialog, MonitorMapPanel,
                                     MonitorMapLibre, GoogleMonitorMap, MonitorSchematicMap,
                                     VehicleProgressRail, SocialFeedPanel, monitorMeta
    landing/LandingHeader.tsx        Landing header (brand, anchors, account links)
    Brand.tsx, BrandMark.tsx         RADAR wordmark and Sweep Pulse mark
    SiteFooter.tsx                   Footer (alwaysVisible on /mulai)
    softmap/icons.tsx                Soft vehicle glyphs + incident badge SVG/HTML system
    SiteHeader.tsx, AuthNav.tsx      Server-rendered session-aware navigation
    auth/                            Sign-in/sign-up forms, styles, safe next-URL guard
    guidebook/                       GuidebookApp, GuideMap, GuideLangToggle
  lib/
    engine/locations.ts              52 Jabodetabek locations, quick samples, resolver
    engine/search.ts                 Deterministic routing, fare, traffic, scoring engine (+ real-data context)
    engine/live.ts                   Live orchestration: geocode -> GTFS plans -> road routes
    softmap/network.ts               GTFS schedule transit/traffic network + vehicle resolver
    transit/plan.ts                  Schedule-based transit planner (board/alight, stops, travel time)
    transit/schedule-snapshot.json   Generated GTFS schedule snapshot (lines, stations, trips, frequencies)
    server/geocode.ts                Photon + Nominatim place search, bounds, dedupe, relevance ranking, cache
    server/nominatim.ts              Nominatim client (addressdetails + namedetails, throttled, cached)
    server/wazeTraffic.ts            Waze for Cities jam parsing, Jabodetabek filter, cache
    server/tomtomTraffic.ts          TomTom incidents parsing, Jabodetabek filter, cache, flow tile URLs
    server/roadRouting.ts            OSRM + Valhalla road routing, polyline decoding, cache
    address/indonesian.ts            Indonesian address parsing (jalan, nomor, RT/RW, kelurahan, kecamatan, kode pos)
    server/scheduled.ts              Scheduled trip validation and store mutations
    scheduled/reminders.ts           Trip parsing, due-reminder window, WIB formatting
    client/scheduled.ts              localStorage trips, notified ids, notification helpers
    handoff.ts                       Handoff builder, providers, deep links, copy text
    format.ts                        IDR / duration / distance / WIB formatting
    server/store.ts                  File-backed JSON store with serialized atomic transactions
    server/auth.ts                   scrypt hashing, HMAC session cookie, validators
    server/session.ts                Cookie-based current-user lookup (+ signed-token fallback for guidebook)
    server/monitor.ts                Report validation/TTL/caps, Waze feed parsing/cache, snapshot
    server/http.ts                   JSON responses, body parsing, API error helpers
    guidebook/data.ts                Dataset loaders, nearestTransit, nearbyPlaces, route placeholder input
    guidebook/filter.ts              Bilingual free-text search + category/region filtering
    guidebook/lang.ts, langShared.ts Guide language cookie + normalization
    guidebook/ui.ts                  Guidebook ID/EN UI strings
  content/guidebook/                 places.json (50 places), basics.json (10 articles), taxonomy.ts
  types/                             commute.ts, auth.ts, monitor.ts, scheduled.ts, traffic.ts, guidebook.ts
public/
  map/soft-style.json                RADAR Soft MapLibre style (OpenFreeMap vector tiles)
  maplibre-gl-worker.mjs             MapLibre worker copied by postinstall
scripts/
  sync-maplibre-worker.mjs           Copies MapLibre's worker bundle to public/ on postinstall
  build-transit-schedule.mjs         Downloads/parses GTFS feeds into src/lib/transit/schedule-snapshot.json
  validate-guidebook.mjs             Validates guidebook places/basics dataset
tests/
  routes.test.ts                     Engine + search API unit suite
  hardening.test.ts                  Exhaustive pair sweep, time/API edge cases (Pass 1 QA)
  pass2.test.ts                      Handoff builder, deep links, copy text, engine attachment
  pass3.test.ts                      Auth API, session cookie, privacy/concurrency, session claims
  pass4.test.ts                      Monitor reports, privacy, caps/TTL, Waze parsing/cache/snapshot
  softmap.test.ts                    GTFS schedule network, vehicle resolver, traffic levels, style, icons
  live.test.ts                       Live engine (geocode, OSRM/Valhalla, degradation), place search API
  scheduled.test.ts                  Scheduled trip parsing, reminder windows, API rules
  address.test.ts                    Indonesian address parsing + merged Photon/Nominatim place search
  wazeTraffic.test.ts                Waze jam parsing (raw + GeoJSON), caps, cache, honest statuses
  mapGeometry.test.ts                Route shadow grouping, path helpers, badge placement, fit padding
  monitorRoads.test.ts               Waze jam colours/GeoJSON, payload normalisation, honest traffic labels
  tomtomTraffic.test.ts              TomTom incident mapping, tile URLs/proxy, cache/errors, snapshot + legend
  guidebook.test.ts                  Guidebook validation, filtering/search, language, transit/nearby, route handoff
e2e/
  pass1.spec.ts, hardening.spec.ts   Pass 1 browser flows (desktop + mobile)
  pass2.spec.ts                      Handoff + badges flows (desktop + mobile)
  pass3.spec.ts                      Sign up, sign in, sign out, session persistence, protected report gate
  pass4.spec.ts                      Map home shell, vehicles/layers, schedule estimates, offline fallback, mobile nav
  pass10.spec.ts, pass11.spec.ts     PetaBencana/news/X panel; TomTom unconfigured + active feed/legend/tile proxy
  guidebook.spec.ts                  Public guidebook browse/search/filter/map/language/detail/route prefill/basics, 390px overflow
```

### Search API

`POST /api/routes/search`

```json
{
  "originId": "bekasi-barat",
  "destinationId": "sudirman",
  "departureTime": "17:30"
}
```

- Provide `originId`/`destinationId`, `originQuery`/`destinationQuery`, or `originPlace`/`destinationPlace` (`{ name, lat, lng, area?, region?, category?, description?, address? }`, a picked live-geocoded place; `address` carries the Indonesian hierarchy, with RT/RW only when OSM maps them). Curated ids and queries resolve first; free text is geocoded with Photon + Nominatim; unknown ids are never geocoded.
- `departureTime` is optional: ISO date-time or 24h `HH:mm` interpreted in `Asia/Jakarta`. ISO times without an offset are treated as WIB; invalid calendar dates/times are rejected. Defaults to now.
- Success: `200` with `{ origin, destination, metrics, options, highlights, generatedAt, disclaimer, dataSources }`. Ride options include a `handoff` object; `dataSources` reports `{ geocoding, routing, transit, live }`.
- Errors: `400` with `{ error: { code, message, field? } }`; unexpected failures return `500`.
- Every remote call is optional: when geocoding or routing is unreachable the response degrades to the offline heuristic and says so in `dataSources`.

`GET /api/locations/search?q=&limit=`

- `q` must be 2–160 characters; `limit` is clamped to 1–15 (default 8).
- Success: `200 { results, degraded, attribution }` — curated places first, then OpenStreetMap results that are not already listed. `degraded` is `true` when the geocoder could not be reached.

### Scheduled trips API

Trips belong to the signed-in user; guests get `401 UNAUTHENTICATED` and keep their trips in `localStorage`.

| Endpoint | Request | Behavior / errors |
| --- | --- | --- |
| `GET /api/scheduled` | session | `200 { trips }`; `401 UNAUTHENTICATED` |
| `POST /api/scheduled` | `{ originName, destinationName, originId?, destinationId?, routeId, routeTitle, departureAt, reminderLeadMin, note? }` | `201 { trip }`; `400 VALIDATION_ERROR` |
| `PATCH /api/scheduled/:id` | `{ status?: "upcoming" \| "done" \| "cancelled", notifiedAt?: ISO \| null }` | `200 { trip }`; `400 VALIDATION_ERROR` / `INVALID_REQUEST`, `403 FORBIDDEN`, `404 TRIP_NOT_FOUND` |
| `DELETE /api/scheduled/:id` | session | `200 { ok: true }`; `403 FORBIDDEN`, `404 TRIP_NOT_FOUND` |

### Auth API

All endpoints return JSON with `Cache-Control: no-store`; errors use `{ error: { code, message, field? } }`.

| Endpoint | Request | Success |
| --- | --- | --- |
| `POST /api/auth/signup` | `{ name, email, password, homeArea }` | `201 { user }` + session cookie; `400 VALIDATION_ERROR`, `409 EMAIL_TAKEN` |
| `POST /api/auth/login` | `{ email, password }` | `200 { user }` + session cookie; `401 INVALID_CREDENTIALS`, `400 VALIDATION_ERROR` |
| `POST /api/auth/logout` | none | `200 { ok: true }` + cleared cookie |
| `GET /api/auth/me` | session cookie | `200 { user }`; `401 UNAUTHENTICATED` |

`PublicUser` is `{ id, name, email, homeArea, createdAt }` — password hashes are never returned.

### Monitor API

| Endpoint | Request | Behavior / errors |
| --- | --- | --- |
| `GET /api/monitor` | session optional | `200 { snapshot }` with active unexpired reports, automatic alerts from Waze (if configured), TomTom Traffic (if configured), PetaBencana.id, and news RSS, source statuses (`googleTrafficLayer`, `wazeFeed`, `tomtom`, `petabencana`, `news`, and the legacy `wazeEmbed` flag kept from Pass 4 — no embed is rendered any more), `generatedAt`, `refreshAfterSeconds`, and disclaimer. |
| `POST /api/monitor/reports` | signed-in; `{ type, severity, locationId, landmark?, description }` | `201 { report }`. Errors: `401 UNAUTHENTICATED`, `400 VALIDATION_ERROR` (`INVALID_TYPE`, `INVALID_SEVERITY`, `INVALID_LOCATION`, `INVALID_LANDMARK`, `INVALID_DESCRIPTION`), `409 DUPLICATE_REPORT`, `409 TOO_MANY_REPORTS`. |
| `PATCH /api/monitor/reports/:id` | owner session; `{ action: "resolve" }` | `200 { report }`. Errors: `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `400 INVALID_ACTION`, `404 REPORT_NOT_FOUND`, `409 REPORT_ALREADY_RESOLVED`. |

Reports are active for 3 hours (`REPORT_TTL_MS`); resolved/expired records older than 7 days are pruned on mutation. Public reports include the reporter's name only — never email. Waze and TomTom alerts are filtered to lat `-7.0..-5.9`, lng `106.25..107.55` and cached 120s on success / 30s on error. TomTom flow tiles are served only through `GET /api/traffic/tomtom/[z]/[x]/[y]` (see Pass 11).

### Monitor map sources

| Source | Key / cost | Default |
| --- | --- | --- |
| MapLibre GL JS + OpenFreeMap (RADAR Soft style) | Free, keyless | Yes for the main landing map tab |
| GTFS Schedule transit estimates (KRL, MRT, LRT, TransJakarta, Transjabodetabek, JakLingko, Royaltrans, Bus Integrasi) | Built in from public feeds; no key | Always on; labelled as schedule estimates, not live GPS |
| Estimated road traffic corridors | Built in heuristic | Always available; labelled as estimates, not sensors. Hidden and replaced by live TomTom flow tiles while TomTom is active |
| TomTom Traffic (incidents + `relative0` flow tiles) | Free tier server key (`TOMTOM_API_KEY`), 2,500 non-tile + 50,000 tile requests/day | Off until the key is set; live incidents (150 cap) and flow tiles proxied via `/api/traffic/tomtom/:z/:x/:y`; legend swaps to the live TomTom row; attribution **© TomTom**; no scraping |
| Waze for Cities feed (alerts + jam lines) | Partner-issued URL/token | Off until `WAZE_FEED_URL` is set; alerts feed the monitor and jam lines are drawn on our own map. Waze itself opens in a new tab via **Buka Waze** (never embedded) |
| PetaBencana.id reports | Free, keyless | Always on; Jabodetabek citizen reports from the last 6 h, with reported point and time. Attribution: PetaBencana.id (CC BY-NC 4.0 / CC BY 4.0) |
| News RSS incident alerts (Detik, CNN Indonesia, Antara, Tribun Jakarta, Warta Kota, CNBC Indonesia) | Free public RSS | Always on; headline keyword classification, approximate location marked "Lokasi perkiraan", links back to the outlet |
| Official X timeline (`platform.twitter.com/widgets.js`) | Free official embed | Lazy — only loads after the user clicks **Muat feed @…**; direct `x.com` link always available. No scraping |
| Google Maps JS API | Optional key; billing account + free monthly tier | Only when `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` is set |
| Offline soft schematic map | Built in | Fallback when WebGL/style/Google fails |

### Estimation and handoff rules

- Road distance, duration, and geometry come from OSRM (or Valhalla) when a routing service answers; otherwise the engine falls back to haversine × 1.28 with 22 km/h car and 27 km/h motorcycle speeds plus access time.
- Weekday peaks: 06:30–09:30 and 16:00–19:30 WIB. Off-peak traffic multiplier stays near 1.0–1.12; peak car multiplier starts at 1.28–1.30 and rises with distance and cross-region travel.
- Ride-hailing fares, congestion multipliers, and walk/feeder access remain deterministic heuristics — not live operator quotes or live traffic. When TomTom Traffic is active, the map's flow layer is live TomTom data (© TomTom) rather than a RADAR estimate; incident cards carry TomTom's reported time and delay. Transit times and stops come from the GTFS schedule snapshot. The response and UI label each source honestly.
- Handoff app schemes are best-effort app-opening links with a prefill query; provider apps may ignore unknown parameters or change schemes. The copy fallback and official web links cover cases where the app does not open.

## Verification

- `npm run typecheck` — clean
- `npm test` — 231/231 passing across 15 files (Pass 1 engine/API + exhaustive ordered-pair sweep, Pass 2 handoff/badges logic, Pass 3 auth/privacy/concurrency + session claim/fallback/tamper checks, Pass 4 monitor rules/Waze feed/cache, Pass 7 GTFS schedule network/vehicle resolver/traffic levels plus soft style/icons, Pass 8 live engine/place search/road routing, scheduled trips API and reminder rules, Pass 9 Indonesian address parsing + merged Photon/Nominatim search, Waze jam parsing/cache, map geometry, Pass 10 PetaBencana parsing/fetch/cache, RSS parsing/classification/location mapping, news feed merge/failure handling, monitor snapshot merge with injected fetch, and social-account config, Pass 11 TomTom incident mapping/filter/cap, split-bbox coverage/merge/dedupe, tile URL validation, cached fetch/error/stale behavior, snapshot merge, legend swap, and tile proxy route, and Pass 12 guidebook dataset validation, bilingual filtering/search, language normalization, nearest transit/nearby helpers, and route planner place input). No test touches the network: every remote call is injected or stubbed.
- `npm run build` — production build succeeds (all routes dynamic because the root layout resolves the session for the guest/account split)
- `npm run test:e2e` — 30/30 passing (5 Pass 1 + 5 hardening + 8 Pass 2 desktop/mobile + 2 Pass 3 auth-only + 4 Pass 4 map home, schedule vehicles/layers/3D/external Waze link, offline fallback, mobile-first navigation + 1 Pass 10 PetaBencana/news cards, source chips, approximate-location chip, headline/outlet links, map detail, source filters, lazy X panel, and mobile overflow + 2 Pass 11 TomTom unconfigured state and mocked active feed/legend/tile proxy flows + 3 Pass 12 public guidebook browse/search/filter/map/language/detail/route prefill/basics flow and 390px mobile overflow checks)

Pass 13 was verified with typecheck, 231 unit tests, 30 Playwright e2e tests, a production build, and Chrome runs against the production build at 1440×1000 and 390×844 (iPhone user agent, touch, DPR 3). `/guidebook`, `/guidebook/monas`, and `/guidebook/panduan` are public (no redirect) and `/coride` returns 404. `/mulai` shows the real map screenshot (`naturalWidth` 1440) with the bottom nav hidden and the footer visible; the map home renders the full-height map with the bottom sheet in peek, tabs switch content, and `+ Lapor` opens the report dialog with the signed-in gate when signed out. Zero console errors, zero page errors, and zero horizontal overflow on `/`, `/mulai`, and `/guidebook`. Pass 12's guidebook checks still hold: `/guidebook` lists 50 cards; search "monas" narrowed to 1 card; Kuliner showed 13 places and Kuliner + Jakarta 8; reset restored 50. Map view reached `data-status="ready"` with 50 markers; the EN toggle persisted `radar.guide.lang=en`, rendered "Thousand Islands" for Kepulauan Seribu (3 cards), and switched the Monas detail heading to "National Monument (Monas)" with 5 nearest-transit entries and 4 nearby cards. **Buka di Cari rute** opened `/routes?to=monas` with destination prefilled to "National Monument (Monas)" and 15 route options; an unknown slug showed the inline notice; `/guidebook/panduan` showed 10 articles. On mobile 390×844, the 50-card list, map (50 markers), detail, and basics pages all reported zero horizontal overflow and the five-tab nav fit within the viewport. Both runs produced zero console errors and zero page errors. The e2e suite mocks `/map/soft-style.json` for deterministic map assertions.

Pass 11 was verified with 21 unit tests and Playwright in Google Chrome at 1440×1000 and 390×844 (iPhone user agent, touch, DPR 3). With `TOMTOM_API_KEY` unset, the real server reported **Belum dikonfigurasi**, kept the estimate legend, offered the TomTom source-filter option, produced no TomTom alert cards or markers, and made zero `/api/traffic/tomtom/` tile requests. With a mocked active snapshot and PNG tile route, the source row showed **Aktif**, `© TomTom`, and the fetch time; the legend swapped to **Arus lalu lintas TomTom · live** (`data-live="true"`) with no estimate row; the TomTom alert card/marker and source filter worked; and the map fetched tiles only through `/api/traffic/tomtom/:z/:x/:y`, never `api.tomtom.com`, with zero console/page errors and zero horizontal overflow. The live TomTom endpoints were also exercised with a real free-tier key supplied via `.env.local` (not committed): both split bboxes returned HTTP 200 (999 raw incidents merged and capped to the newest 150), and the `relative0` flow tile returned a 200 PNG through the real API. No `TOMTOM_API_KEY` is stored in the repository; add a free key locally and on Vercel to activate it.

Pass 10 was exercised in Chrome against the production build at 1440×1000 and 390×844 (iPhone user agent, touch, DPR 3) with live feeds: 3 PetaBencana.id citizen reports (with photos) and 18–25 news incident alerts from 5/6 outlets (one outlet rate-limited on some pulls and reported honestly as "… gagal") rendered as cards and map markers with source chip, place, relative time + `HH:MM WIB`, and headline/outlet links; source filters isolated PetaBencana (3), Berita (18), Waze (0, unconfigured), and Semua (21). The official X panel listed six accounts, requested nothing from X until **Muat feed @TMCPoldaMetro** was pressed, then mounted the official embed iframe and showed **Feed dimuat** with the direct `x.com` link visible; X's own embed endpoint answered `429` in headless Chrome, a third-party banner also shown in the console, while the app itself produced zero page errors. Zero horizontal overflow on both viewports (the mobile screenshot shows the sources and social panels wrapping cleanly).

Pass 9 was exercised in Chrome against the production build at 1440×1000 and 390×844 (iPhone user agent, touch, DPR 3). "Jl. Swadaya Dalam No. 24" returned the OSM street that carries that name as an alternative name ("Jalan Tanah Manisan", shown with "Nama lain di OSM: Jalan Swadaya Dalam") plus the full hierarchy `Jalan Tanah Manisan, RW 06, Kel. Cipinang Cempedak, Kec. Jatinegara, Jakarta Timur, DKI Jakarta, 13340`; "Jl. Gatot Subroto" returned four Jabodetabek streets with their kelurahan/kecamatan/kabupaten/provinsi/kode pos. No suggestion line was clipped on either viewport and the page had zero horizontal overflow. The search panel renders no RT/RW columns; a picked place shows its resolved address read-only, and a destination typed in the main box without picking a suggestion still searched (13 options). The search answered `200` with `dataSources { geocoding: "osm", routing: "osrm", transit: "gtfs", live: true }` and 15 options including the five taxis; the map drew the shadow alternates, four badges, and the summary card with prev/next, and changing the route from the map updated the selected card. The handoff primary action was the official website on desktop and the app link on mobile. The monitor had no Waze iframe or tab, only the **Buka Waze** link, and `/api/traffic/waze` answered `200 { status: "not-configured" }` because no partner feed is configured. Both runs produced zero console errors and zero page errors.

Route search, scheduling, and the map were exercised in Chrome against the production build at 1440×1000 and 390×844: typing "Cibubur Junction" and "Menteng" returned live OpenStreetMap suggestions, the search answered `200` with `dataSources { geocoding: "osm", routing: "osrm", transit: "gtfs", live: true }`, the Cibubur Junction → Sudirman search rendered 10 options with real road distances (24.9 km rides, 31.9 km KRL, 34.6 km KRL + GoRide, 26.7 km TransJakarta, 37.3 km Park & Ride + KRL), the MapLibre map drew the selected option on OpenFreeMap tiles, and "Jadwalkan" saved a trip that then appeared on `/scheduled`. As a guest the trip is kept in `localStorage`; signed in it is stored on the server, survives a reload, and can be marked done. Both runs produced zero console errors, zero page errors, and zero horizontal overflow.

The keyless MapLibre + OpenFreeMap map using the local RADAR Soft style, soft incident/vehicle markers, 2D/3D toggle, layer toggles, vehicle detail, and schedule-based vehicle movement were exercised in Chrome against the production build with real OpenFreeMap tiles. In Pass 13 the map fills the viewport above the bottom tab bar at 390×844, attribution sits above the FAB, and the bottom sheet starts in peek so the FAB stays tappable. E2E monitor flows mock the style endpoint for deterministic runs and also verify the soft schematic fallback. Live Google Maps rendering requires a valid `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`; the Google mode compiles, handles load/auth failures, and degrades to the same schematic fallback. The Waze automatic feed was verified with fixture payloads and mocked routes because `WAZE_FEED_URL` requires partner credentials. Public-transport vehicle positions, ETAs, and speeds are schedule-based estimates from bundled GTFS timetables — not operator GPS — and road congestion levels are estimated from WIB peak-hour heuristics, not live sensors. The file-backed store is intended for a single local Node process; running multiple server instances against the same file is not supported.
