export type Projection = '2d' | '3d';

/** Icon and filter class of an aircraft. */
export type AircraftClass =
  | 'heavy'
  | 'wide'
  | 'narrow'
  | 'regional'
  | 'bizjet'
  | 'turboprop'
  | 'light'
  | 'heli'
  | 'fighter'
  | 'glider'
  | 'balloon'
  | 'ground'
  | 'unknown';

/** One aircraft. Mutated in place by the flight store; never copy these. */
export interface Plane {
  index: number;
  hex: string;
  callsign: string;
  country: string;

  // Last reported state (SI units)
  lat: number;
  lon: number;
  alt: number; // metres
  gs: number; // ground speed, m/s
  track: number; // degrees clockwise from north
  vrate: number; // m/s
  t: number; // epoch seconds of the position report
  ground: boolean;
  squawk: string;

  // Dead-reckoned state, rewritten on every map rebuild
  clat: number;
  clon: number;
  calt: number;
  /** Heading at the dead-reckoned position; differs from `track` on long estimates. */
  ctrack: number;
  /** Out of coverage: the position is a projection of the last report, not a report. */
  estimated: boolean;

  // Enrichment (only known once adsb.fi has seen the aircraft)
  reg?: string;
  type?: string;
  desc?: string;
  operator?: string;
  year?: string;
  category?: string;
  /** Derived from type and category; drives the map icon. */
  cls: AircraftClass;

  mil: boolean;
  emergency: boolean;
  /** Last time any source reported this aircraft (ms). */
  seen: number;
  /** True when the aircraft dropped out of the feeds but is kept because it is selected. */
  lost: boolean;
}

/** Compact row served by /api/flights. */
export type FlightRow = [
  hex: string,
  callsign: string,
  countryIndex: number,
  lat: number,
  lon: number,
  alt: number,
  gs: number,
  track: number,
  vrate: number,
  squawk: string,
  t: number,
  ground: 0 | 1,
  type?: string,
  reg?: string,
  mil?: 0 | 1,
  category?: string,
  /** 1 when the aircraft is out of coverage and its position should be estimated. */
  estimated?: 0 | 1,
  /** Year built, when the registry knows it. */
  year?: string,
];

/** hex, 1 = holding or circling / 2 = went around, airport code for a go-around. */
export type FlightPattern = [hex: string, kind: 1 | 2, code: string];

export interface FlightsPayload {
  time: number; // epoch seconds of the snapshot
  ttl: number; // seconds until the server will have a newer snapshot
  countries: string[];
  ac: FlightRow[];
  /** Aircraft doing something that only shows over time. */
  patterns?: FlightPattern[];
  sweep?: {
    cells: number;
    visited: number;
    tracked: number;
    estimated: number;
    running: boolean;
  };
}

/** Subset of the readsb/adsb.fi aircraft JSON that we use. */
export interface AdsbAircraft {
  hex: string;
  flight?: string;
  r?: string;
  t?: string;
  desc?: string;
  ownOp?: string;
  year?: string;
  dbFlags?: number;
  category?: string;
  alt_baro?: number | 'ground';
  alt_geom?: number;
  gs?: number;
  track?: number;
  true_heading?: number;
  baro_rate?: number;
  geom_rate?: number;
  squawk?: string;
  emergency?: string;
  lat?: number;
  lon?: number;
  seen_pos?: number;
}

export interface AdsbPayload {
  now: number; // epoch ms
  ac: AdsbAircraft[];
}

export interface Airport {
  code: string;
  name: string;
  city: string;
  lat: number;
  lon: number;
}

export interface FlightRoute {
  hex: string;
  callsign: string;
  airline: string;
  origin: Airport;
  destination: Airport;
}

export interface Metar {
  raw: string;
  /** Epoch seconds. */
  observed: number;
  temp: number | null;
  dewpoint: number | null;
  windDir: number | null;
  windKt: number | null;
  gustKt: number | null;
  visibility: string | null;
  pressureHpa: number | null;
  weather: string | null;
  clouds: { cover: string; baseFt: number | null }[];
  /** VFR, MVFR, IFR or LIFR. */
  category: string | null;
}

export interface TafPeriod {
  /** Epoch seconds. */
  from: number;
  to: number;
  /** FM, BECMG, TEMPO or PROB; null for the opening period. */
  change: string | null;
  probability: number | null;
  windDir: number | null;
  windKt: number | null;
  gustKt: number | null;
  visibility: string | null;
  weather: string | null;
  clouds: { cover: string; baseFt: number | null }[];
}

export interface Taf {
  raw: string;
  /** Epoch seconds. */
  issued: number;
  periods: TafPeriod[];
}

export type TrackPoint = [lat: number, lon: number, alt: number];

export interface SkyStats {
  total: number;
  airborne: number;
  ground: number;
  military: number;
  emergencies: string[]; // hex codes
  fastest: string | null;
  highest: string | null;
  updatedAt: number; // ms, last global snapshot
}

export interface GeoPoint {
  lat: number;
  lon: number;
}

export interface PlanePhoto {
  src: string;
  link: string;
  photographer: string;
}
