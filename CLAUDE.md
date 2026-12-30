# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Project name is **Planegaze** (working name), a live 3D flight tracker. It started as a copy of Satgaze (`~/Projects/satgaze`) and keeps its look and UI conventions.

## Commands

Package manager is **bun**.

- `bun run dev` — Next.js dev server with Turbopack
- `bun run build` — production build; lint runs as part of build and **will fail the build on errors**
- `bun run lint` — `next lint` standalone

- `bun test` — unit tests for the pure helpers in `src/lib` (`*.test.ts`, `bun:test`)
- `bunx tsc --noEmit` — types

## Architecture

Single-page Next.js 15 App Router app (`src/app/page.tsx`) that mounts `<MapView />` (the map) and `<UIOverlay />` (the floating chrome, plus the invisible `<FlightFeed />` that owns all polling).

### Where the aircraft live

`src/lib/flight-store.ts` is a plain mutable singleton, **not** Jotai. It holds ~11k `Plane` objects that are mutated in place; the map reads `flightStore.planes` on every rebuild. Jotai atoms (`src/state/atoms.ts`) only hold ICAO hex strings and `storeVersionAtom`, a counter `FlightFeed` bumps (throttled to 2/s) so components re-render. To read a plane in a component: `flightStore.get(hex)` plus `useAtomValue(storeVersionAtom)`.

A plane's `index` changes on every global refresh. Never store an index; store the hex.

### Data sources and their limits (the load-bearing part)

- **OpenSky** (`src/lib/opensky.ts`, `/api/flights`, `/api/track/[hex]`): the only free source of a global snapshot. A global call costs 4 credits; anonymous gets 400/day, a free account 4000/day. `SNAPSHOT_TTL_S` (900 s anonymous, 90 s with `OPENSKY_CLIENT_ID`/`OPENSKY_CLIENT_SECRET`) is derived from that budget and enforced with `unstable_cache`. Do not lower it or add uncached OpenSky calls.
- **adsb.fi** (`src/lib/adsbfi.ts`, `/api/military`, `/api/nearby`, `/api/aircraft/[hex]`): richer and fresher, but only regional (250 NM radius), no CORS, and limited to 1 request/second. Every call goes through one serialized queue with a per-path cache. Their open data is for non-commercial use.
- **Planespotters** photos are fetched from the browser in `flight-information.tsx` (their API rejects server requests without a contact User-Agent, and requires the credit + link that is rendered).
- **adsb.lol** allows 500 requests/day per IP without a key, so it cannot sweep. `adsbfi(path, ttl, { backup: true })` falls back to it (400/day budget) for the three interactive routes when adsb.fi fails. Never pass `backup` from the sweep. airplanes.live now requires a paid key.
- **Registry** (`src/lib/aircraft-db.ts`, server only): `public/data/aircraft-db.csv.gz` is the Mictronics database (about 458,000 airframes: registration, type, year, military), built by `scripts/build-aircraft-db.py`, held as one Buffer and binary-searched. `enrich()` in `sweep.ts` fills missing type/registration in the feed from it and sets the country of adsb.fi-only aircraft from the ICAO address block (`countryOfHex`). It copies rows: OpenSky rows are shared with the cached snapshot.
- **Airlines and type names** (`src/lib/registry.ts`, browser): `operators.json` and `types.json` from the same database, loaded 2.5 s after start. `airlineOf(callsign)` gives name, country and radio callsign; `setTypeLayouts` lets `classify()` fall back to ICAO layout codes ("L2J", wake category) for types the regex rules do not name.

