import type { Airport } from '@/types';

/**
 * Origin and destination by callsign, from adsbdb (free, allows browser requests).
 * It is the flight number's usual route, not a filed plan, so callers should check
 * it against where the aircraft actually is.
 */
export interface RouteInfo {
  airline: string;
  origin: Airport;
  destination: Airport;
  /** ICAO codes, for matching against our airport list. */
  originIcao: string;
  destinationIcao: string;
}

const cache = new Map<string, Promise<RouteInfo | null>>();
let active = 0;
const waiting: (() => void)[] = [];

/** At most three lookups at once, so opening a busy airport's board is polite. */
async function slot<T>(run: () => Promise<T>): Promise<T> {
  if (active >= 3) await new Promise<void>((resolve) => waiting.push(resolve));
  active++;
  try {
    return await run();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

function airport(a: Record<string, unknown>): Airport {
  return {
    code: String(a.iata_code || a.icao_code || ''),
    name: String(a.name ?? ''),
    city: String(a.municipality ?? ''),
    lat: Number(a.latitude),
    lon: Number(a.longitude),
  };
}

export function lookupRoute(callsign: string): Promise<RouteInfo | null> {
  const key = callsign.trim().toUpperCase();
  if (!key) return Promise.resolve(null);
  let pending = cache.get(key);
  if (!pending) {
    pending = slot(async () => {
      const res = await fetch(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(key)}`);
      if (!res.ok) return null;
      const fr = (await res.json())?.response?.flightroute;
      if (!fr?.origin || !fr?.destination) return null;
      const origin = airport(fr.origin);
      const destination = airport(fr.destination);
      if (![origin.lat, origin.lon, destination.lat, destination.lon].every(Number.isFinite)) return null;
      return {
        airline: String(fr.airline?.name ?? ''),
        origin,
        destination,
        originIcao: String(fr.origin.icao_code ?? ''),
        destinationIcao: String(fr.destination.icao_code ?? ''),
      };
    }).catch(() => {
      cache.delete(key); // a network failure should not be remembered as "no route"
      return null;
    });
    cache.set(key, pending);
  }
  return pending;
}
