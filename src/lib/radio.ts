import type { AirportInfo } from '@/lib/airports';
import { distanceKm } from '@/lib/geo';

/** LiveATC has no API and forbids playing its streams elsewhere, so we open its own page. */
export function radioUrl(icao: string): string {
  return `https://www.liveatc.net/search/?icao=${encodeURIComponent(icao)}`;
}

/** Opens the airport's radio in a small window beside the map. False if the browser blocked it. */
export function openRadio(icao: string): boolean {
  const left = window.screenX + window.outerWidth - 500;
  const opened = window.open(
    radioUrl(icao),
    'planegaze-radio',
    `popup,width=480,height=640,left=${left},top=${window.screenY + 90}`
  );
  return Boolean(opened);
}

const RADIO_RANGE_KM = 60;
const RADIO_MAX_ALT_M = 4500;

/**
 * The airport an aircraft is most likely talking to: the nearest one within
 * range while it is low. Cruising aircraft talk to area centres, not airports.
 */
export function radioAirport(
  airports: AirportInfo[],
  lat: number,
  lon: number,
  altM: number,
  ground: boolean
): AirportInfo | undefined {
  if (!ground && altM > RADIO_MAX_ALT_M) return undefined;
  let best: AirportInfo | undefined;
  let bestKm = ground ? 8 : RADIO_RANGE_KM;
  for (const airport of airports) {
    if (Math.abs(airport.lat - lat) > 0.6) continue;
    const km = distanceKm(lat, lon, airport.lat, airport.lon);
    if (km < bestKm) {
      best = airport;
      bestKm = km;
    }
  }
  return best;
}
