import { M_TO_FT, MS_TO_FPM, MS_TO_KMH, MS_TO_KT } from '@/lib/geo';

/** Aviation units (ft, kt, ft/min) or metric (m, km/h, m/s). */
export type Units = 'aviation' | 'metric';

export const altUnit = (u: Units) => (u === 'metric' ? 'm' : 'ft');
export const speedUnit = (u: Units) => (u === 'metric' ? 'km/h' : 'kt');

/** Altitude from metres, rounded the way altimeters report it. */
export function altValue(m: number, u: Units): number {
  return u === 'metric' ? Math.round(m / 5) * 5 : Math.round((m * M_TO_FT) / 25) * 25;
}

export function speedValue(ms: number, u: Units): number {
  return Math.round(ms * (u === 'metric' ? MS_TO_KMH : MS_TO_KT));
}

export const fmtAlt = (m: number, u: Units) => `${altValue(m, u).toLocaleString()} ${altUnit(u)}`;
export const fmtSpeed = (ms: number, u: Units) => `${speedValue(ms, u)} ${speedUnit(u)}`;

export function fmtVrate(ms: number, u: Units): string {
  if (u === 'metric') return `${ms.toFixed(1)} m/s`;
  return `${(Math.round((ms * MS_TO_FPM) / 50) * 50).toLocaleString()} ft/min`;
}
