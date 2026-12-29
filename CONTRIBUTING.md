# Contributing

Thanks for wanting to help. Planegaze is a small project, so the process is light.

Planegaze is source-available, not open source (see `LICENSE`): the code is public to
read and learn from, but not to republish or build other projects on. Bug reports,
ideas and pull requests are welcome all the same. By opening a pull request you agree
that your contribution can be used in Planegaze under its licence.

## Setup

```
bun install
bun run dev
```

It runs with no keys. `.env.example` lists the optional ones and what each unlocks.

## Before you open a pull request

```
bunx tsc --noEmit
bun run lint
bun test
```

All three run in CI. `bun run build` also lints and fails on errors.

## Things that are easy to get wrong

- **Rate limits are the design.** adsb.fi allows one request a second and OpenSky a few thousand credits a day. Every upstream call goes through the queue or cache that enforces this (`src/lib/adsbfi.ts`, `src/lib/opensky.ts`). Do not add a direct `fetch` to either.
- **Aircraft are not in React state.** They live in `flightStore`, a mutable singleton. Store the ICAO hex, never an index or a copy of a plane.
- **Time goes through `flightStore.now()`**, so Replay works. Do not use `Date.now()` for anything positional.
- **LiveATC audio has rules.** It plays with their permission, credited, straight from the listener's browser. Never route it through the server, record it, or scrape their site for channels.
- **Data licences.** New bundled data needs a licence that allows redistribution, a line in the README's Data section and a credit in the About dialog.

`CLAUDE.md` describes the architecture in more detail.

## Style

Prettier and the Tailwind ESLint plugin decide formatting and class order. Comments explain why, not what. UI text is plain English: say "aircraft above you", not "overhead traffic query".
