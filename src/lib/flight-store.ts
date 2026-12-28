import { classify } from '@/lib/aircraft';
import { EMERGENCY_SQUAWKS, MAX_PLANES } from '@/lib/constants';
import type {
  AdsbAircraft,
  FlightRoute,
  FlightsPayload,
  GeoPoint,
  Plane,
  SkyStats,
  TrackPoint,
} from '@/types';

type Listener = () => void;

const FT_TO_M = 0.3048;
const KT_TO_MS = 0.514444;
const FPM_TO_MS = 0.00508;

/** How long an aircraft only seen by the live feeds survives a global refresh (ms). */
const LIVE_KEEP_MS = 90_000;

/** Transponders with nothing entered broadcast filler ("@@@@@@@@", "00000000"); treat that as no callsign. */
function cleanCallsign(raw: string | undefined): string {
  const callsign = raw?.trim().toUpperCase() ?? '';
  return /^[A-Z0-9-]{2,8}$/.test(callsign) && !/^0+$/.test(callsign) ? callsign : '';
}

function newPlane(hex: string): Plane {
  return {
    index: -1,
    hex,
    callsign: '',
    country: '',
    lat: 0,
    lon: 0,
    alt: 0,
    gs: 0,
    track: 0,
    vrate: 0,
    t: 0,
    ground: false,
    squawk: '',
    clat: 0,
    clon: 0,
    calt: 0,
    ctrack: 0,
    estimated: false,
    cls: 'unknown',
    mil: false,
    emergency: false,
    seen: 0,
    lost: false,
  };
}

/**
 * Mutable, non-React home of every aircraft. The scene reads `planes` each frame, so
 * this deliberately lives outside Jotai: 11k objects changing every few seconds would
 * thrash React. Components that need to react subscribe and bump an atom instead.
 */
class FlightStore {
  planes: Plane[] = [];
  byHex = new Map<string, Plane>();
  version = 0;

  /** ms timestamp of the last global snapshot we applied (0 = none yet). */
  updatedAt = 0;
  ttl = 90;

  /** Hex kept alive across refreshes even if the feeds lose it (the selected plane). */
  pinned: string | null = null;
  /** Where the camera is looking when zoomed in; drives the live regional feed. */
  lensCenter: GeoPoint | null = null;
  track: { hex: string; path: TrackPoint[] } | null = null;
  route: FlightRoute | null = null;

  /** Holding and go-around flags from the server, by hex. */
  patterns = new Map<string, { kind: 1 | 2; code: string }>();
  /**
   * Set while replaying history: a virtual clock that everything positional reads
   * through `now()`, so dead reckoning, staleness and ages all follow the replay.
   */
  playback: { at: number; anchor: number; speed: number } | null = null;

  private listeners = new Set<Listener>();

  /** Current time in ms: the wall clock, or the replay's clock during playback. */
  now(): number {
    const p = this.playback;
    return p ? p.at + (Date.now() - p.anchor) * p.speed : Date.now();
  }

  /** Swap in a recorded frame, forgetting whatever was there. */
  replace(payload: FlightsPayload, nowMs: number) {
    this.planes = [];
    this.byHex = new Map();
    this.track = null;
    this.applyGlobal(payload, nowMs);
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    this.version++;
    this.listeners.forEach((fn) => fn());
  }

  get(hex: string | null | undefined): Plane | undefined {
    return hex ? this.byHex.get(hex) : undefined;
  }

  /** Replace the world with a fresh OpenSky snapshot, keeping anything newer we already have. */
  applyGlobal(payload: FlightsPayload, nowMs: number) {
    const next: Plane[] = [];
    const map = new Map<string, Plane>();

    for (const row of payload.ac) {
      if (next.length >= MAX_PLANES) break;
      const [
        hex,
        callsign,
        ci,
        lat,
        lon,
        alt,
        gs,
        track,
        vrate,
        squawk,
        t,
        ground,
        type,
        reg,
        mil,
        category,
        estimated,
        year,
      ] = row;
      if (map.has(hex)) continue;

      const old = this.byHex.get(hex);
      const p = old ?? newPlane(hex);

      const country = payload.countries[ci] ?? '';
      if (country || !old) p.country = country;
      if (type) p.type = type;
      if (reg) p.reg = reg;
      if (mil) p.mil = true;
      if (category) p.category = category;
      if (year) p.year = year;
      p.cls = classify(p.type, p.category);
      // Only an estimate while the server's copy is still the newest report we hold.
      p.estimated = estimated === 1 && (!old || t >= old.t);
      const cleaned = cleanCallsign(callsign);
      if (cleaned) p.callsign = cleaned;

      // The live feeds are fresher than a cached snapshot; never move a plane backwards.
      if (!old || t >= old.t) {
        p.lat = lat;
        p.lon = lon;
        p.alt = alt;
        p.gs = gs;
        p.track = track;
        p.vrate = vrate;
        p.t = t;
        p.ground = ground === 1;
        if (!old) {
          p.clat = lat;
          p.clon = lon;
          p.calt = alt;
        }
      }
      if (squawk || !old) p.squawk = squawk;
      p.emergency = p.squawk in EMERGENCY_SQUAWKS;
      p.seen = Math.max(p.seen, t * 1000);
      p.lost = false;

      p.index = next.length;
      next.push(p);
      map.set(hex, p);
    }

    for (const old of this.planes) {
      if (map.has(old.hex) || next.length >= MAX_PLANES) continue;
      const fresh = nowMs - old.seen < LIVE_KEEP_MS;
      if (!fresh && old.hex !== this.pinned) continue;
      old.lost = !fresh;
      old.index = next.length;
      next.push(old);
      map.set(old.hex, old);
    }

    this.planes = next;
    this.byHex = map;
    this.updatedAt = nowMs;
    this.ttl = payload.ttl;
    this.patterns = new Map(
      (payload.patterns ?? []).map(([hex, kind, code]) => [hex, { kind, code }])
    );
    this.emit();
  }

