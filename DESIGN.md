# RADAR Design Direction

RADAR is the Jabodetabek live map and commuter companion. It tells people what is
happening on the road and transit network right now, then gets out of the way.

The interface is mobile first. On a phone it behaves like a map application:
a full-screen map, a search entry at the top, map controls, and a draggable
bottom sheet for reports, reminders, GTFS vehicles, and the city guidebook.
Desktop is the same working surface with more room, not a marketing page.

## Identity

- **Name:** RADAR, written in uppercase in the wordmark and sentence case in prose.
- **Logo mark (A, Sweep Pulse):** one solid dot with two open concentric arcs
  sweeping toward the upper right. Single color. At 16px the mark drops to the
  dot plus one thick arc. No enclosing box, no gradient, no shadow. The dot sits
  at the lower left and the arcs share its center (radii 9.2 and 16 in a 40-unit
  viewBox, spanning from 18 degrees left of vertical to 8 degrees below
  horizontal, stroke 3.2, round caps). `BrandMark` draws it in `currentColor` so
  it reads on Bone, Surface, and the map header.
- **Wordmark:** `RADAR` in Plus Jakarta Sans ExtraBold, tight tracking, followed
  by the tagline `Peta live Jabodetabek` when there is room.
- **Favicon:** the simplified Sweep Pulse mark (dot plus one thick arc) in Ink
  `#0B0F0D` on transparent, drawn directly in `src/app/icon.svg`. A Coral dot
  variant is reserved for an app icon; Next only accepts raster files for
  `apple-icon`, so that PNG is not shipped yet.

## Palette

- **Ink** `#0B0F0D`: primary text, logo, strong controls.
- **Bone** `#F6F3EC`: page canvas and light surfaces.
- **Surface** `#FFFDF9`: bottom sheets, cards, floating controls.
- **Coral** `#F26B3A`: the single signal accent. Alerts, live dots, the report
  action, and the dot in the Coral app-icon variant of the mark. Never used for
  small text on Bone (contrast is below AA).
- **Moss** `#2F6B57` and **forest** `#153F35`: transit and success states, links.
- Functional map and alert colors stay as defined in `src/app/globals.css`.

Color is used for meaning. Ink and Bone carry the brand; Coral appears only where
the user should act or notice live information.

## Typography

Plus Jakarta Sans is the product typeface. It was designed in Jakarta and is
already loaded by the app, so the brand and the interface share one voice.
DM Mono is reserved for real data labels such as timestamps and counts, not for
decorative uppercase eyebrows. Headlines are tight and confident. Body text is
plain Indonesian or English, written like a person explaining the product.

## Layout principles

1. Map first on the home screen. On a 390x844 phone the map is the canvas, not a
   card in a long article. The document does not grow into a long vertical scroll.
2. One bottom sheet with three snap points (peek, half, full). Its tabs are
   `Laporan`, `Pengingat`, `Armada`, and `Info`. The default peek state leaves
   most of the map visible.
3. Controls float over the map with clear hit areas of at least 44px: search at
   the top, layer and camera controls on the right, report action above the sheet.
4. Bottom navigation has four destinations: `Peta`, `Rute`, `Panduan`, `Jadwal`.
5. Desktop keeps the map as the main surface with one side panel; long form copy,
   data-source notes, and secondary settings live in collapsible or secondary
   sections, not in the first viewport.
6. Borders and separation carry hierarchy. Shadows belong to floating sheets and
   overlays. Backdrop blur is limited to at most two floating surfaces.

Each sheet tab has one job:

- `Laporan` is the current road picture: community reports first, then automatic
  traffic alerts newest first, 20 at a time. A `Muat 20 peringatan lagi` action
  sits at the end and the same action fires when the sheet scrolls near it.
- `Pengingat` is personal. It lists saved departures and their reminder lead
  times, never a copy of the automatic alert feed. With no saved trips it shows
  a plain empty state that links to `/scheduled`.
- `Armada` groups GTFS vehicles by network (KRL, MRT, LRT, TransJakarta,
  Transjabodetabek, JakLingko, Royaltrans, Bus Integrasi) with a count per
  group and compact rows per line inside each group.
- `Info` holds the source list, attribution, and disclaimers.

Alert cards lead with the street or segment, then a short line for what happened
(delay, event description), then direction, route number, and affected length.
Provider branding stays out of the card; the required `© TomTom` attribution
stays in `Info` and in the map attribution control.

## Landing page (`/mulai`)

