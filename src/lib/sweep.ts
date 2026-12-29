import { adsbfi, adsbfiBusy } from '@/lib/adsbfi';
import { countryOfHex, lookupAircraft } from '@/lib/aircraft-db';
import { ESTIMATE_MAX_S } from '@/lib/constants';
import { destination } from '@/lib/geo';
import type { AdsbAircraft, AdsbPayload, FlightRow, FlightsPayload } from '@/types';

/**
 * No free API returns every aircraft in one call except OpenSky, whose receiver network
 * misses a lot of traffic. adsb.fi sees more, but only 250 NM around a point. So while
 * someone is watching, this walks a grid of such circles over the globe, busiest first,
 * and keeps the union. /api/flights then serves OpenSky + this, newest position winning.
 *
 * It needs a long-lived server process. On serverless hosts the loop dies with the
 * request and the feed falls back to OpenSky alone.
 */

const STEP_DEG = 5.5; // 250 NM is ~4.17°, so a 5.5° square grid leaves no gaps
const LAT_MIN = -55;
const LAT_MAX = 72;
const RADIUS_NM = 250;
const IDLE_STOP_MS = 45_000;
const KEEP_S = 600;
const GHOST_AFTER_S = 240;
/** Aircraft adsb.fi must see in a cell before its silence about one counts as evidence. */
const GHOST_MIN_COVERAGE = 5;
/** Not heard from for this long at cruise, an aircraft becomes an estimate. */
const ESTIMATE_AFTER_S = 300;
/**
 * A cell with this many aircraft has receivers. An aircraft that goes quiet there is just
 * waiting for the next sweep; only one heading into a cell with fewer is out of coverage.
 */
const ESTIMATE_COVERED = 5;

const FT_TO_M = 0.3048;
const KT_TO_MS = 0.514444;
const FPM_TO_MS = 0.00508;

type Cell = { lat: number; lon: number; count: number; at: number };
type Seen = { a: AdsbAircraft; t: number };

type State = {
  cells: Cell[];
  rows: { start: number; n: number }[];
  world: Map<string, Seen>;
  /** Last report of aircraft that flew out of coverage at cruise, keyed by hex. */
  estimates: Map<string, FlightRow>;
  lastDemand: number;
  running: boolean;
  seededFor: number;
};

function buildState(): State {
  const cells: Cell[] = [];
  const rows: State['rows'] = [];
  for (let lat = LAT_MIN; lat <= LAT_MAX; lat += STEP_DEG) {
    const n = Math.max(1, Math.ceil((360 * Math.cos((lat * Math.PI) / 180)) / STEP_DEG));
    rows.push({ start: cells.length, n });
    for (let i = 0; i < n; i++) {
      cells.push({ lat, lon: -180 + (i + 0.5) * (360 / n), count: 0, at: 0 });
    }
  }
  return {
    cells,
    rows,
    world: new Map(),
    estimates: new Map(),
    lastDemand: 0,
    running: false,
    seededFor: 0,
  };
}

const g = globalThis as unknown as { __sweep?: State };
const state: State = (g.__sweep ??= buildState());
// A dev server that was already running has state from before estimates existed.
state.estimates ??= new Map();

function cellFor(lat: number, lon: number): Cell | null {
  const r = Math.round((lat - LAT_MIN) / STEP_DEG);
  const row = state.rows[r];
  if (!row) return null;
  const i = Math.min(row.n - 1, Math.max(0, Math.floor(((lon + 180) / 360) * row.n)));
  return state.cells[row.start + i];
}

/** Record aircraft from any adsb.fi response into the shared world picture. */
export function ingest(payload: AdsbPayload) {
  const nowS = payload.now / 1000;
  for (const a of payload.ac) {
    if (!a.hex || a.hex.startsWith('~')) continue;
    if (typeof a.lat !== 'number' || typeof a.lon !== 'number') continue;
    const t = nowS - (a.seen_pos ?? 0);
    const hex = a.hex.toLowerCase();
    const old = state.world.get(hex);
    if (!old || t >= old.t) state.world.set(hex, { a, t });
  }
}