  /** Merge aircraft from an adsb.fi response (military list, regional lens, or one hex). */
  applyAdsb(list: AdsbAircraft[], serverNowMs: number, opts: { mil?: boolean } = {}) {
    let changed = false;

    for (const a of list) {
      const hex = a.hex?.toLowerCase();
      // '~' prefixes mark non-ICAO (TIS-B) addresses, which don't identify an airframe.
      if (!hex || hex.startsWith('~')) continue;

      const hasPos = typeof a.lat === 'number' && typeof a.lon === 'number';
      let p = this.byHex.get(hex);
      if (!p) {
        if (!hasPos || this.planes.length >= MAX_PLANES) continue;
        p = newPlane(hex);
        p.index = this.planes.length;
        this.planes.push(p);
        this.byHex.set(hex, p);
      }

      const callsign = cleanCallsign(a.flight);
      if (callsign) p.callsign = callsign;
      if (a.r) p.reg = a.r;
      if (a.t) p.type = a.t;
      if (a.desc) p.desc = a.desc;
      if (a.ownOp) p.operator = a.ownOp;
      if (a.year) p.year = a.year;
      if (a.category) p.category = a.category;
      p.cls = classify(p.type, p.category);
      if (opts.mil || (a.dbFlags ?? 0) & 1) p.mil = true;
      if (a.squawk) p.squawk = a.squawk;
      p.emergency =
        p.squawk in EMERGENCY_SQUAWKS || (a.emergency !== undefined && a.emergency !== 'none');

      if (hasPos) {
        const t = serverNowMs / 1000 - (a.seen_pos ?? 0);
        if (t >= p.t) {
          const fresh = p.t === 0;
          p.lat = a.lat!;
          p.lon = a.lon!;
          p.ground = a.alt_baro === 'ground';
          const altFt =
            typeof a.alt_geom === 'number'
              ? a.alt_geom
              : typeof a.alt_baro === 'number'
                ? a.alt_baro
                : 0;
          p.alt = p.ground ? 0 : altFt * FT_TO_M;
          p.gs = (a.gs ?? 0) * KT_TO_MS;
          p.track = a.track ?? a.true_heading ?? p.track;
          p.vrate = (a.baro_rate ?? a.geom_rate ?? 0) * FPM_TO_MS;
          p.t = t;
          p.estimated = false;
          if (fresh) {
            p.clat = p.lat;
            p.clon = p.lon;
            p.calt = p.alt;
          }
        }
        p.seen = Math.max(p.seen, t * 1000);
        p.lost = false;
      }
      changed = true;
    }

    if (changed) this.emit();
  }

  setTrack(hex: string, path: TrackPoint[]) {
    this.track = { hex, path };
    this.emit();
  }

  setRoute(route: FlightRoute | null) {
    this.route = route;
    this.emit();
  }

  stats(): SkyStats {
    let airborne = 0;
    let ground = 0;
    let military = 0;
    let fastest: Plane | null = null;
    let highest: Plane | null = null;
    const emergencies: string[] = [];

    for (const p of this.planes) {
      // Estimates are guesses about aircraft we cannot hear; keep them out of the counts.
      if (p.lost || p.estimated) continue;
      if (p.ground) ground++;
      else airborne++;
      if (p.mil) military++;
      if (p.emergency) emergencies.push(p.hex);
      if (p.ground) continue;
      // Bounds drop the occasional garbage report (Mach 3 Cessnas, 100 km altitudes).
      if (p.gs < 700 && (!fastest || p.gs > fastest.gs)) fastest = p;
      if (p.alt < 40000 && (!highest || p.alt > highest.alt)) highest = p;
    }

    return {
      total: this.planes.length,
      airborne,
      ground,
      military,
      emergencies,
      fastest: fastest?.hex ?? null,
      highest: highest?.hex ?? null,
      updatedAt: this.updatedAt,
    };
  }
}

// One instance per page, even when the dev server hot-reloads this module; otherwise the
// feed and the scene can end up holding different stores.
const g = globalThis as unknown as { __flightStore?: FlightStore };
const existing = g.__flightStore;
if (existing) {
  // A hot reload keeps the instance (and its aircraft) but must pick up new methods and fields.
  Object.setPrototypeOf(existing, FlightStore.prototype);
  existing.patterns ??= new Map();
  existing.playback ??= null;
}
export const flightStore: FlightStore = (g.__flightStore ??= new FlightStore());