Profile: product-led landing page, adapted to the RADAR palette. Separate from the
map app at `/`. The hero shows the real product surface, captured from the app
itself, with one honest headline and one primary action (`Buka peta live`).
Sections are driven by real product content: live map, GTFS vehicle estimates,
community reports and automatic alerts, the public Panduan with 50 places and 10
basics articles, and a plain data-source and attribution list. No invented
statistics, no testimonials, no generic FAQ, no identical feature card grid, no
decorative gradient or badge above the headline.

Section order and composition (RHYTHM 3, left-aligned headings, no mono eyebrow
labels):

1. Header: Sweep Pulse + `RADAR`, app links on desktop, one `Peta live` link on
   phones. Not sticky, so the map app keeps the fixed bottom tab bar.
2. Hero: `Lihat jalan sebelum berangkat.`, one paragraph, `Buka peta live` and
   `Cari rute`. Figure uses `/landing/radar-peta.png` at 1440x1000 (the same
   viewport as the existing desktop screenshots in `docs/screenshots/`), eager
   with `fetchPriority="high"`, inside a bordered `bg-sand` frame with
   `object-contain` so a missing or differently sized file never crops content
   or shifts layout and still shows honest alt text.
3. `Satu peta untuk kondisi saat ini.`: definition list of map layers (laporan
   warga, peringatan otomatis, armada GTFS, lalu lintas), each labelled as
   estimate or community claim where true.
4. Route planner: one Ink-on-Forest panel with `Bandingkan 5-15 opsi sebelum
   memilih.`, three fact rows, and `Cari rute`.
5. Panduan: real counts from `places.json` and `basics.json` (50 tempat, 10
   artikel dasar, 6 wilayah) in DM Mono as data labels, region list, and one real
   place per region from the Panduan data.
6. `Sumber data dan atribusi.`: plain list of TomTom, PetaBencana.id, Open-KRL,
   GTFS TransJakarta, ModaHub/PetakPeta, RSS news, OpenFreeMap/OpenStreetMap,
   and the GitHub repository.
7. `Mulai dari peta.`: closing action row, then the shared footer shown on
   mobile as well.

Coral appears only as the live dot in the hero caption; everything else is Ink,
Bone, Surface, Forest, and Mint.

## Guidebook (`/guidebook`)

The public guidebook reads like a magazine edition, not a directory. It has two
surfaces that share one editorial voice.

**Edition page.** A masthead (`Panduan RADAR · Edisi Jabodetabek`), one cover
story that the filters can change, then preference filters (`Suasana`: spot foto,
bareng anak, indoor, malam, hemat, dekat transit) above category, area, and
search. Three views: `Jelajah` (default), `Daftar`, and `Peta`.

- `Jelajah` opens with `Pilihan RADAR`, a curated ten across regions, then one
  horizontal photo deck per area. Cards are swipeable, snap-scrolled 4:5 covers
  with the place name, area, price band, and a community rating badge when available.
- `Daftar` is a two-column phone grid and three-column desktop grid, 12 at a time
  with `Muat lebih banyak`.
- `Peta` keeps the map with a scrollable place list.
- Without a photo, a card falls back to a category plate (tinted paper, large
  monogram, category glyph, no rating badge). The layout never invents a score.

**Place spread.** Photo gallery first, then the title block with price, hours, and
verification date, then the community rating strip (average, stars, rating count,
anchor to the rating form), the editorial description and tips, the community
rating panel (1–5 star form with an optional 280-character review for signed-in
users, plus up to four recent written reviews with author and relative time),
an arrival timeline (ride, walk, arrive) built from schedule data, nearby stays
from the accommodation entries, a two-place `Kombinasi sehari`, the map, and the
existing transit list.

**Photos and community ratings.** Photos come from Wikimedia Commons, resolved
per place by `npm run sync:photos` (`scripts/sync-wikimedia-photos.mjs`) into
`src/content/guidebook/photos.json`; every photo carries author, license, and
file page so the gallery credit links to the source. Ratings and short reviews
are written by signed-in RADAR users through `POST /api/guide/ratings` and kept
in the JSON store (`guideRatings`), one entry per user and place. No external
ratings or photo provider is called at request time.

## Interaction and states

Every data view has loading, empty, and error states. Every interactive element
has a real action, keyboard focus, and an accessible name. Motion is short and
purposeful and stops under `prefers-reduced-motion`. Copy uses plain punctuation
and never uses em dashes.

## Dials

- **ENERGY 2:** confident type and one signal accent, calm surfaces.
- **RHYTHM 3:** map canvas against one dense sheet, wide breathing room on landing.
- **MOTION 2:** progress movement on the map and sheet transitions only.
