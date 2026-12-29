/**
 * Town and city search, from Open-Meteo's geocoding service (free, no key, called from
 * the browser, GeoNames data). Each keystroke would be a request, so callers debounce,
 * and text that looks like a callsign or registration is never sent at all.
 */

export interface Place {
  id: number;
  name: string;
  /** "Bavaria, Germany" */
  region: string;
  lat: number;
  lon: number;
  /** How close to fly in: countries and big cities get a wider view than villages. */
  zoom: number;
}

interface Result {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  country?: string;
  admin1?: string;
  feature_code?: string;
  population?: number;
}

/** Letters, spaces and the punctuation place names use. Callsigns and registrations have digits. */
export function looksLikePlace(query: string): boolean {
  return /^[\p{L}][\p{L} .'’-]{2,}$/u.test(query.trim());
}

export function zoomFor(featureCode: string | undefined, population: number | undefined): number {
  if (featureCode?.startsWith('PCL')) return 4.5; // a country
  if (featureCode?.startsWith('ADM')) return 6.5; // a state or region
  if ((population ?? 0) > 2_000_000) return 8.5;
  if ((population ?? 0) > 200_000) return 9.5;
  return 10.5;
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/**
 * The service also matches nicknames and codes ("fdk" finds Frederick, because that is
 * its airport's code) and lists airports as places. Both read as wrong answers next to
 * our own airport results, so a place is kept only when its name contains what was typed
 * and it is not an airport.
 */
export function isPlaceMatch(
  query: string,
  name: string,
  featureCode: string | undefined
): boolean {
  return featureCode !== 'AIRP' && plain(name).includes(plain(query.trim()));
}

const cache = new Map<string, Place[]>();

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  const q = query.trim().toLowerCase();
  if (!looksLikePlace(q)) return [];
  const hit = cache.get(q);
  if (hit) return hit;

  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name', q);
  url.searchParams.set('count', '8');
  url.searchParams.set('language', 'en');
  url.searchParams.set('format', 'json');
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`places: HTTP ${res.status}`);
  const results = ((await res.json()).results ?? []) as Result[];
  const places = results
    .filter((r) => isPlaceMatch(q, r.name, r.feature_code))
    .map((r) => ({
      id: r.id,
      name: r.name,
      region: [r.admin1 !== r.name ? r.admin1 : undefined, r.country].filter(Boolean).join(', '),
      lat: r.latitude,
      lon: r.longitude,
      zoom: zoomFor(r.feature_code, r.population),
    }))
    .slice(0, 4);
  if (cache.size > 200) cache.clear();
  cache.set(q, places);
  return places;
}
