# Contributing to RuteKita

Thanks for wanting to improve public transport integration in Jabodetabek. RuteKita is an open, keyless-by-default project; you can run it locally with no API keys and help on code, data sources, accessibility, copy, design, or documentation.

## Ways to help

- **Pick a good first issue** — issues labelled `good first issue` are scoped to one file or one feature.
- **Add or fix a data source** — see "Adding a feed" below.
- **Improve Indonesian copy** — many UI strings are in Indonesian; clearer wording is always welcome.
- **Test on real devices** — especially Android Chrome and iOS Safari.
- **Propose a roadmap item** — comment on or open an issue from the [roadmap](docs/ROADMAP.md).

## Setup

Requirements: Node.js 22+ and npm. Google Chrome is only needed for E2E tests.

```bash
git clone https://github.com/kelkurniawan/rutekita.git
cd rutekita
npm install
npm run dev
```

Open http://localhost:3000. No environment variables are required: route search uses keyless OpenStreetMap geocoding and routing, the map uses MapLibre + OpenFreeMap, and data falls back to the local file store. Optional keys are documented in [.env.example](.env.example).

## Before you open a PR

```bash
npm run typecheck   # strict TypeScript
npm test            # Vitest unit suite (no network — all remote calls stubbed)
npm run build       # production build
npm run test:e2e    # Playwright against installed Google Chrome (uses port 3100)
```

Run the browser tests for any UI change. If you touched a page, check it at 1440×1000 and at 360–390px phone widths and confirm there is no horizontal overflow.

## Ground rules

These keep RuteKita honest and safe to publish:

1. **Never scrape unofficial or reverse-engineered endpoints.** Use documented official APIs, public RSS feeds, GTFS snapshots, or official embeds only. Examples that stay excluded: unofficial Waze endpoints, Tije `tj-live`, Instagram/TikTok/X scraping, invented app URL schemes.
2. **Label estimates as estimates.** Fares, traffic multipliers, walk/feeder times, and transit vehicle positions from timetables are heuristics — never present them as official quotes or live GPS.
3. **Degrade honestly.** Remote feeds may fail or be rate-limited. Show the real state (`not-configured`, `error`, stale, partial) and keep the last good data when possible.
4. **Free and keyless by default.** Paid or credentialed services must be optional and documented in `.env.example`; the app must keep working without them.
5. **Never commit secrets.** `.env*.local`, `.data/`, and generated secrets are gitignored. Keep them that way.
6. **Attribution matters.** PetaBencana.id (CC BY-NC 4.0 / CC BY 4.0), Open-KRL (CC-BY-4.0), OpenStreetMap/OpenFreeMap, and news outlets are credited in the UI — preserve those credits when adding data.
7. **Keep tests hermetic.** Unit tests must never hit the network; inject `fetchImpl` or stub globals, and reset module caches with the provided `reset*ForTests` helpers.

## Adding a feed

Feeds follow one pattern in `src/lib/server/`:

- `fetch` with an injectable implementation and an 8 s `AbortSignal.timeout`, capped response size, 120 s ok / 30 s error cache via a `globalThis` cache, stale retention on later failures, and a `reset*ForTests()` helper. See `petabencana.ts`, `newsFeeds.ts`, and `wazeTraffic.ts`.
- Return a `{ alerts, status }` shape (or a typed payload for map overlays) and never throw out of the public getter.
- Add unit tests in `tests/` using fixture payloads and an injected `fetchImpl`.

## Code conventions

- Next.js App Router (see `AGENTS.md` for version-specific notes), React 19, strict TypeScript, Tailwind CSS v4.
- User-facing copy is Indonesian; code and comments are English. Avoid comments that restate the code.
- Keep client components small; server-only work lives in `src/lib/server/` or route handlers.
- Test ids use `data-testid`; keep existing ones stable so the E2E suite keeps working.

## Pull requests

- One focused change per PR — link the issue it closes.
- Describe what changed, why, and how you verified it (commands + desktop/mobile browser check).
- Screenshots help for any visual change.
- For larger changes, open an issue or discussion first so we can agree on scope.

## Collaborators

Maintainers can invite collaborators with write access:

```bash
gh api -X PUT repos/kelkurniawan/rutekita/collaborators/<github-username> -f permission=push
```

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE) and that project data stays attributed to its sources.
