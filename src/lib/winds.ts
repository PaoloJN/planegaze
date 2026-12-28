/**
 * Winds aloft from Open-Meteo (free, no key, allows browser requests). Each location
 * in a request counts against their fair-use limit, so everything is snapped to a
 * coarse lattice and cached.
 */

export interface Wind {
  lat: number;
  lon: number;
  /** Speed in knots. */
  kt: number;
  /** Direction the wind comes from, degrees. */
  from: number;
}

/** Pressure levels Open-Meteo serves, with the height each sits at in a standard atmosphere (m). */
const LEVELS: [hPa: number, meters: number][] = [
  [1000, 110],
  [925, 760],
  [850, 1460],
  [700, 3010],
  [600, 4200],
  [500, 5570],
  [400, 7180],
  [300, 9160],
  [250, 10360],
  [200, 11780],
  [150, 13500],
];

/** The level airliners cruise at, about 34,000 ft. */
export const CRUISE_LEVEL = 250;

export function levelFor(altM: number): number {
  let best = LEVELS[0];
  for (const level of LEVELS) {
    if (Math.abs(level[1] - altM) < Math.abs(best[1] - altM)) best = level;
  }
  return best[0];
}

const TTL_MS = 30 * 60_000;
const cache = new Map<string, { at: number; wind: Wind }>();
const MAX_POINTS = 330;

async function load(points: [number, number][], level: number): Promise<void> {
  if (points.length === 0) return;
  const url =
    'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${points.map((p) => p[0]).join(',')}` +
    `&longitude=${points.map((p) => p[1]).join(',')}` +
    `&current=wind_speed_${level}hPa,wind_direction_${level}hPa&wind_speed_unit=kn`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`winds: HTTP ${res.status}`);
  const body = await res.json();
  const list = Array.isArray(body) ? body : [body];
  list.forEach((entry, i) => {
    const kt = entry?.current?.[`wind_speed_${level}hPa`];
    const from = entry?.current?.[`wind_direction_${level}hPa`];
    if (typeof kt !== 'number' || typeof from !== 'number') return;
    const [lat, lon] = points[i];
    cache.set(`${level}:${lat}:${lon}`, { at: Date.now(), wind: { lat, lon, kt, from } });
  });
}

/** Winds on a lattice covering the box, at the given pressure level. */
export async function windGrid(
  south: number,
  north: number,
  west: number,
  east: number,
  level = CRUISE_LEVEL
): Promise<Wind[]> {
  south = Math.max(south, -80);
  north = Math.min(north, 80);
  if (east - west > 360) {
    west = -180;
    east = 180;
  }
  // The coarsest step from a fixed set that keeps the request small; fixed steps
  // mean panning reuses most of what is cached.
  let step = 20;
  for (const candidate of [1, 2.5, 5, 10, 20]) {
    const count =
      (Math.floor((north - south) / candidate) + 1) * (Math.floor((east - west) / candidate) + 1);
    if (count <= MAX_POINTS) {
      step = candidate;
      break;
    }
  }

  const wanted: [number, number][] = [];
  for (let lat = Math.ceil(south / step) * step; lat <= north; lat += step) {
    for (let lon = Math.ceil(west / step) * step; lon <= east; lon += step) {
      const wrapped = ((((lon + 180) % 360) + 360) % 360) - 180;
      if (wanted.length < MAX_POINTS) wanted.push([lat, wrapped]);
    }
  }

  const now = Date.now();
  const missing = wanted.filter(([lat, lon]) => {
    const hit = cache.get(`${level}:${lat}:${lon}`);
    return !hit || now - hit.at > TTL_MS;
  });
  await load(missing, level);

  const out: Wind[] = [];
  for (const [lat, lon] of wanted) {
    const hit = cache.get(`${level}:${lat}:${lon}`);
    if (hit) out.push(hit.wind);
  }
  return out;
}

/** The wind where an aircraft is, at the level nearest its height. Positions snap to half a degree. */
export async function windAt(lat: number, lon: number, altM: number): Promise<Wind | null> {
  const level = levelFor(altM);
  const slat = Math.round(lat * 2) / 2;
  const slon = Math.round(lon * 2) / 2;
  const key = `${level}:${slat}:${slon}`;
  const hit = cache.get(key);
  if (!hit || Date.now() - hit.at > TTL_MS) await load([[slat, slon]], level);
  return cache.get(key)?.wind ?? null;
}

/** Knots of wind along the aircraft's track: positive pushes it along, negative holds it back. */
export function tailwind(wind: Wind, track: number): number {
  const towards = wind.from + 180;
  return wind.kt * Math.cos(((towards - track) * Math.PI) / 180);
}