- **Sweep** (`src/lib/sweep.ts`): OpenSky's network misses a lot of traffic, and no free API returns the whole world in one call. While viewers are polling `/api/flights`, a background loop walks a 5.5° grid of adsb.fi 250 NM circles (busiest cells first, yielding to interactive requests) and keeps the union. `/api/flights` serves OpenSky + sweep, newest position winning. State lives on `globalThis` because Next bundles routes separately. **This needs a long-lived Node process**; on serverless the loop dies and the feed degrades to OpenSky alone. A receiver feeding adsb.fi would unlock their full-world `/v2/snapshot` and replace the sweep.
- **Ghosts**: `compose()` drops an OpenSky row older than 4 minutes when adsb.fi has since swept that cell, has real coverage there (5+ aircraft) and did not report the aircraft. Aircraft not heard from for 5 minutes stop being extrapolated and are drawn grey (`STALE_AFTER_S`).
- **Estimated positions**: `estimate()` in `sweep.ts` keeps the last report of an aircraft that goes quiet at cruise while heading into a cell with no real coverage (fewer than 5 aircraft), and flags the row (`FlightRow[16]`). The client projects it along a great circle (`destination()` in `geo.ts`) for up to `ESTIMATE_MAX_S` (2 h) and draws it dimmed. It ends when the aircraft is heard again or should be in a covered, recently swept cell and is not there. Aircraft that go quiet in covered cells are just waiting for the next sweep and are not estimates. Estimates are excluded from counts, the airport panel and the random pick.
- **Airports**: `public/data/airports.json` (about 8,800 airports with IATA codes; small ones are flagged, drawn only from zoom 9 and left out of go-around detection) is built from OurAirports by `scripts/build-airports.py`; `src/lib/airports.ts` loads it once. There is no schedule data: the airport panel infers arriving/departing from nearby aircraft's heading and vertical rate.
- **Airspace**: `/api/airspace/[z]/[x]/[y]` proxies OpenAIP raster tiles so `OPENAIP_API_KEY` stays on the server. Keys live in `.env` (git-ignored): `OPENSKY_CLIENT_ID`, `OPENSKY_CLIENT_SECRET`, `OPENAIP_API_KEY`.
- **Airport extras**: `public/data/airport-extra.json` (same build script) holds radio frequencies and the Wikipedia article title per airport; the panel shows the article's lead image (fetched from the browser, skipped when it is a logo or diagram) and lists the frequencies. `/api/taf/[icao]` is the forecast, 15-minute cache. `/airport/[code]` renders the same app with per-airport metadata (`flight-feed.tsx` reads the code from the path); the sitemap lists every airport.
- **Airport weather**: `/api/metar/[icao]` proxies aviationweather.gov (free, no key, no CORS) with a 5-minute cache. Runways come from the same OurAirports build as the airports (`public/data/runways.json`); `runwayWind()` gives head and crosswind per runway and which end the wind favours.
- **Notable** (`src/lib/notable.ts`): emergencies, a curated list of rare types, formation flights (pairs within 1.5 km at the same height and heading, found with a grid) and records. Holding and go-arounds come from the history recording below.
- **adsbdb** (`api.adsbdb.com`, called from the browser in `flight-feed.tsx`): origin/destination by callsign. It is the flight number's usual route, so routes the aircraft is nowhere near are discarded.

- **History** (`src/lib/history.ts`, `/api/history`): every composed feed is recorded, one gzipped frame per 30 s for up to an hour, in memory on `globalThis` (so it only covers the time this server has been up with a viewer). The same recording feeds pattern detection: **holding or circling** (minutes of flying that made no distance good) and **go-arounds** (low and descending near an airport, then climbing without touching down; practice approaches count too). Flags travel as `patterns` in the `/api/flights` payload and land in `flightStore.patterns`, which `notable.ts` reads.
- **Playback** (`playback-bar.tsx`): sets `flightStore.playback`, a virtual clock. Everything positional must read time through `flightStore.now()` (dead reckoning, staleness, `useTick`), never `Date.now()`. Frames are swapped in with `flightStore.replace()`. While `playbackAtom` is on, `flight-feed.tsx` stops every live poll and alert.
- **ATC radio** (`src/lib/atc.ts`, `atc-player.tsx`): LiveATC audio plays in the airport panel. Paolo asked LiveATC and reports they said yes on condition of credit (29 Dec 2026); keep their reply. The terms we work to: every place it plays shows "Audio: LiveATC.net" linking to their page, and the listener's browser connects to LiveATC directly. **Never proxy, record or store the audio on our server, and never fake a Referer or User-Agent to get a stream.** LiveATC has no channel list or API (its pages are behind bot protection; do not scrape them), so `channelsFor()` offers the conventional stream names (`<icao>_twr`, `_gnd`, `_app`, `_dep`, `_del`, `_atis`) for the kinds of frequency the airport has, and the player says so when one does not exist. Streams are low bitrate and can take 30 s to start. The audio element is a module singleton so it survives the panel closing; `AtcNowPlaying` shows what is on. `radio.ts` still opens LiveATC's own page for "All channels".

