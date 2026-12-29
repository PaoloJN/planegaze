import type { AdsbPayload } from '@/types';

/**
 * adsb.fi open data client. Their terms ask for at most one request per second, so
 * every call goes through a single queue, and responses are cached per path so many
 * visitors looking at the same thing cost one upstream request.
 */
const BASE = 'https://opendata.adsb.fi/api';
const MIN_GAP_MS = 1100;
const MAX_QUEUE = 8;
const MAX_ENTRIES = 400;

/**
 * adsb.lol serves the same readsb JSON. Without a key it allows 500 requests a day per
 * address, far too few to sweep with, but enough to cover for adsb.fi when it is down
 * and someone is looking at one aircraft or one area. Its data is under the ODbL.
 */
const BACKUP_BASE = 'https://api.adsb.lol';
const BACKUP_DAILY = 400;

type Entry = { at: number; data: AdsbPayload };

// Kept on globalThis: Next bundles each route separately, and the one-per-second limit
// has to hold across all of them (and across dev-server reloads).
type State = {
  cache: Map<string, Entry>;
  inflight: Map<string, Promise<AdsbPayload>>;
  chain: Promise<unknown>;
  lastCall: number;
  queued: number;
  backup?: { day: string; used: number };
};
const g = globalThis as unknown as { __adsbfi?: State };
const state: State = (g.__adsbfi ??= {
  cache: new Map(),
  inflight: new Map(),
  chain: Promise.resolve(),
  lastCall: 0,
  queued: 0,
});
const { cache, inflight } = state;

/** True while a request is waiting or running; background work should stay out of the way. */
export function adsbfiBusy(): boolean {
  return state.queued > 0;
}

async function request(path: string): Promise<AdsbPayload> {
  if (state.queued >= MAX_QUEUE) throw new Error('adsb.fi queue full');
  state.queued++;

  const run = state.chain.then(async () => {
    const wait = state.lastCall + MIN_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    state.lastCall = Date.now();

    const res = await fetch(`${BASE}${path}`, {
      headers: { accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`adsb.fi ${res.status}`);
    const json = await res.json();
    return { now: typeof json.now === 'number' ? json.now : Date.now(), ac: json.ac ?? [] };
  });

  state.chain = run.catch(() => undefined);
  try {
    return await run;
  } finally {
    state.queued--;
  }
}

/** The adsb.lol address for an adsb.fi path, where the two differ. */
export function backupPath(path: string): string | null {
  const point = /^\/v3\/lat\/(-?[\d.]+)\/lon\/(-?[\d.]+)\/dist\/(\d+)$/.exec(path);
  if (point) return `/v2/point/${point[1]}/${point[2]}/${point[3]}`;
  return /^\/v2\/(mil|hex\/[0-9a-f]{6})$/i.test(path) ? path : null;
}

async function requestBackup(path: string): Promise<AdsbPayload> {
  const mapped = backupPath(path);
  if (!mapped) throw new Error('no backup for this path');
  const day = new Date().toISOString().slice(0, 10);
  if (state.backup?.day !== day) state.backup = { day, used: 0 };
  if (state.backup.used >= BACKUP_DAILY) throw new Error('adsb.lol daily budget spent');
  state.backup.used++;

  const res = await fetch(`${BACKUP_BASE}${mapped}`, {
    headers: { accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`adsb.lol ${res.status}`);
  const json = await res.json();
  return { now: typeof json.now === 'number' ? json.now : Date.now(), ac: json.ac ?? [] };
}

/**
 * `backup` lets a failed request fall back to adsb.lol. Only for what a viewer is
 * waiting on; the sweep must never use it.
 */
export async function adsbfi(
  path: string,
  ttlMs: number,
  opts: { backup?: boolean } = {}
): Promise<AdsbPayload> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttlMs) return hit.data;

  let pending = inflight.get(path);
  if (!pending) {
    pending = request(path)
      .catch((error) => {
        if (!opts.backup) throw error;
        return requestBackup(path).catch(() => Promise.reject(error));
      })
      .then((data) => {
        if (cache.size >= MAX_ENTRIES) {
          const oldest = cache.keys().next().value;
          if (oldest !== undefined) cache.delete(oldest);
        }
        cache.delete(path);
        cache.set(path, { at: Date.now(), data });
        return data;
      })
      .finally(() => inflight.delete(path));
    inflight.set(path, pending);
  }

  try {
    return await pending;
  } catch (error) {
    // A slightly old answer beats an error for something that updates every few seconds.
    if (hit) return hit.data;
    throw error;
  }
}
