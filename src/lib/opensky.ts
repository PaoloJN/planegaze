import { unstable_cache } from 'next/cache';
import type { FlightRow, FlightsPayload, TrackPoint } from '@/types';

const API = 'https://opensky-network.org/api';
const TOKEN_URL =
  'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token';

const CLIENT_ID = process.env.OPENSKY_CLIENT_ID;
const CLIENT_SECRET = process.env.OPENSKY_CLIENT_SECRET;
const AUTHED = Boolean(CLIENT_ID && CLIENT_SECRET);

/**
 * A global /states/all call costs 4 OpenSky credits. Anonymous callers get 400 a day
 * (one snapshot per ~15 min); a free account gets 4000 (one per ~90 s). The TTL is set
 * so a single deployment can never exceed its daily budget.
 */
export const SNAPSHOT_TTL_S = AUTHED ? 90 : 900;

let token: { value: string; expires: number } | null = null;

async function authHeader(): Promise<Record<string, string>> {
  if (!AUTHED) return {};
  if (token && token.expires > Date.now() + 30_000) {
    return { authorization: `Bearer ${token.value}` };
  }
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: CLIENT_ID!,
      client_secret: CLIENT_SECRET!,
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`OpenSky auth ${res.status}`);
  const json = await res.json();
  token = { value: json.access_token, expires: Date.now() + (json.expires_in ?? 1800) * 1000 };
  return { authorization: `Bearer ${token.value}` };
}

const round = (n: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

async function fetchSnapshot(): Promise<FlightsPayload> {
  const res = await fetch(`${API}/states/all`, {
    headers: await authHeader(),
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`OpenSky ${res.status}`);
  const json = await res.json();

  const time: number = json.time;
  const countries: string[] = [];
  const countryIndex = new Map<string, number>();
  const ac: FlightRow[] = [];

  for (const s of (json.states ?? []) as unknown[][]) {
    const lon = s[5] as number | null;
    const lat = s[6] as number | null;
    const t = s[3] as number | null;
    // No position, or a position too old to extrapolate from.
    if (lat === null || lon === null || t === null || time - t > 300) continue;

    const country = (s[2] as string) || 'Unknown';
    let ci = countryIndex.get(country);
    if (ci === undefined) {
      ci = countries.length;
      countries.push(country);
      countryIndex.set(country, ci);
    }

    const ground = s[8] === true;
    const alt = ground ? 0 : ((s[13] as number | null) ?? (s[7] as number | null) ?? 0);

    ac.push([
      s[0] as string,
      ((s[1] as string | null) ?? '').trim(),
      ci,
      round(lat, 4),
      round(lon, 4),
      Math.round(alt),
      round((s[9] as number | null) ?? 0, 1),
      round((s[10] as number | null) ?? 0, 1),
      round((s[11] as number | null) ?? 0, 1),
      (s[14] as string | null) ?? '',
      t,
      ground ? 1 : 0,
    ]);
  }

  return { time, ttl: SNAPSHOT_TTL_S, countries, ac };
}

/**
 * Cached in Next's data cache rather than module memory, so the budget holds across
 * serverless instances and dev-server reloads. Stale data is served while a refresh runs.
 */
export const getSnapshot = unstable_cache(fetchSnapshot, ['opensky-states-v1'], {
  revalidate: SNAPSHOT_TTL_S,
});

const tracks = new Map<string, { at: number; path: TrackPoint[] }>();

/** The flown path of an aircraft's current flight. Empty when OpenSky has none. */
export async function getTrack(hex: string): Promise<TrackPoint[]> {
  const hit = tracks.get(hex);
  if (hit && Date.now() - hit.at < 120_000) return hit.path;

  const res = await fetch(`${API}/tracks/all?icao24=${hex}&time=0`, {
    headers: await authHeader(),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`OpenSky track ${res.status}`);

  const json = await res.json();
  const path: TrackPoint[] = [];
  for (const w of (json.path ?? []) as (number | boolean | null)[][]) {
    if (typeof w[1] !== 'number' || typeof w[2] !== 'number') continue;
    path.push([w[1], w[2], typeof w[3] === 'number' ? Math.max(w[3], 0) : 0]);
  }

  if (tracks.size > 300) tracks.clear();
  tracks.set(hex, { at: Date.now(), path });
  return path;
}