`applyGlobal` rebuilds the plane list from a merged snapshot; `applyAdsb` merges adsb.fi aircraft into it. Both keep whichever position is newer, so a cached snapshot never moves a plane backwards. `flightStore` is pinned to `globalThis` so hot reloads don't split it.

### Hosting and abuse limits

Live at https://planegaze.com on one Hetzner Cloud server: `docker compose` runs the app and Caddy (`compose.yml`, `Caddyfile`), with `SITE_ADDRESS` and the keys in the server's `.env`. Deploy with `git pull && docker compose up -d --build` in `/opt/planegaze`; restart Caddy too when the `Caddyfile` changes.

`src/lib/rate-limit.ts` caps requests per visitor per minute on every route that spends a shared quota (`track`, `aircraft`, `nearby`, `airspace`, `history`, `metar`, `taf`), and `track` also has a ceiling for everyone together because each call costs OpenSky credits. Call `limit(request, name, perMinute)` first in any new route that reaches an upstream. The visitor's address comes from `X-Forwarded-For`, which Caddy sets. Security headers live in the `Caddyfile`; there is no Content-Security-Policy yet (the map loads tiles, fonts and workers from many hosts, so it needs care).

Analytics is Cloudflare Web Analytics, one script in `layout.tsx`, production only. The token in it is public by design.

### Map (`src/components/map-view.tsx`)

MapLibre GL JS 5 (pinned: v6 ships an ESM worker that needs extra bundler setup). Basemaps are in `MAP_STYLES` (four OpenFreeMap vector styles plus Esri satellite imagery). `setup()` runs on every `style.load`, because switching basemap wipes our sources, layers and images. `localize()` rewrites the basemap's label layers to English names. The 2D/3D switch is `map.setProjection` between `mercator` and `globe`; everything else is shared.

Aircraft are a GeoJSON source drawn by one symbol layer. `rebuild()` runs on a timer set by how many aircraft are in view (50 ms for up to 400, 1 s for the whole world): it dead-reckons every aircraft, culls to the viewport when zoomed in, thins the world view to one aircraft per ~14 px cell (stable, biggest class first), and calls `setData`. Trails, the selected flight's altitude-coloured track and the dashed route line are separate line layers.

Icons live in `src/lib/aircraft.ts`: `classify(type, category)` maps ICAO type codes and ADS-B emitter categories to 13 classes, each with an original silhouette rasterised at startup in every colour (`ac-<class>-<colour>` images). Add a class there and it flows to the icon, the filter groups and the panel label.

Terrain (`showTerrainAtom`, and always in the cockpit) drapes the map over open Terrarium elevation tiles, adds hill shading and extrudes building footprints where the basemap has them. **Cockpit view** (`cockpitAtom`, key V) runs its own animation-frame loop: the camera is placed at the selected aircraft's position and real altitude with `calculateCameraOptionsFromTo`, looking along its track; map gestures are off, `centerClampedToGround` is off, the side panels are hidden (`ui-overlay.tsx`) and `cockpit-hud.tsx` shows the instruments.

In the cockpit the view can be turned (drag, arrow keys, the HUD presets; `mapBus.look`). Flat icons are hidden there; instead `rebuildAir3d()` feeds `Air3dLayer` (`src/lib/air3d-layer.ts`), a MapLibre custom layer that renders three.js instanced meshes in the map's own GL context: a model per icon class (`src/lib/aircraft-models.ts`; x right wing, y up, nose along -z): our own procedural shapes first, replaced for nine classes by real models from `public/models/<class>.glb` as they load (`loadModel`, a minimal parser for the one-mesh files `scripts/build-models.mjs` writes; those models are GPL, see `public/models/NOTICE.md`), placed in metres from one origin, banked from the turn rate and scaled up with distance. A fill-extrusion layer draws the thin pole under each. The HUD's Outside button (`mapBus.outside`) switches to a chase camera that also draws the ridden aircraft. The same layer appears on the normal map once it is tilted past 40° and zoomed in.

