import { useEffect, useState } from 'react';

/** Row format of public/data/airports.json (built by scripts/build-airports.py). */
type AirportRow = [
  iata: string,
  icao: string,
  name: string,
  city: string,
  country: string,
  lat: number,
  lon: number,
  elevationFt: number,
  size: 'L' | 'M' | 'S',
];

export interface AirportInfo {
  iata: string;
  icao: string;
  name: string;
  city: string;
  /** ISO 3166 alpha-2. */
  country: string;
  lat: number;
  lon: number;
  elevationFt: number;
  large: boolean;
  /** A small field: general aviation, little or no airline service. */
  small: boolean;
}

export const airportsByCode = new Map<string, AirportInfo>();
let list: AirportInfo[] = [];
let loading: Promise<AirportInfo[]> | null = null;

/** Fetched once, on first use. Every airport with an IATA code that is not closed (about 8,800). */
export function loadAirports(): Promise<AirportInfo[]> {
  loading ??= fetch('/data/airports.json')
    .then((res) => {
      if (!res.ok) throw new Error(`airports: HTTP ${res.status}`);
      return res.json() as Promise<AirportRow[]>;
    })
    .then((rows) => {
      list = rows.map(([iata, icao, name, city, country, lat, lon, elevationFt, size]) => ({
        iata,
        icao,
        name,
        city,
        country,
        lat,
        lon,
        elevationFt,
        large: size === 'L',
        small: size === 'S',
      }));
      for (const airport of list) airportsByCode.set(airport.iata, airport);
      return list;
    })
    .catch((error) => {
      loading = null; // let the next caller retry
      throw error;
    });
  return loading;
}

export function useAirports(): AirportInfo[] {
  const [airports, setAirports] = useState<AirportInfo[]>(list);
  useEffect(() => {
    let alive = true;
    loadAirports()
      .then((loaded) => alive && setAirports(loaded))
      .catch((error) => console.warn(error));
    return () => {
      alive = false;
    };
  }, []);
  return airports;
}

/** Best matches first: exact code, then code prefix, then city or name. Large airports win ties. */
export function searchAirports(airports: AirportInfo[], query: string, limit: number): AirportInfo[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const scored: { airport: AirportInfo; score: number }[] = [];
  for (const airport of airports) {
    const iata = airport.iata.toLowerCase();
    const icao = airport.icao.toLowerCase();
    const city = airport.city.toLowerCase();
    let score = 0;
    if (iata === q || icao === q) score = 100;
    else if (city === q) score = 80;
    else if (iata.startsWith(q) || icao.startsWith(q)) score = 60;
    else if (city.startsWith(q)) score = 50;
    else if (airport.name.toLowerCase().includes(q) || city.includes(q)) score = 20;
    if (score) scored.push({ airport, score: score + (airport.large ? 5 : airport.small ? -3 : 0) });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.airport);
}

// ---- Runways -------------------------------------------------------------------

type RunwayRow = [
  low: string,
  high: string,
  lengthFt: number,
  lowLat: number,
  lowLon: number,
  highLat: number,
  highLon: number,
  lowHeading: number | null,
];

export interface Runway {
  /** Names of the two ends, e.g. "04L" and "22R". Landing on an end means flying its heading. */
  low: string;
  high: string;
  lengthFt: number;
  lowEnd: [lat: number, lon: number];
  highEnd: [lat: number, lon: number];
  /** True heading when landing on the low end; the high end is the reverse. */
  heading: number;
}

export const runwaysByCode = new Map<string, Runway[]>();
let runwaysLoading: Promise<Map<string, Runway[]>> | null = null;

/** Runways for the same airports, fetched once on first use (about 370 kB). */
export function loadRunways(): Promise<Map<string, Runway[]>> {
  runwaysLoading ??= fetch('/data/runways.json')
    .then((res) => {
      if (!res.ok) throw new Error(`runways: HTTP ${res.status}`);
      return res.json() as Promise<Record<string, RunwayRow[]>>;
    })
    .then((data) => {
      for (const [code, rows] of Object.entries(data)) {
        runwaysByCode.set(
          code,
          rows.map(([low, high, lengthFt, lowLat, lowLon, highLat, highLon, lowHeading]) => {
            // Fall back to the heading implied by the two ends, or by the runway number.
            const dLon = (highLon - lowLon) * Math.cos((lowLat * Math.PI) / 180);
            const implied = ((Math.atan2(dLon, highLat - lowLat) * 180) / Math.PI + 360) % 360;
            return {
              low,
              high,
              lengthFt,
              lowEnd: [lowLat, lowLon],
              highEnd: [highLat, highLon],
              heading: lowHeading ?? implied,
            };
          })
        );
      }
      return runwaysByCode;
    })
    .catch((error) => {
      runwaysLoading = null;
      throw error;
    });
  return runwaysLoading;
}

export function useRunways(code: string | undefined): Runway[] {
  const [, setLoaded] = useState(runwaysByCode.size > 0);
  useEffect(() => {
    let alive = true;
    loadRunways()
      .then(() => alive && setLoaded(true))
      .catch((error) => console.warn(error));
    return () => {
      alive = false;
    };
  }, []);
  return (code && runwaysByCode.get(code)) || [];
}

export interface RunwayWind {
  /** The end aircraft land on and take off from with this wind (into the wind). */
  end: string;
  headwindKt: number;
  crosswindKt: number;
}

/** Wind along and across a runway, for whichever end faces into it. */
export function runwayWind(runway: Runway, windDir: number, windKt: number): RunwayWind {
  const angle = ((windDir - runway.heading) * Math.PI) / 180;
  const along = windKt * Math.cos(angle);
  return {
    end: along >= 0 ? runway.low : runway.high,
    headwindKt: Math.abs(along),
    crosswindKt: Math.abs(windKt * Math.sin(angle)),
  };
}

// ---- Radio frequencies and photo ---------------------------------------------

export interface AirportExtra {
  /** English Wikipedia article title, used to find a photo. */
  w?: string;
  /** [type, description, MHz], e.g. ["TWR", "KENNEDY TWR", 119.1]. */
  f?: [type: string, description: string, mhz: number][];
}

let extra: Record<string, AirportExtra> | null = null;
let extraLoading: Promise<Record<string, AirportExtra>> | null = null;

/** Fetched once, the first time an airport is opened (about 520 kB before compression). */
function loadAirportExtra(): Promise<Record<string, AirportExtra>> {
  extraLoading ??= fetch('/data/airport-extra.json')
    .then((res) => {
      if (!res.ok) throw new Error(`airport extras: HTTP ${res.status}`);
      return res.json() as Promise<Record<string, AirportExtra>>;
    })
    .then((data) => (extra = data))
    .catch((error) => {
      extraLoading = null;
      throw error;
    });
  return extraLoading;
}

export function useAirportExtra(code: string | undefined): AirportExtra | undefined {
  const [, setLoaded] = useState(extra !== null);
  useEffect(() => {
    if (!code) return;
    let alive = true;
    loadAirportExtra()
      .then(() => alive && setLoaded(true))
      .catch((error) => console.warn(error));
    return () => {
      alive = false;
    };
  }, [code]);
  return code ? extra?.[code] : undefined;
}
