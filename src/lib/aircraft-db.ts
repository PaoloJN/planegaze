import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

/**
 * Aircraft registry on the server: registration, type, year built and a military flag
 * for about 450,000 airframes, from the Mictronics database (see
 * scripts/build-aircraft-db.py). The feeds only describe an aircraft when their own
 * database knows it, and OpenSky's snapshot never does; this fills those gaps.
 *
 * The file stays one Buffer with an index of line starts (about 13 MB in memory), and a
 * lookup is a binary search over the six-character address each line begins with.
 */

export interface RegistryEntry {
  reg: string;
  type: string;
  year: string;
  mil: boolean;
}

type Db = { text: Buffer; starts: Uint32Array };

const g = globalThis as unknown as { __aircraftDb?: Db | null };

function load(): Db | null {
  if (g.__aircraftDb !== undefined) return g.__aircraftDb;
  try {
    const text = gunzipSync(
      readFileSync(join(process.cwd(), 'public', 'data', 'aircraft-db.csv.gz'))
    );
    let count = 0;
    for (let i = 0; i < text.length; i++) if (text[i] === 10) count++;
    const starts = new Uint32Array(count);
    let n = 0;
    let lineStart = 0;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === 10) {
        starts[n++] = lineStart;
        lineStart = i + 1;
      }
    }
    g.__aircraftDb = { text, starts };
  } catch (error) {
    console.warn('aircraft-db: registry unavailable, aircraft details will be sparser:', error);
    g.__aircraftDb = null;
  }
  return g.__aircraftDb;
}

/** Compares the address at a line start with `hex` (six lowercase characters). */
function compare(text: Buffer, at: number, hex: string): number {
  for (let i = 0; i < 6; i++) {
    const d = text[at + i] - hex.charCodeAt(i);
    if (d !== 0) return d;
  }
  return 0;
}

export function lookupAircraft(hex: string): RegistryEntry | null {
  const db = load();
  if (!db || hex.length !== 6) return null;
  const { text, starts } = db;
  let lo = 0;
  let hi = starts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const c = compare(text, starts[mid], hex);
    if (c === 0) {
      const end = mid + 1 < starts.length ? starts[mid + 1] - 1 : text.length - 1;
      const [, reg = '', type = '', year = '', mil = ''] = text
        .toString('latin1', starts[mid], end)
        .split(';');
      return { reg, type, year, mil: mil === '1' };
    }
    if (c < 0) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}

/**
 * Country of registration from the 24-bit address: ICAO hands each state a block.
 * Names are spelled as OpenSky spells them, which is what flags.ts understands.
 * The list covers the states with most of the world's aircraft, not all of them.
 */
const BLOCKS: [from: number, to: number, country: string][] = [
  [0x008000, 0x00ffff, 'South Africa'],
  [0x010000, 0x017fff, 'Egypt'],
  [0x020000, 0x027fff, 'Morocco'],
  [0x0d0000, 0x0d7fff, 'Mexico'],
  [0x100000, 0x1fffff, 'Russian Federation'],
  [0x300000, 0x33ffff, 'Italy'],
  [0x340000, 0x37ffff, 'Spain'],
  [0x380000, 0x3bffff, 'France'],
  [0x3c0000, 0x3fffff, 'Germany'],
  [0x400000, 0x43ffff, 'United Kingdom'],
  [0x440000, 0x447fff, 'Austria'],
  [0x448000, 0x44ffff, 'Belgium'],
  [0x450000, 0x457fff, 'Bulgaria'],
  [0x458000, 0x45ffff, 'Denmark'],
  [0x460000, 0x467fff, 'Finland'],
  [0x468000, 0x46ffff, 'Greece'],
  [0x470000, 0x477fff, 'Hungary'],
  [0x478000, 0x47ffff, 'Norway'],
  [0x480000, 0x487fff, 'Kingdom of the Netherlands'],
  [0x488000, 0x48ffff, 'Poland'],
  [0x490000, 0x497fff, 'Portugal'],
  [0x498000, 0x49ffff, 'Czech Republic'],
  [0x4a0000, 0x4a7fff, 'Romania'],
  [0x4a8000, 0x4affff, 'Sweden'],
  [0x4b0000, 0x4b7fff, 'Switzerland'],
  [0x4b8000, 0x4bffff, 'Turkey'],
  [0x4ca000, 0x4cafff, 'Ireland'],
  [0x4cc000, 0x4ccfff, 'Iceland'],
  [0x508000, 0x50ffff, 'Ukraine'],
  [0x710000, 0x717fff, 'Saudi Arabia'],
  [0x718000, 0x71ffff, 'Republic of Korea'],
  [0x738000, 0x73ffff, 'Israel'],
  [0x750000, 0x757fff, 'Malaysia'],
  [0x758000, 0x75ffff, 'Philippines'],
  [0x760000, 0x767fff, 'Pakistan'],
  [0x768000, 0x76ffff, 'Singapore'],
  [0x780000, 0x7bffff, 'China'],
  [0x7c0000, 0x7fffff, 'Australia'],
  [0x800000, 0x83ffff, 'India'],
  [0x840000, 0x87ffff, 'Japan'],
  [0x880000, 0x887fff, 'Thailand'],
  [0x888000, 0x88ffff, 'Viet Nam'],
  [0x896000, 0x896fff, 'United Arab Emirates'],
  [0x8a0000, 0x8a7fff, 'Indonesia'],
  [0xa00000, 0xafffff, 'United States'],
  [0xc00000, 0xc3ffff, 'Canada'],
  [0xc80000, 0xc87fff, 'New Zealand'],
  [0xe00000, 0xe3ffff, 'Argentina'],
  [0xe40000, 0xe7ffff, 'Brazil'],
];

export function countryOfHex(hex: string): string {
  const n = parseInt(hex, 16);
  if (Number.isNaN(n)) return '';
  for (const [from, to, country] of BLOCKS) if (n >= from && n <= to) return country;
  return '';
}
