import type { AircraftClass } from '@/types';

/**
 * Aircraft classes, their map icons and how an ICAO type code or ADS-B emitter
 * category maps onto them. Icons are original silhouettes drawn in a 64x64 box,
 * nose up, and rasterised once at startup in every colour the map needs.
 */

export const CLASS_LABEL: Record<AircraftClass, string> = {
  heavy: 'Four-engine heavy',
  wide: 'Widebody jet',
  narrow: 'Narrowbody jet',
  regional: 'Regional jet',
  bizjet: 'Business jet',
  turboprop: 'Turboprop',
  light: 'Light aircraft',
  heli: 'Helicopter',
  fighter: 'Military jet',
  glider: 'Glider',
  balloon: 'Balloon',
  ground: 'Ground vehicle',
  unknown: 'Unknown',
};

/** Filter groups shown in the layers menu. */
export const FILTER_GROUPS = {
  airliners: { label: 'Airliners', classes: ['heavy', 'wide', 'narrow', 'regional'] },
  business: { label: 'Business jets', classes: ['bizjet'] },
  props: { label: 'Props and light aircraft', classes: ['turboprop', 'light'] },
  helicopters: { label: 'Helicopters', classes: ['heli'] },
  other: { label: 'Gliders, balloons, vehicles', classes: ['glider', 'balloon', 'ground'] },
  // Aircraft we have no type for; hiding props should not hide these too.
  unknown: { label: 'Unknown type', classes: ['unknown'] },
} as const satisfies Record<string, { label: string; classes: readonly AircraftClass[] }>;

export type FilterGroup = keyof typeof FILTER_GROUPS;

export const GROUP_OF = Object.fromEntries(
  Object.entries(FILTER_GROUPS).flatMap(([group, { classes }]) =>
    classes.map((cls) => [cls, group])
  )
) as Record<AircraftClass, FilterGroup>;

// Ordered: the first matching rule wins.
const TYPE_RULES: [RegExp, AircraftClass][] = [
  [/^(A38\d|B74\w|A34\d|A124|A225|C5M?|C17|IL76|IL96|B52|E3\w\w|E6|K35\w|R135|VC10|C141)$/, 'heavy'],
  [/^(B77\w|B78\w|A33\w|A35\w|A30\w|A310|B76\w|MD11|DC10|L101|IL86|A3ST|BLCF|KC10|K46\w?|A332|MRTT)$/, 'wide'],
  [/^(B73\w|B3\wM|A31\w|A32\w|A2\dN|B75\w|B72\w|B712|MD8\d|MD9\d|BCS\d|A22\d|C919|T204|T154|SU95|E19\w|E29\w|P8|E7|C40)$/, 'narrow'],
  [/^(CRJ\w|E1[34]\w|E17\w|E75\w|E45X|F70|F100|RJ\d\d|B46\d|AR8|A148|A158|CL60|J328|AJ27)$/, 'regional'],
  [/^(F1[5-8]\w?|F22|F35|FA18|EUFI|RFAL|TOR|GR4|A10|HAWK|T38|T45|L39|M346|MIR\w|SU\d\d|MG\d\d|JAS39|F4|AV8\w|EA18|T6|TEX2|PC21|PC9|PC7|U2|B1|B2)$/, 'fighter'],
  [/^(H\d\d\w?|EC\d\d|AS\d\w|A1[0-9]\d|B06\w?|B4[0-9]\d|B212|B412|R22|R44|R66|S76|S92|S61|S70|UH\d\w?|AH\d\w?|CH\d\w?|MH\d\w?|NH90|EH10|AW\w+|MI\d\w?|KA\d\w?|LYNX|PUMA|GAZL|BK17|MD\d\d|EXPL|V22|B505|G2CA|CABR|EN\d\w)$/, 'heli'],
  [/^(GLF\w|G\d\d\d|GA\dC|GL\dT|GLEX|CL30|CL35|C25\w|C5\d\d|C6\d\w|C68A|C700|C750|F2TH|F900|FA\d\w|LJ\d\d|E50P|E55P|E545|E550|PC24|H25\w|HA4T|BE40|PRM1|HDJT|SF50|EA50|ASTR|G150|G280|WW24|FA7X|FA8X|GALX)$/, 'bizjet'],
  [/^(AT\d\w|DH8\w|DHC\d|B190|BE\d\d\w?|B350|BE9L|PC12|PC6T|C208|SF34|SB20|TBM\w|C130|C30J|A400|C295|CN35|AN\d\d|L410|JS\d\d|D228|D328|E110|E120|F27|F50|P180|PAY\d|SW\d|M28|P3|P8A|C2|E2|DHC6|KODI|PA46|P46T|M600|MU2|C441|C425|TRIS|BN2\w)$/, 'turboprop'],
  [/^(GLID|ASK\d+|DG\d+|LS\d|DUOD|VENT|ARCU|DISC|NIMB|JANU|PIK2|S10\w?|TAUR)$/, 'glider'],
  [/^(BALL|SHIP)$/, 'balloon'],
];

