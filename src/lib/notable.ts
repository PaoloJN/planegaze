import { EMERGENCY_SQUAWKS } from '@/lib/constants';
import { distanceKm, M_TO_FT, MS_TO_KT } from '@/lib/geo';
import { flightStore } from '@/lib/flight-store';
import type { Plane } from '@/types';

/**
 * "Notable right now": things worth a click that a plain list of 12,000 aircraft hides.
 * Everything here is computed from the current snapshot, so it needs no history.
 */

/** Types you rarely see airborne, with the name people know them by. */
export const RARE_TYPES: Record<string, string> = {
  A225: 'Antonov An-225',
  A124: 'Antonov An-124',
  A3ST: 'Airbus Beluga',
  A337: 'Airbus BelugaXL',
  BLCF: 'Boeing Dreamlifter',
  B52: 'B-52 bomber',
  B1: 'B-1 bomber',
  B2: 'B-2 stealth bomber',
  U2: 'U-2 spy plane',
  E3TF: 'E-3 AWACS',
  E3CF: 'E-3 AWACS',
  E6: 'E-6 Mercury',
  R135: 'RC-135 reconnaissance',
  C5M: 'C-5 Galaxy',
  K35R: 'KC-135 tanker',
  E4B: 'E-4B "Doomsday plane"',
  VC25: 'Air Force One (VC-25)',
  A388: 'Airbus A380',
  B748: 'Boeing 747-8',
  B744: 'Boeing 747-400',
  CONC: 'Concorde',
  SLCH: 'Stratolaunch',
  WB57: 'WB-57 research jet',
  GLID: 'Glider',
  BALL: 'Balloon',
};

/** A380s and 747s are rare-ish but there are dozens; cap them so they do not crowd the list. */
const COMMON_RARE = new Set(['A388', 'B748', 'B744', 'K35R', 'C5M']);

export interface NotableItem {
  plane: Plane;
  /** Short reason shown in the row. */
  note: string;
}

export interface NotableGroup {
  key: string;
  title: string;
  items: NotableItem[];
}

const feet = (m: number) => `${(Math.round((m * M_TO_FT) / 100) * 100).toLocaleString()} ft`;

/** Aircraft flying together: within about 1.5 km, the same height and the same heading. */
function formations(planes: Plane[], nowS: number): NotableItem[] {
  const CELL = 0.03; // degrees, a little over the pairing distance
  const grid = new Map<string, Plane[]>();
  const candidates = planes.filter(
    (p) => !p.ground && !p.lost && !p.estimated && p.gs > 50 && nowS - p.t < 90
  );
  for (const p of candidates) {
    const key = `${Math.floor(p.clat / CELL)}:${Math.floor(p.clon / CELL)}`;
    const cell = grid.get(key);
    if (cell) cell.push(p);
    else grid.set(key, [p]);
  }

  const seen = new Set<string>();
  const out: NotableItem[] = [];
  for (const p of candidates) {
    if (seen.has(p.hex)) continue;
    const cx = Math.floor(p.clat / CELL);
    const cy = Math.floor(p.clon / CELL);
    const group: Plane[] = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const q of grid.get(`${cx + dx}:${cy + dy}`) ?? []) {
          if (q === p || seen.has(q.hex)) continue;
          const headingGap = Math.abs(((p.track - q.track + 540) % 360) - 180);
          if (headingGap > 12 || Math.abs(p.calt - q.calt) > 250) continue;
          if (distanceKm(p.clat, p.clon, q.clat, q.clon) > 1.5) continue;
          group.push(q);
        }
      }
    }
    if (group.length === 0) continue;
    seen.add(p.hex);
    for (const q of group) seen.add(q.hex);
    const names = group.map((q) => q.callsign || q.hex.toUpperCase()).slice(0, 2).join(', ');
    out.push({
      plane: p,
      note: `${group.length + 1} together, with ${names}${group.length > 2 ? '…' : ''}`,
    });
  }
  return out.slice(0, 8);
}

