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

const METERS_PER_DEG = 111_320;

/**
 * The path an aircraft has just flown, newest point first, as [lon, lat] pairs: a straight
 * line when it is flying straight, an arc when it is turning (`turnRate` in degrees per
 * second, positive to the right). Flat-earth maths, which is fine over a few kilometres.
 */
export function arcBehind(
  lat: number,
  lon: number,
  track: number,
  speed: number,
  turnRate: number,
  seconds: number,
  steps: number
): [number, number][] {
  const points: [number, number][] = [[lon, lat]];
  const dt = seconds / steps;
  const perLon = METERS_PER_DEG * Math.max(Math.cos(lat * DEG), 0.01);
  let east = 0;
  let north = 0;
  for (let i = 0; i < steps; i++) {
    // Heading it had halfway through this step, going back in time.
    const heading = (track - turnRate * (i + 0.5) * dt) * DEG;
    east -= speed * dt * Math.sin(heading);
    north -= speed * dt * Math.cos(heading);
    points.push([lon + east / perLon, lat + north / METERS_PER_DEG]);
  }
  return points;
}

/**
 * Rounds the corners of a path. Returns one list of points per original segment, each
 * starting and ending on the original waypoints, so segments can still be styled one by
 * one. Tangents are capped at the shorter neighbouring segment, which keeps sparse
 * waypoints from throwing loops or overshooting.
 */
export function smoothPath(points: [number, number][], subdivisions = 6): [number, number][][] {
  const n = points.length;
  if (n < 2) return [];
  if (n === 2) return [[points[0], points[1]]];

  const length = (i: number) =>
    Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
  /** Unit direction of travel through waypoint i. */
  const direction = (i: number): [number, number] => {
    const a = points[Math.max(i - 1, 0)];
    const b = points[Math.min(i + 1, n - 1)];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return d === 0 ? [0, 0] : [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
  };

  const out: [number, number][][] = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const len = length(i);
    const m0 = Math.min(len, i > 0 ? length(i - 1) : len);
    const m1 = Math.min(len, i < n - 2 ? length(i + 1) : len);
    const d0 = direction(i);
    const d1 = direction(i + 1);
    const segment: [number, number][] = [p0];
    for (let k = 1; k < subdivisions; k++) {
      const t = k / subdivisions;
      const t2 = t * t;
      const t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      segment.push([
        h00 * p0[0] + h10 * m0 * d0[0] + h01 * p1[0] + h11 * m1 * d1[0],
        h00 * p0[1] + h10 * m0 * d0[1] + h01 * p1[1] + h11 * m1 * d1[1],
      ]);
    }
    segment.push(p1);
    out.push(segment);
  }
  return out;
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export function compass(deg: number): string {
  return COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

export const M_TO_FT = 3.28084;
export const MS_TO_KT = 1.943844;
export const MS_TO_KMH = 3.6;
export const MS_TO_FPM = 196.850394;