const CATEGORY_CLASS: Record<string, AircraftClass> = {
  A1: 'light',
  A2: 'bizjet',
  A3: 'narrow',
  A4: 'narrow',
  A5: 'wide',
  A6: 'fighter',
  A7: 'heli',
  B1: 'glider',
  B2: 'balloon',
  B4: 'light',
  B6: 'light',
  C1: 'ground',
  C2: 'ground',
};

const cache = new Map<string, AircraftClass>();

/** ICAO type code -> [description, layout, wake], once registry.ts has loaded it. */
let layouts: Record<string, [string, string, string]> | null = null;

export function setTypeLayouts(table: Record<string, [string, string, string]> | null) {
  layouts = table;
  cache.clear();
}

/**
 * A class from ICAO's own description of a type: "L2J" is a landplane with two jets,
 * "H1T" a single-turbine helicopter, and the wake category separates big from small.
 * Covers the couple of thousand types the hand-written rules above do not name.
 */
function fromLayout(code: string): AircraftClass | undefined {
  const row = layouts?.[code];
  if (!row) return undefined;
  const [, layout, wake] = row;
  const kind = layout[0];
  const engines = layout[1];
  const power = layout[2];
  if (kind === 'H' || kind === 'G' || kind === 'T') return 'heli';
  if (power === 'J') {
    if (wake === 'J' || (wake === 'H' && engines === '4')) return 'heavy';
    if (wake === 'H') return 'wide';
    return wake === 'M' ? 'narrow' : 'bizjet';
  }
  if (power === 'T') return 'turboprop';
  if (power === 'P' || power === 'E') return 'light';
  return undefined;
}

export function classify(type: string | undefined, category: string | undefined): AircraftClass {
  const key = `${type ?? ''}|${category ?? ''}`;
  const hit = cache.get(key);
  if (hit) return hit;

  let cls: AircraftClass | undefined;
  if (type) {
    const code = type.toUpperCase();
    cls = TYPE_RULES.find(([rule]) => rule.test(code))?.[1];
  }
  if (type) cls ??= fromLayout(type.toUpperCase());
  // The category is broadcast by the aircraft itself, so it is a decent fallback.
  cls ??= (category && CATEGORY_CLASS[category]) || (type ? 'light' : 'unknown');

  cache.set(key, cls);
  return cls;
}

// ---- Icons ---------------------------------------------------------------------

type IconDef = { size: number; path: string; rotates: boolean };

const fuselage = (w: number, nose: number, tail: number) =>
  `M32 ${nose} C${32 + w * 0.7} ${nose} ${32 + w} ${nose + 5} ${32 + w} ${nose + 11} L${32 + w} ${tail - 4} L32 ${tail} L${32 - w} ${tail - 4} L${32 - w} ${nose + 11} C${32 - w} ${nose + 5} ${32 - w * 0.7} ${nose} 32 ${nose} Z`;

const engine = (x: number, y: number, w = 3.6, h = 8) =>
  `M${x - w / 2} ${y} h${w} v${h} h${-w} Z`;

