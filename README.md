<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/logo-light.svg">
    <img src="public/logo-dark.svg" alt="" width="40" align="left" style="vertical-align: middle;">
  </picture>
  &nbsp;Planegaze
</h1>

Real-time 3D visualization of every aircraft in the air, about 10,000 at a time, on one globe. A sibling of [Satgaze](https://satgaze.com). Planegaze is a working name.

## What's different from the usual flight tracker

- **2D map and 3D globe**, switchable, on a labeled dark basemap.
- **Aircraft icons by type**: heavies, airliners, business jets, turboprops, helicopters, gliders and more.
- **Route, progress and altitude profile** for the selected flight, with the flown track coloured by altitude.
- **Weather radar** layer.
- **Military aircraft are shown**, in amber, with a "military only" filter.
- **Emergency squawks** (7500 / 7600 / 7700) are highlighted and listed live.
- **What's above me**: one click locates you and lists the aircraft overhead.
- Live sky stats: airborne count, fastest, highest.

## Stack

- Next.js 15 App Router + React 19
- MapLibre GL JS on OpenFreeMap vector tiles
- Jotai for UI state, a plain mutable store for the aircraft
- Tailwind v4 + shadcn/ui

## Data

- **Global positions and flown tracks**: [OpenSky Network](https://opensky-network.org) `/states/all`, cached server-side.
- **Wider coverage, live regional feed, military list, aircraft details**: [adsb.fi](https://adsb.fi) open data. A background sweep merges it with OpenSky; throttled to one request per second.
- **Routes** (origin and destination): [adsbdb](https://www.adsbdb.com).
- **Airports**: [OurAirports](https://ourairports.com) (public domain), built into `public/data/airports.json` by `scripts/build-airports.py`.
- **Basemaps**: [OpenFreeMap](https://openfreemap.org) vector styles; satellite imagery from Esri World Imagery.
- **Photos**: [Planespotters.net](https://www.planespotters.net), fetched from the browser.

Between updates every aircraft is dead-reckoned in the browser from its last track, speed and climb rate.

## Local development

```
bun install
bun run dev
```

Without credentials the global snapshot refreshes every 15 minutes (OpenSky's anonymous quota). Copy `.env.example` to `.env.local` and add a free OpenSky API client to get a refresh every 90 seconds.

See `CLAUDE.md` for architecture notes.
