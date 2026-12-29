<h1 align="center">Planegaze</h1>

<p align="center">
  Every aircraft in the air, live, on one globe.<br>
  Follow any flight, ride in its cockpit, open any airport,<br>
  and listen to its tower, all in a browser tab.
</p>

<p align="center">
  <b><a href="https://planegaze.com">planegaze.com</a></b>
</p>

<p align="center">
  <a href="#what-this-is">What this is</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#where-things-stand">Where things stand</a> ·
  <a href="#repository-map">Repo map</a> ·
  <a href="#run-it">Run it</a> ·
  <a href="#built-on">Built on</a>
</p>

<p align="center">
  <img src="docs/media/airport.webp" alt="New York JFK seen at an angle, with 3D aircraft arriving and departing, the airport card open on the left with its radio player and weather, and the sortable aircraft list on the right" width="820">
</p>

<p align="center">
  <img src="docs/media/cockpit.webp" alt="Outside view of an Airbus A321 flying over mountain ridges, with its altitude, speed, heading and climb shown above" width="405">
  <img src="docs/media/flight.webp" alt="A selected United 777 arriving in Washington from London, with its route and live figures, and thousands of aircraft over the US east coast" width="405">
</p>

---

## What this is

A live flight tracker, online at [planegaze.com](https://planegaze.com), built by [Paolo Nessim](https://paolonessim.com), a
sibling of [Satgaze](https://satgaze.com). It shows about 12,000 aircraft at
once, anywhere in the world, and lets you:

- switch between a flat map and a 3D globe, on five basemaps,
- click any aircraft for its photo, route, airline, registration and the
  altitude it has flown since takeoff,
- ride along in the cockpit, look around, or step outside and watch the
  aircraft fly over real terrain,
- open any of 8,800 airports for live arrivals and departures, the weather
  now, the forecast, which runway the wind favours and the radio frequencies,
- listen to air traffic control inside the airport panel,
- replay the last hour, anywhere, at up to 120 times speed,
- see what is notable right now: emergencies, rare types, formation flights,
  aircraft holding and go-arounds,
- find what is flying over your own head, and get alerts for aircraft you star,
- share a link that reopens exactly what you are looking at.

There is no account, no ads and nothing to install. Visits are counted with Cloudflare Web Analytics, which sets no cookies.

## How it works

**Two feeds, merged.** No free source shows the whole sky.
[OpenSky](https://opensky-network.org) gives one worldwide snapshot but misses
a lot of traffic; [adsb.fi](https://adsb.fi) sees more but only 250 nautical
miles around a point, one request a second. So while someone is watching, the
server walks a grid of those circles over the globe, busiest areas first, and
merges what it finds with the OpenSky snapshot, newest position winning.

**Filling the gaps.** An aircraft that goes quiet at cruise over an ocean is
carried along its last heading as a dimmed estimate until it is heard again.
A registry of 458,000 airframes fills in the type and registration the feeds
leave out. Between updates, every aircraft is moved in the browser from its
last speed, track and climb rate, so the map never sits still.

**One server that stays on.** The sweep, the recording behind Replay and the
caches all live in the server's memory. That is why this is one long-lived
Node process and not serverless functions.

**Aircraft outside React.** About 12,000 aircraft live in one plain mutable
store that the map reads directly. React state only holds which aircraft is
selected and a counter that ticks twice a second. The map is MapLibre GL JS;
in the cockpit and in tilted views a three.js layer draws real aircraft models
inside the map's own WebGL context.

**App.** Next.js, TypeScript, Tailwind, shadcn/ui and Jotai.
[`CLAUDE.md`](CLAUDE.md) has the full architecture notes, including every
data source's limits, which are the load-bearing part.

## Where things stand

| Area | State |
|---|---|
| Coverage | About 12,000 aircraft worldwide. Thin over oceans, Africa and parts of Asia, where nobody runs receivers; estimates bridge some of it |
| Map | Flat and globe, five basemaps, terrain, weather radar, winds aloft, airspace, day and night, heatmap |
| Aircraft | 13 icon classes by type, photo, route, airline and radio callsign, flown track coloured by altitude |
| Cockpit | Ride along, look around, outside view, other traffic in 3D. Nine classes use real models; the rest are simple shapes |
| Airports | 8,800 airports, each with its own page. Arrivals and departures are inferred from live positions, because there is no free schedule data |
| Radio | LiveATC audio in the airport panel, with their permission. Channel names are guessed from the airport's frequencies, so some will not exist |
| Replay | The last hour, as far back as this server has been up with someone watching |
| Phones | Works, with a simpler layout. Lightly tested |
| Tests | 67 unit tests for the core helpers. The map and the interface are untested |
| Hosting | Live at [planegaze.com](https://planegaze.com), on one small Hetzner Cloud server in Germany (2 vCPU, 4 GB), running the Docker setup in this repo behind Caddy |

## Repository map

```text
planegaze/
├── src/app/                 pages and the API routes that proxy the data sources
│   ├── airport/[code]/      a page per airport (same app, own title)
│   └── api/                 flights, history, track, metar, taf, airspace, ...
├── src/components/          the map, the panels, shadcn/ui primitives
├── src/lib/                 feeds, sweep, registry, geometry, 3D models, radio
├── src/state/               Jotai atoms
├── public/data/             airports, runways, frequencies, aircraft registry
├── public/models/           3D aircraft (GPL, see NOTICE.md there)
├── scripts/                 rebuild the bundled data and models
├── docs/media/              images used in this README
├── Dockerfile, compose.yml  run it on any server
└── CLAUDE.md                architecture notes
```

## Run it

```bash
bun install
bun run dev
```

It runs with no keys. `.env.example` lists the optional ones: a free OpenSky
account raises the worldwide refresh from every 15 minutes to every 90
seconds, and an openAIP key turns on the airspace layer.

**Checks.**

```bash
bunx tsc --noEmit
bun run lint
bun test
```

**How it is hosted.** It needs one always-on server. This is the setup planegaze.com runs on, with Docker on a VPS:

```bash
git clone https://github.com/PaoloJN/planegaze && cd planegaze
cp .env.example .env                      # add the keys
SITE_ADDRESS=your-domain.com docker compose up -d --build
```

Caddy sits in front, handles HTTPS and sets the security headers. That is exactly how planegaze.com runs. Open ports 80 and 443 and point the
domain at the server first. A `fly.toml` for [Fly.io](https://fly.io) is
included too; keep it at exactly one machine. Then set `SITE_URL` in
`src/lib/constants.ts`.

**Rebuilding the bundled data.** Only when you want fresher data; a weekly
GitHub workflow does the first two and opens a pull request.

```bash
# Airports, runways, frequencies (OurAirports CSVs)
python3 -I scripts/build-airports.py airports.csv runways.csv airport-frequencies.csv
# Aircraft registry, airlines, types (unzipped Mictronics indexedDB.zip)
python3 -I scripts/build-aircraft-db.py path/to/indexedDB
# 3D models (the glTF2 .glb files from FlightAirMap-3dmodels)
bun scripts/build-models.mjs path/to/source-models [path/to/previews]
```

## Built on

- [OpenSky Network](https://opensky-network.org): the worldwide snapshot and
  flown tracks.
- [adsb.fi](https://adsb.fi): wider coverage, the live regional feed, the
  military list. [adsb.lol](https://www.adsb.lol) covers for it when it fails.
- [Mictronics aircraft database](https://github.com/Mictronics/aircraft-database):
  the registry, airline names and type names.
- [OurAirports](https://ourairports.com): airports, runways and frequencies.
- [LiveATC.net](https://www.liveatc.net): air traffic control audio, played
  with their permission and credited wherever it plays.
- [FlightGear](https://www.flightgear.org) community aircraft, by way of
  [FlightAirMap](https://github.com/Ysurac/FlightAirMap-3dmodels): the 3D models.
- [adsbdb](https://www.adsbdb.com) for routes,
  [Planespotters.net](https://www.planespotters.net) for photos,
  [aviationweather.gov](https://aviationweather.gov) for airport weather,
  [Open-Meteo](https://open-meteo.com) for winds and place search,
  [RainViewer](https://www.rainviewer.com) for radar,
  [openAIP](https://www.openaip.net) for airspace.
- [MapLibre GL JS](https://maplibre.org) on
  [OpenFreeMap](https://openfreemap.org) tiles, Esri World Imagery and Mapzen
  terrain.
- [Aeris](https://github.com/kewonit/aeris) and
  [tar1090](https://github.com/wiedehopf/tar1090): other open flight trackers
  that several ideas here came from.

## Licenses

| Part | License |
|---|---|
| Planegaze's own code | [PolyForm Strict 1.0.0](LICENSE): read it, run it for your own noncommercial use; no redistribution, no published copies, no derived works |
| 3D aircraft models (`public/models`) | GNU GPL, from the FlightGear community. Details in [`public/models/NOTICE.md`](public/models/NOTICE.md) |
| Aircraft registry, airlines, types (`public/data`) | Open Data Commons Attribution License, from Mictronics |
| Airports, runways, frequencies (`public/data`) | Public domain, from OurAirports |
| Live data and audio | Not ours. Each source above has its own terms, and several, adsb.fi in particular, allow non-commercial use only |

The source is public so you can see how it works and learn from it. It is not
open source: please do not republish it, deploy a copy, or present it as your
own work. If you want to do something the licence does not allow, ask.

If you run it for yourself, get your own keys and read the data sources' terms.
LiveATC's permission was given to this project and does not carry over to
copies.