/** `size` is the on-screen size in CSS pixels at zoom scale 1. */
export const ICONS: Record<AircraftClass, IconDef> = {
  narrow: {
    size: 26,
    rotates: true,
    path: [
      fuselage(3.4, 3, 60),
      'M29 25 L5 41 L5 45 L29 37 Z M35 25 L59 41 L59 45 L35 37 Z',
      'M30 50 L20 57 L20 60 L31 57 Z M34 50 L44 57 L44 60 L33 57 Z',
      engine(18.5, 27),
      engine(45.5, 27),
    ].join(' '),
  },
  wide: {
    size: 31,
    rotates: true,
    path: [
      fuselage(4.4, 2, 61),
      'M28 23 L2 42 L2 46.5 L28 37 Z M36 23 L62 42 L62 46.5 L36 37 Z',
      'M29 50 L17 58 L17 61.5 L30.5 58 Z M35 50 L47 58 L47 61.5 L33.5 58 Z',
      engine(17, 26, 4.6, 9.5),
      engine(47, 26, 4.6, 9.5),
    ].join(' '),
  },
  heavy: {
    size: 35,
    rotates: true,
    path: [
      fuselage(4.8, 2, 62),
      'M28 22 L1 43 L1 47.5 L28 37 Z M36 22 L63 43 L63 47.5 L36 37 Z',
      'M29 50 L16 59 L16 62 L30.5 58.5 Z M35 50 L48 59 L48 62 L33.5 58.5 Z',
      engine(20, 24, 4, 9),
      engine(44, 24, 4, 9),
      engine(10.5, 31, 4, 9),
      engine(53.5, 31, 4, 9),
    ].join(' '),
  },
  regional: {
    size: 22,
    rotates: true,
    path: [
      fuselage(3, 4, 60),
      'M29.5 27 L8 40 L8 43.5 L29.5 37 Z M34.5 27 L56 40 L56 43.5 L34.5 37 Z',
      'M30 52 L21 57.5 L21 60 L31 58 Z M34 52 L43 57.5 L43 60 L33 58 Z',
      engine(26.5, 43, 3.4, 8),
      engine(37.5, 43, 3.4, 8),
    ].join(' '),
  },
  bizjet: {
    size: 20,
    rotates: true,
    path: [
      fuselage(2.8, 5, 59),
      'M29.5 28 L9 42 L9 45 L29.5 38 Z M34.5 28 L55 42 L55 45 L34.5 38 Z',
      'M31 54 L20 56 L20 59 L32 59 Z M33 54 L44 56 L44 59 L32 59 Z',
      engine(26.5, 42, 3.6, 8.5),
      engine(37.5, 42, 3.6, 8.5),
    ].join(' '),
  },
  turboprop: {
    size: 22,
    rotates: true,
    path: [
      fuselage(3.2, 5, 60),
      'M29 24 L4 27 L4 32 L29 33 Z M35 24 L60 27 L60 32 L35 33 Z',
      'M30 51 L20 54 L20 58 L31 58 Z M34 51 L44 54 L44 58 L33 58 Z',
      engine(18, 18, 4, 13),
      engine(46, 18, 4, 13),
      'M12 17 h12 v1.8 h-12 Z M40 17 h12 v1.8 h-12 Z',
    ].join(' '),
  },
  light: {
    size: 17,
    rotates: true,
    path: [
      fuselage(3.4, 9, 58),
      'M29 20 L3 21.5 L3 28.5 L29 30 Z M35 20 L61 21.5 L61 28.5 L35 30 Z',
      'M30 49 L19 51 L19 56.5 L31 56 Z M34 49 L45 51 L45 56.5 L33 56 Z',
      'M24 8 h16 v2.2 h-16 Z',
    ].join(' '),
  },
  heli: {
    size: 22,
    rotates: true,
    path: [
      'M32 12 C38 12 41 17 41 25 C41 33 37 38 32 38 C27 38 23 33 23 25 C23 17 26 12 32 12 Z',
      'M30.4 36 L33.6 36 L33.2 58 L30.8 58 Z',
      'M25 54 h14 v3 h-14 Z',
      // Rotor: two blades crossing over the cabin.
      'M8 3.5 L10.5 1 L56 46.5 L53.5 49 Z M53.5 1 L56 3.5 L10.5 49 L8 46.5 Z',
    ].join(' '),
  },
  fighter: {
    size: 20,
    rotates: true,
    path: [
      'M32 2 L35 16 L37 30 L57 47 L57 51 L37 47 L36 54 L43 59 L43 62 L32 60 L21 62 L21 59 L28 54 L27 47 L7 51 L7 47 L27 30 L29 16 Z',
    ].join(' '),
  },
  glider: {
    size: 22,
    rotates: true,
    path: [
      fuselage(2.2, 8, 60),
      'M30 22 L1 24 L1 27.5 L30 28.5 Z M34 22 L63 24 L63 27.5 L34 28.5 Z',
      'M31 53 L22 54.5 L22 57.5 L32 57.5 Z M33 53 L42 54.5 L42 57.5 L32 57.5 Z',
    ].join(' '),
  },
  balloon: {
    size: 18,
    rotates: false,
    path: [
      'M32 4 C45 4 53 13 53 24 C53 35 42 43 36.5 50 L27.5 50 C22 43 11 35 11 24 C11 13 19 4 32 4 Z',
      'M27 53 h10 v8 h-10 Z',
    ].join(' '),
  },
  ground: {
    size: 10,
    rotates: true,
    path: 'M20 10 h24 a6 6 0 0 1 6 6 v32 a6 6 0 0 1 -6 6 h-24 a6 6 0 0 1 -6 -6 v-32 a6 6 0 0 1 6 -6 Z',
  },
  unknown: {
    size: 20,
    rotates: true,
    path: [
      fuselage(3.2, 5, 60),
      'M29 26 L7 40 L7 44 L29 37 Z M35 26 L57 40 L57 44 L35 37 Z',
      'M30 51 L21 57 L21 60 L31 57.5 Z M34 51 L43 57 L43 60 L33 57.5 Z',
    ].join(' '),
  },
};