/** Busy cells first; empty ocean is still revisited, just rarely. */
function nextCell(now: number): Cell {
  let best = state.cells[0];
  let bestScore = -1;
  for (const cell of state.cells) {
    const score = (cell.count + 0.5) * (now - cell.at);
    if (score > bestScore) {
      bestScore = score;
      best = cell;
    }
  }
  return best;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function loop() {
  state.running = true;
  try {
    while (Date.now() - state.lastDemand < IDLE_STOP_MS) {
      // Interactive requests (selected aircraft, zoomed-in view) share the same
      // one-per-second budget and always go first.
      if (adsbfiBusy()) {
        await sleep(250);
        continue;
      }
      const cell = nextCell(Date.now());
      try {
        const data = await adsbfi(
          `/v3/lat/${cell.lat.toFixed(2)}/lon/${cell.lon.toFixed(2)}/dist/${RADIUS_NM}`,
          0
        );
        ingest(data);
        cell.count = data.ac.length;
      } catch {
        await sleep(3000);
      }
      cell.at = Date.now();
    }
  } finally {
    state.running = false;
  }
}

/** Call on every viewer request: keeps the sweep alive, and starts it if it stopped. */
export function touchSweep(snapshot: FlightsPayload | null) {
  state.lastDemand = Date.now();

  // OpenSky tells us where traffic is before the first lap finishes.
  if (snapshot && snapshot.time !== state.seededFor) {
    state.seededFor = snapshot.time;
    const counts = new Map<Cell, number>();
    for (const row of snapshot.ac) {
      const cell = cellFor(row[3], row[4]);
      if (cell) counts.set(cell, (counts.get(cell) ?? 0) + 1);
    }
    for (const [cell, n] of counts) if (cell.at === 0) cell.count = n;
  }

  if (!state.running) void loop();
}

const round = (n: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

/** OpenSky snapshot + everything the sweep has seen recently, newest position winning. */
export function compose(snapshot: FlightsPayload | null): FlightsPayload {
  const nowS = Date.now() / 1000;
  const countries = snapshot ? [...snapshot.countries] : [];
  const byHex = new Map<string, FlightRow>();
  for (const row of snapshot?.ac ?? []) {
    // Ghosts: OpenSky's copy can be many minutes old. If we have since swept that area
    // with adsb.fi, which clearly has receivers there, and it did not report this
    // aircraft, it has landed or left; showing it would just leave it flying on.
    if (nowS - row[10] > GHOST_AFTER_S && !state.world.has(row[0])) {
      const cell = cellFor(row[3], row[4]);
      if (cell && cell.count >= GHOST_MIN_COVERAGE && cell.at / 1000 > row[10] + 60) continue;
    }
    byHex.set(row[0], row);
  }

  let unknown = -1;
  for (const [hex, { a, t }] of state.world) {
    if (nowS - t > KEEP_S) {
      state.world.delete(hex);
      continue;
    }
    const old = byHex.get(hex);
    const ground = a.alt_baro === 'ground';
    const altFt =
      typeof a.alt_geom === 'number' ? a.alt_geom : typeof a.alt_baro === 'number' ? a.alt_baro : 0;
    const mil = (a.dbFlags ?? 0) & 1 ? 1 : 0;

    if (old && old[10] >= t) {
      // OpenSky is newer here; just attach what only adsb.fi knows.
      byHex.set(hex, [
        ...old.slice(0, 12),
        a.t ?? '',
        a.r ?? '',
        mil,
        a.category ?? '',
        0,
        a.year ?? '',
      ] as unknown as FlightRow);
      continue;
    }

    let ci = old?.[2];
    if (ci === undefined) {
      if (unknown < 0) unknown = countries.push('') - 1;
      ci = unknown;
    }
    byHex.set(hex, [
      hex,
      a.flight?.trim() || old?.[1] || '',
      ci,
      round(a.lat!, 4),
      round(a.lon!, 4),
      ground ? 0 : Math.round(altFt * FT_TO_M),
      round((a.gs ?? 0) * KT_TO_MS, 1),
      round(a.track ?? a.true_heading ?? old?.[7] ?? 0, 1),
      round((a.baro_rate ?? a.geom_rate ?? 0) * FPM_TO_MS, 1),
      a.squawk ?? old?.[9] ?? '',
      round(t, 1),
      ground ? 1 : 0,
      a.t ?? '',
      a.r ?? '',
      mil,
      a.category ?? '',
      0,
      a.year ?? '',
    ]);
  }

  estimate(byHex, nowS);
  enrich(byHex, countries);

  return { time: Math.round(nowS), ttl: 20, countries, ac: [...byHex.values()] };
}

/**
 * Fill in what the feeds left out from our own registry: type and registration (OpenSky
 * never sends them, and adsb.fi only when its database knows the aircraft), and the
 * country for aircraft only adsb.fi reported, from the address block.
 */
function enrich(byHex: Map<string, FlightRow>, countries: string[]) {
  const countryIndex = new Map(countries.map((name, i) => [name, i]));
  for (const [hex, row] of byHex) {
    const country = countries[row[2]] ? '' : countryOfHex(hex);
    const known = row[12] && row[13] ? null : lookupAircraft(hex);
    if (!country && !known) continue;

    // Rows from the cached OpenSky snapshot are shared between requests: copy, never edit.
    const next = [...row] as FlightRow;
    if (country) {
      let ci = countryIndex.get(country);
      if (ci === undefined) {
        ci = countries.push(country) - 1;
        countryIndex.set(country, ci);
      }
      next[2] = ci;
    }
    if (known) {
      next[12] = row[12] || known.type;
      next[13] = row[13] || known.reg;
      next[14] = row[14] || known.mil ? 1 : 0;
      next[15] = row[15] ?? '';
      next[16] = row[16] ?? 0;
      next[17] = row[17] || known.year;
    }
    byHex.set(hex, next);
  }
}

/** In level flight, high and fast: the phase where projecting ahead is a fair guess. */
function cruising(row: FlightRow) {
  return row[11] === 0 && row[5] >= 7000 && row[6] >= 120 && Math.abs(row[8]) < 5;
}

/**
 * Coverage ends at the coast and thins out over deserts and oceans. Rather than have an
 * aircraft vanish there, keep its last report and flag it, so the client can carry it
 * along its heading. The estimate ends after two hours, when the aircraft is heard
 * again, or when it should be somewhere we cover well and nobody there has seen it.
 */
function estimate(byHex: Map<string, FlightRow>, nowS: number) {
  for (const [hex, row] of byHex) {
    const age = nowS - row[10];
    if (age <= ESTIMATE_AFTER_S) {
      state.estimates.delete(hex);
    } else if (cruising(row) && !state.estimates.has(hex)) {
      const at = destination(row[3], row[4], row[7], row[6] * age);
      const cell = cellFor(at.lat, at.lon);
      if (!cell || cell.count < ESTIMATE_COVERED) state.estimates.set(hex, row);
    }
  }

  for (const [hex, row] of state.estimates) {
    const age = nowS - row[10];
    const current = byHex.get(hex);
    const end = () => {
      state.estimates.delete(hex);
      // Do not leave the stale copy behind either, or it would sit frozen on the map.
      if (current && current[10] <= row[10]) byHex.delete(hex);
    };

    if (age > ESTIMATE_MAX_S) {
      end();
      continue;
    }
    const at = destination(row[3], row[4], row[7], row[6] * age);
    const cell = cellFor(at.lat, at.lon);
    if (
      cell &&
      cell.count >= ESTIMATE_COVERED &&
      cell.at / 1000 > row[10] + 120 &&
      nowS - cell.at / 1000 < 900
    ) {
      end();
      continue;
    }
    byHex.set(hex, [
      ...row.slice(0, 12),
      row[12] ?? '',
      row[13] ?? '',
      row[14] ?? 0,
      row[15] ?? '',
      1,
      row[17] ?? '',
    ] as unknown as FlightRow);
  }
}

export function sweepStatus() {
  const visited = state.cells.filter((c) => c.at > 0).length;
  return {
    cells: state.cells.length,
    visited,
    tracked: state.world.size,
    estimated: state.estimates.size,
    running: state.running,
  };
}
