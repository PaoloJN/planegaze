import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface ServerAirport {
  iata: string;
  icao: string;
  name: string;
  city: string;
  /** ISO 3166 alpha-2. */
  country: string;
  large: boolean;
}

type Row = [string, string, string, string, string, number, number, number, 'L' | 'M' | 'S'];

let byCode: Map<string, ServerAirport> | null = null;

/** The same airport list the browser loads, read from disk once for page titles and the sitemap. */
export function serverAirports(): Map<string, ServerAirport> {
  if (byCode) return byCode;
  const map = new Map<string, ServerAirport>();
  try {
    const rows = JSON.parse(
      readFileSync(join(process.cwd(), 'public', 'data', 'airports.json'), 'utf8')
    ) as Row[];
    for (const [iata, icao, name, city, country, , , , size] of rows) {
      map.set(iata, { iata, icao, name, city, country, large: size === 'L' });
    }
  } catch (error) {
    console.warn('airports: list unavailable on the server:', error);
  }
  byCode = map;
  return map;
}