/** Colour keys an icon is rasterised in. `a0`..`a7` are the altitude ramp. */
export const ICON_COLORS: Record<string, string> = {
  def: '#ffc52e',
  gnd: '#8b929c',
  old: '#5d636c',
  est: 'rgba(176, 182, 192, 0.5)',
  mil: '#5ec8ff',
  emg: '#ff3b30',
  hov: '#ffffff',
  sel: '#3dff7a',
  a0: '#f5922b',
  a1: '#ee4b2b',
  a2: '#a855f7',
  a3: '#4f6ff0',
  a4: '#22a8f5',
  a5: '#e83fd2',
  a6: '#34d07a',
  a7: '#a3e86b',
};

export const ALTITUDE_STEPS_FT = [0, 2000, 6000, 10000, 20000, 30000, 36000, 45000];

/** Altitude in metres → ramp key. */
export function altitudeColorKey(altM: number): string {
  const ft = altM * 3.28084;
  let i = 0;
  while (i < ALTITUDE_STEPS_FT.length - 1 && ft >= ALTITUDE_STEPS_FT[i + 1]) i++;
  return `a${i}`;
}

export const iconName = (cls: AircraftClass, color: string) => `ac-${cls}-${color}`;

const RASTER_SCALE = 2;

/** Draw one icon: dark outline first, then the fill, so it reads on any map colour. */
export function rasterizeIcon(cls: AircraftClass, color: string): ImageData {
  const def = ICONS[cls];
  const px = Math.round(def.size * RASTER_SCALE) + 6;
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d')!;
  const k = (px - 6) / 64;
  ctx.translate(3, 3);
  ctx.scale(k, k);

  const path = new Path2D(def.path);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(12, 12, 14, 0.95)';
  ctx.lineWidth = 3.2 / k;
  ctx.stroke(path);
  ctx.fillStyle = color;
  ctx.fill(path);

  return ctx.getImageData(0, 0, px, px);
}

export const ICON_PIXEL_RATIO = RASTER_SCALE;