export function findNotable(planes: Plane[]): NotableGroup[] {
  const nowS = flightStore.now() / 1000;
  const live = planes.filter((p) => !p.lost && !p.estimated);

  const emergencies: NotableItem[] = live
    .filter((p) => p.emergency)
    .slice(0, 8)
    .map((p) => ({
      plane: p,
      note: p.squawk in EMERGENCY_SQUAWKS ? `${p.squawk}: ${EMERGENCY_SQUAWKS[p.squawk]}` : 'Emergency declared',
    }));

  const rare: NotableItem[] = [];
  let commonRare = 0;
  for (const p of live) {
    if (p.ground || !p.type) continue;
    const name = RARE_TYPES[p.type.toUpperCase()];
    if (!name) continue;
    if (COMMON_RARE.has(p.type.toUpperCase())) {
      if (commonRare >= 4) continue;
      commonRare++;
    }
    rare.push({ plane: p, note: name });
  }
  // Truly unusual ones first.
  rare.sort(
    (a, b) =>
      Number(COMMON_RARE.has(a.plane.type!.toUpperCase())) -
      Number(COMMON_RARE.has(b.plane.type!.toUpperCase()))
  );

  const airborne = live.filter((p) => !p.ground && nowS - p.t < 300);
  const records: NotableItem[] = [];
  const pick = (label: (p: Plane) => string, score: (p: Plane) => number, ok: (p: Plane) => boolean) => {
    let best: Plane | null = null;
    for (const p of airborne) if (ok(p) && (!best || score(p) > score(best))) best = p;
    if (best) records.push({ plane: best, note: label(best) });
  };
  // Bounds drop the occasional garbage report.
  pick((p) => `Highest, ${feet(p.alt)}`, (p) => p.alt, (p) => p.alt < 40000);
  pick((p) => `Fastest, ${Math.round(p.gs * MS_TO_KT)} kt`, (p) => p.gs, (p) => p.gs < 700);
  pick(
    (p) => `Oldest flying, built ${p.year}`,
    (p) => -Number(p.year),
    (p) => Number(p.year) > 1900
  );
  pick(
    (p) => `Slowest in flight, ${Math.round(p.gs * MS_TO_KT)} kt`,
    (p) => -p.gs,
    (p) => p.gs > 5 && p.alt > 300 && p.cls !== 'balloon' && p.cls !== 'heli'
  );

  const holding: NotableItem[] = [];
  const goArounds: NotableItem[] = [];
  for (const [hex, pattern] of flightStore.patterns) {
    const plane = flightStore.get(hex);
    if (!plane || plane.lost || plane.estimated || plane.ground) continue;
    if (pattern.kind === 2) {
      goArounds.push({ plane, note: `Aborted its landing at ${pattern.code}` });
    } else {
      holding.push({ plane, note: `Circling at ${feet(plane.alt)}` });
    }
  }

  // Airliners first: a jet in a hold is news, a trainer doing circuits is Tuesday.
  const size = (item: NotableItem) =>
    ({ heavy: 5, wide: 4, narrow: 3, regional: 2, bizjet: 1 } as Record<string, number>)[item.plane.cls] ?? 0;
  holding.sort((a, b) => size(b) - size(a));
  goArounds.sort((a, b) => size(b) - size(a));

  return [
    { key: 'emergency', title: 'Squawking an emergency', items: emergencies },
    { key: 'goaround', title: 'Went around instead of landing', items: goArounds.slice(0, 8) },
    { key: 'holding', title: 'Holding or circling', items: holding.slice(0, 12) },
    { key: 'rare', title: 'Rare aircraft in the air', items: rare.slice(0, 10) },
    { key: 'formation', title: 'Flying in formation', items: formations(live, nowS) },
    { key: 'records', title: 'Records right now', items: records },
  ].filter((group) => group.items.length > 0);
}