**Winds** (`src/lib/winds.ts`): Open-Meteo, free and called from the browser. The Layers menu draws arrows at the 250 hPa level (about 34,000 ft) on a lattice snapped to fixed steps so panning reuses the cache; the aircraft panel shows the wind at the aircraft's own height and its head or tailwind. Each location in a request counts against Open-Meteo's fair-use limit, so keep requests on the lattice and cached.

**Airport board** (`airport-board.tsx`, `src/lib/routes.ts`): arrivals and departures inferred from live positions near the airport, with origin and destination from adsbdb by callsign (three lookups at a time, cached). A known route that names a different airport removes the flight from the board; there is no schedule data, so nothing far away appears.

The **Overhead** tab (`src/lib/overhead.ts`) lists aircraft above the visitor's location with the compass direction and angle to look.

**Trails** are synthetic, not history: `arcBehind()` in `geo.ts` draws where each aircraft has just been from its speed and turn rate (`turnRate()` in `map-view.tsx`, shared with the 3D bank), as three pieces that fade towards the tail and lengthen as you zoom in. The selected flight's real track is rounded with `smoothPath()`; only its last two segments are recomputed per frame.

**Orbit** (`orbitAtom`, key O, the camera cluster): below zoom 4.5 the globe turns; closer in the camera tilts and circles the centre, or the followed aircraft. It yields to any `flyTo` in progress and stops on pointer or wheel input and in the cockpit.

**Place search** (`src/lib/places.ts`): Open-Meteo geocoding from the browser, debounced, and only for text that looks like a place name (letters only), so callsigns and registrations are never sent. Choosing a place just flies there.

**First view** (`startView()` in `share.ts`): a first visit opens on the flat map with satellite imagery, zoomed in and tilted over busy airspace near the visitor, picked from the browser's time zone (no location request). A shared camera link wins over it; the home button still goes to the whole world.

The overlay talks to the map only through atoms and `src/lib/map-bus.ts` (zoom, reset north).

### Overlay

Laid out after globe.adsbexchange.com (Paolo's reference), in Satgaze's tokens and under our own name: `brand-pill` top-left (counts on map / worldwide), `search` top-centre, `aircraft-table` on the right (virtualised, sortable, rows are whatever `mapBus.onScreen()` reports), `bottom-bar` bottom-centre (List, Layers menu, Filters menu, Map/Globe, then actions) with the camera buttons bottom-right, `flight-information` on the left (tiled detail panel), `plane-tooltip` hover card, `altitude-legend` bottom-left. Deep links are `/?icao=<hex>` (handled in `flight-feed.tsx`). `flight-feed.tsx` also raises alerts: new emergencies, and starred aircraft taking off, landing or leaving coverage (toasts always; system notifications when `alertsAtom` is on, permission is granted and the tab is hidden).

Sizing and type follow Satgaze so the two read as siblings: panels are `bg-background rounded-md border` with `p-2`, controls are h-9 outline buttons, titles `text-sm font-semibold`, everything else `text-xs`. Active states are neutral (`bg-primary text-primary-foreground` or `bg-accent`), not a colour accent; colour is reserved for data (altitude ramp, freshness, military, emergencies). Preferences persist through `atomWithStorage` (`planegaze:*` keys).

### State

Always select through `setSelectedPlaneAtom` (keeps the history stack and clears follow mode on deselect); writing `selectedPlaneAtom` directly desyncs history.

### UI conventions

- shadcn/ui primitives in `src/components/ui/` (configured via `components.json`)
- Tailwind v4 with `prettier-plugin-tailwindcss` and `eslint-plugin-tailwindcss` — class order is enforced
- Icons from `lucide-react`
