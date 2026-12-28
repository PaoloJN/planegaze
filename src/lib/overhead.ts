import { bearingDeg, DEG, distanceKm } from '@/lib/geo';
import type { GeoPoint, Plane } from '@/types';

export interface OverheadItem {
  plane: Plane;
  /** Compass bearing to look along, degrees. */
  bearing: number;
  /** Angle above the horizon, degrees. */
  elevation: number;
  /** Distance along the ground, km. */
  km: number;
}

export const OVERHEAD_RANGE_KM = 60;
/** Below this an aircraft is behind trees and rooftops for most people. */
const MIN_ELEVATION = 8;

/** Aircraft you could see by looking up from `here`, highest in the sky first. */
export function findOverhead(planes: Plane[], here: GeoPoint, nowS: number): OverheadItem[] {
  const out: OverheadItem[] = [];
  const latSpan = OVERHEAD_RANGE_KM / 111;
  for (const plane of planes) {
    if (plane.ground || plane.lost || plane.estimated || nowS - plane.t > 300) continue;
    if (Math.abs(plane.clat - here.lat) > latSpan) continue;
    const km = distanceKm(here.lat, here.lon, plane.clat, plane.clon);
    if (km > OVERHEAD_RANGE_KM) continue;
    const elevation = Math.atan2(plane.calt / 1000, Math.max(km, 0.05)) / DEG;
    if (elevation < MIN_ELEVATION) continue;
    out.push({
      plane,
      km,
      elevation,
      bearing: bearingDeg(here.lat, here.lon, plane.clat, plane.clon),
    });
  }
  return out.sort((a, b) => b.elevation - a.elevation);
}
