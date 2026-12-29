import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { FlightPattern, FlightsPayload } from '@/types';

/**
 * A rolling recording of the merged feed, for playback and for spotting things that
 * only show up over time (holding patterns, go-arounds). It lives in memory, so it
 * only covers the time this server has been running with someone watching.
 */

export const FRAME_INTERVAL_S = 30;
const KEEP_FRAMES = 120; // one hour
/** Recent frames kept unpacked for pattern detection. */
const KEEP_SAMPLES = 26; // 13 minutes

/** lat, lon, altitude m, climb m/s, on ground, speed m/s, report time s. */
type Sample = [number, number, number, number, boolean, number, number];

interface State {
  frames: { t: number; gz: Buffer }[];
  samples: { t: number; byHex: Map<string, Sample> }[];
  patterns: Map<string, { kind: 1 | 2; code: string; until: number }>;
  airports: Map<string, [number, number, number, string][]> | null;
}

const g = globalThis as unknown as { __history?: State };
const state: State = (g.__history ??= { frames: [], samples: [], patterns: new Map(), airports: null });

const DEG = Math.PI / 180;
function km(lat1: number, lon1: number, lat2: number, lon2: number) {
  const x = (lon2 - lon1) * DEG * Math.cos(((lat1 + lat2) / 2) * DEG);
  const y = (lat2 - lat1) * DEG;
  return Math.hypot(x, y) * 6371;
}

const CELL = 0.25;
const cellKey = (lat: number, lon: number) => `${Math.floor(lat / CELL)}:${Math.floor(lon / CELL)}`;

/** Airports bucketed on a grid: lat, lon, elevation m, code. */
function airports() {
  if (state.airports) return state.airports;
  const grid = new Map<string, [number, number, number, string][]>();
  try {
    const rows = JSON.parse(
      readFileSync(join(process.cwd(), 'public', 'data', 'airports.json'), 'utf8')
    ) as [string, string, string, string, string, number, number, number, string][];
    for (const [iata, , , , , lat, lon, elevationFt, size] of rows) {
      // Small fields are where people practise landings all day; those are not go-arounds.
      if (size === 'S') continue;
      const key = cellKey(lat, lon);
      const entry: [number, number, number, string] = [lat, lon, elevationFt * 0.3048, iata];
      const cell = grid.get(key);
      if (cell) cell.push(entry);
      else grid.set(key, [entry]);
    }
  } catch (error) {
    console.warn('history: airports unavailable, go-arounds will not be detected:', error);
  }
  state.airports = grid;
  return grid;
}

function nearestAirport(lat: number, lon: number, withinKm: number) {
  const grid = airports();
  let best: [number, number, number, string] | null = null;
  let bestKm = withinKm;
  const cx = Math.floor(lat / CELL);
  const cy = Math.floor(lon / CELL);
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (const airport of grid.get(`${cx + dx}:${cy + dy}`) ?? []) {
        const d = km(lat, lon, airport[0], airport[1]);
        if (d < bestKm) {
          best = airport;
          bestKm = d;
        }
      }
    }
  }
  return best;
}

function detect(nowS: number) {
  const frames = state.samples;
  const current = frames[frames.length - 1];
  if (!current) return;

  for (const [hex, now] of current.byHex) {
    const [lat, lon, alt, vrate, ground, gs, t] = now;
    if (ground || nowS - t > 120) continue;

    // Holding or circling: several minutes of flying that went nowhere. Judged on
    // distance covered against distance made good, so coarse sampling does not matter.
    if (gs > 60 && alt > 900) {
      let checked = 0;
      let circling = true;
      let oldest = 0;
      for (let i = frames.length - 2; i >= 0 && circling; i--) {
        const then = frames[i].byHex.get(hex);
        if (!then || then[4]) continue;
        const dt = t - then[6];
        if (dt < 330) continue;
        checked++;
        oldest = Math.max(oldest, dt);
        const flown = ((gs + then[5]) / 2) * dt;
        if (km(lat, lon, then[0], then[1]) * 1000 > flown * 0.3) circling = false;
      }
      if (circling && checked >= 3 && oldest >= 480) {
        state.patterns.set(hex, { kind: 1, code: '', until: nowS + 90 });
      }
    }

    // Go-around: low and descending towards an airport a moment ago, now climbing
    // away without having touched down.
    if (vrate >= 4 && gs > 55 && nowS - t < 60) {
      const airport = nearestAirport(lat, lon, 12);
      if (airport && alt - airport[2] < 1200) {
        let wasLanding = false;
        for (let i = frames.length - 2; i >= Math.max(0, frames.length - 7); i--) {
          const then = frames[i].byHex.get(hex);
          if (!then || then[6] === t) continue;
          if (then[4]) {
            wasLanding = false; // it was on the runway: this is a departure
            break;
          }
          if (then[3] <= -2.5 && then[2] - airport[2] < 700 && alt > then[2] - 100) {
            wasLanding = true;
          }
        }
        if (wasLanding) state.patterns.set(hex, { kind: 2, code: airport[3], until: nowS + 360 });
      }
    }
  }

  for (const [hex, pattern] of state.patterns) {
    if (pattern.until < nowS) state.patterns.delete(hex);
  }
}

export function currentPatterns(): FlightPattern[] {
  return [...state.patterns].map(([hex, p]) => [hex, p.kind, p.code]);
}

/** Called with every composed feed; keeps one frame per interval. */
export function record(payload: FlightsPayload) {
  const nowS = Date.now() / 1000;
  const last = state.frames[state.frames.length - 1];
  if (last && nowS - last.t < FRAME_INTERVAL_S - 1) return;

  const byHex = new Map<string, Sample>();
  for (const row of payload.ac) {
    if (row[16] === 1) continue; // estimates are not observations
    byHex.set(row[0], [row[3], row[4], row[5], row[8], row[11] === 1, row[6], row[10]]);
  }
  state.samples.push({ t: nowS, byHex });
  if (state.samples.length > KEEP_SAMPLES) state.samples.shift();
  detect(nowS);

  const frame: FlightsPayload = {
    time: Math.round(nowS),
    ttl: FRAME_INTERVAL_S,
    countries: payload.countries,
    ac: payload.ac,
    patterns: currentPatterns(),
  };
  state.frames.push({ t: frame.time, gz: gzipSync(JSON.stringify(frame), { level: 6 }) });
  if (state.frames.length > KEEP_FRAMES) state.frames.shift();
}

export function frameTimes(): number[] {
  return state.frames.map((frame) => frame.t);
}

export function frameAt(t: number): Buffer | null {
  return state.frames.find((frame) => frame.t === t)?.gz ?? null;
}
