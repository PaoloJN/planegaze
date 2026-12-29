import { setTypeLayouts } from '@/lib/aircraft';

/**
 * Airlines and aircraft types by their ICAO codes, from the Mictronics database
 * (public/data/operators.json and types.json, built by scripts/build-aircraft-db.py).
 * Loaded once, a few seconds after the map is up; until then lookups return nothing.
 */

export interface Airline {
  /** Three-letter ICAO code, the start of an airline callsign. */
  code: string;
  name: string;
  country: string;
  /** What controllers say on the radio, e.g. "Speedbird" for BAW. */
  radio: string;
}

type OperatorRow = [name: string, country: string, radio: string];
type TypeRow = [description: string, layout: string, wake: string];

let operators: Record<string, OperatorRow> | null = null;
let types: Record<string, TypeRow> | null = null;
let loading: Promise<void> | null = null;

export function loadRegistry(): Promise<void> {
  loading ??= Promise.all([
    fetch('/data/operators.json').then((r) => (r.ok ? r.json() : Promise.reject(r.status))),
    fetch('/data/types.json').then((r) => (r.ok ? r.json() : Promise.reject(r.status))),
  ])
    .then(([ops, ty]: [Record<string, OperatorRow>, Record<string, TypeRow>]) => {
      operators = ops;
      types = ty;
      setTypeLayouts(ty);
    })
    .catch((error) => {
      loading = null;
      throw new Error(`registry: ${error}`);
    });
  return loading;
}

/** Airline flights fly under a three-letter code followed by the flight number. */
const AIRLINE_CALLSIGN = /^([A-Z]{3})(\d[0-9A-Z]{0,4})$/;

export function airlineOf(callsign: string | undefined): (Airline & { flight: string }) | null {
  const m = callsign && operators && AIRLINE_CALLSIGN.exec(callsign);
  if (!m) return null;
  const row = operators![m[1]];
  if (!row) return null;
  return { code: m[1], name: row[0], country: row[1], radio: row[2], flight: m[2] };
}

/** "Boeing 737-800" for B738. */
export function typeName(type: string | undefined): string | undefined {
  return (type && types?.[type.toUpperCase()]?.[0]) || undefined;
}

/** Airline name for a three-letter code, or the code itself while the list is loading. */
export function airlineName(code: string): string {
  return operators?.[code]?.[0] ?? code;
}
