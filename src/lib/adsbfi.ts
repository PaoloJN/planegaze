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

type Entry = { at: number; data: AdsbPayload };

// Kept on globalThis: Next bundles each route separately, and the one-per-second limit
// has to hold across all of them (and across dev-server reloads).
type State = {
  cache: Map<string, Entry>;
  inflight: Map<string, Promise<AdsbPayload>>;
  chain: Promise<unknown>;
  lastCall: number;
  queued: number;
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

export async function adsbfi(path: string, ttlMs: number): Promise<AdsbPayload> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttlMs) return hit.data;

  let pending = inflight.get(path);
  if (!pending) {
    pending = request(path)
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
