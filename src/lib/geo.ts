export const DEG = Math.PI / 180;
const EARTH_RADIUS_M = 6371000;

/**
 * Where you end up after travelling `meters` along a great circle from a point on an
 * initial bearing, and the heading you have when you get there.
 */
export function destination(lat: number, lon: number, bearing: number, meters: number) {
  const d = meters / EARTH_RADIUS_M;
  const th = bearing * DEG;
  const p1 = lat * DEG;
  const sinP2 = Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(th);
  const p2 = Math.asin(Math.min(1, Math.max(-1, sinP2)));
  const l2 =
    lon * DEG +
    Math.atan2(Math.sin(th) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * sinP2);
  const lat2 = p2 / DEG;
  const lon2 = ((l2 / DEG + 540) % 360) - 180;
  // Heading on arrival = reverse of the bearing back to the start.
  const y = Math.sin((lon - lon2) * DEG) * Math.cos(p1);
  const x =
    Math.cos(p2) * Math.sin(p1) - Math.sin(p2) * Math.cos(p1) * Math.cos((lon - lon2) * DEG);
  const heading = (Math.atan2(y, x) / DEG + 540) % 360;
  return { lat: lat2, lon: lon2, heading: meters > 0 ? heading : bearing };
}

/** Great-circle distance in km. */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * DEG;
  const dLon = (lon2 - lon1) * DEG;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(dLon / 2) ** 2;
  return (2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)))) / 1000;
}

/** Initial bearing from point 1 to point 2, degrees clockwise from north. */
export function bearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const y = Math.sin((lon2 - lon1) * DEG) * Math.cos(lat2 * DEG);
  const x =
    Math.cos(lat1 * DEG) * Math.sin(lat2 * DEG) -
    Math.sin(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.cos((lon2 - lon1) * DEG);
  return (Math.atan2(y, x) / DEG + 360) % 360;
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export function compass(deg: number): string {
  return COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

export const M_TO_FT = 3.28084;
export const MS_TO_KT = 1.943844;
export const MS_TO_KMH = 3.6;
export const MS_TO_FPM = 196.850394;
