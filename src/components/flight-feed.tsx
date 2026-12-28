'use client';

import { useEffect, useRef } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { toast } from 'sonner';
import { flightStore } from '@/lib/flight-store';
import {
  alertsAtom,
  playbackAtom,
  userLocationAtom,
  selectedPlaneAtom,
  setSelectedPlaneAtom,
  statsAtom,
  storeVersionAtom,
  watchlistAtom,
} from '@/state/atoms';
import { EMERGENCY_SQUAWKS } from '@/lib/constants';
import { distanceKm } from '@/lib/geo';
import { RARE_TYPES } from '@/lib/notable';
import { findOverhead } from '@/lib/overhead';
import type { AdsbPayload, Airport, FlightsPayload, TrackPoint } from '@/types';

const LIVE_INTERVAL_MS = 6_000;
const MILITARY_INTERVAL_MS = 60_000;

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.json();
}

/** A system notification, only when the tab is in the background and the browser allows it. */
function systemNotify(title: string, body: string) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  if (document.visibilityState !== 'hidden') return;
  try {
    new Notification(title, { body, icon: '/icon.svg' });
  } catch {
    // Some browsers only allow notifications from a service worker; the toast still shows.
  }
}

/** Renders nothing. Owns every polling loop and feeds the flight store. */
export default function FlightFeed() {
  const selectedHex = useAtomValue(selectedPlaneAtom);
  const setVersion = useSetAtom(storeVersionAtom);
  const setStats = useSetAtom(statsAtom);
  const setSelectedPlane = useSetAtom(setSelectedPlaneAtom);
  const warned = useRef(false);
  const alerts = useAtomValue(alertsAtom);
  const watchlist = useAtomValue(watchlistAtom);
  const playback = useAtomValue(playbackAtom);
  const userLocation = useAtomValue(userLocationAtom);
  const alertsRef = useRef(alerts);
  const watchlistRef = useRef(watchlist);
  useEffect(() => {
    alertsRef.current = alerts;
    watchlistRef.current = watchlist;
  }, [alerts, watchlist]);

  // Store → React, at most twice a second.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = flightStore.subscribe(() => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        setVersion(flightStore.version);
        setStats(flightStore.stats());
      }, 500);
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [setVersion, setStats]);

  // Tell the visitor when someone starts squawking an emergency while they are watching.
  useEffect(() => {
    const seen = new Set<string>();
    let primed = false;
    return flightStore.subscribe(() => {
      if (flightStore.updatedAt === 0 || flightStore.playback) return;
      for (const plane of flightStore.planes) {
        if (!plane.emergency || !(plane.squawk in EMERGENCY_SQUAWKS) || seen.has(plane.hex)) continue;
        seen.add(plane.hex);
        // Whatever was already squawking when the page opened is not news.
        if (!primed) continue;
        const title = `${plane.callsign || plane.hex.toUpperCase()} is squawking ${plane.squawk}`;
        toast.warning(title, {
          description: EMERGENCY_SQUAWKS[plane.squawk],
          duration: 12_000,
          action: { label: 'Show', onClick: () => setSelectedPlane(plane.hex) },
        });
        if (alertsRef.current) systemNotify(title, EMERGENCY_SQUAWKS[plane.squawk]);
      }
      primed = true;
    });
  }, [setSelectedPlane]);

  // Starred aircraft: say when one takes off, lands, or drops out of or back into coverage.
  useEffect(() => {
    const states = new Map<string, 'air' | 'ground' | 'gone'>();
    let last = 0;
    return flightStore.subscribe(() => {
      const now = Date.now();
      if (flightStore.updatedAt === 0 || flightStore.playback || now - last < 3000) return;
      last = now;

      for (const hex of watchlistRef.current) {
        const plane = flightStore.get(hex);
        const state = !plane || plane.lost || plane.estimated ? 'gone' : plane.ground ? 'ground' : 'air';
        const before = states.get(hex);
        states.set(hex, state);
        // The first sighting only sets the baseline.
        if (!before || before === state || !alertsRef.current) continue;

        const name = plane?.callsign || hex.toUpperCase();
        const title =
          state === 'air'
            ? before === 'ground'
              ? `${name} has taken off`
              : `${name} is being tracked again`
            : state === 'ground'
              ? `${name} has landed`
              : `${name} went out of coverage`;
        toast(title, {
          description: 'Starred aircraft',
          duration: 12_000,
          action: { label: 'Show', onClick: () => setSelectedPlane(hex) },
        });
        systemNotify(title, 'Starred aircraft');
      }
      for (const hex of states.keys()) {
        if (!watchlistRef.current.includes(hex)) states.delete(hex);
      }
    });
  }, [setSelectedPlane]);

  // Something rare, military or in trouble passing over the visitor's own location.
  useEffect(() => {
    if (!userLocation) return;
    const told = new Set<string>();
    let last = 0;
    return flightStore.subscribe(() => {
      const now = Date.now();
      if (flightStore.playback || !alertsRef.current || now - last < 5000) return;
      last = now;
      for (const { plane, elevation, km } of findOverhead(flightStore.planes, userLocation, now / 1000)) {
        if (km > 40 || told.has(plane.hex)) continue;
        const rare = plane.type ? RARE_TYPES[plane.type.toUpperCase()] : undefined;
        if (!rare && !plane.emergency) continue;
        told.add(plane.hex);
        const title = `${rare ?? 'An aircraft in an emergency'} is passing over you`;
        const description = `${plane.callsign || plane.hex.toUpperCase()}, ${Math.round(elevation)}° above the horizon`;
        toast(title, {
          description,
          duration: 15_000,
          action: { label: 'Show', onClick: () => setSelectedPlane(plane.hex) },
        });
        systemNotify(title, description);
      }
    });
  }, [userLocation, setSelectedPlane]);

  // Global snapshot, military list and the zoomed-in live lens. Paused during a replay.
  useEffect(() => {
    if (playback) return;
    const abort = new AbortController();
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (fn: () => void, ms: number) => {
      const id = setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
    };
    const hidden = () => document.visibilityState === 'hidden';

    async function loadGlobal() {
      if (hidden()) return later(loadGlobal, 5_000);
      try {
        const payload = await getJson<FlightsPayload>('/api/flights', abort.signal);
        flightStore.applyGlobal(payload, Date.now());
        warned.current = false;
        later(loadGlobal, Math.max(15, payload.ttl) * 1000);
      } catch (error) {
        if (abort.signal.aborted) return;
        console.error(error);
        if (!warned.current) {
          warned.current = true;
          toast.error('Flight data is unavailable', {
            description: 'The upstream feed did not answer. Retrying every 30 seconds.',
          });
        }
        later(loadGlobal, 30_000);
      }
    }

    async function loadMilitary() {
      if (!hidden()) {
        try {
          const payload = await getJson<AdsbPayload>('/api/military', abort.signal);
          flightStore.applyAdsb(payload.ac, payload.now, { mil: true });
        } catch (error) {
          if (abort.signal.aborted) return;
          console.warn(error);
        }
      }
      later(loadMilitary, MILITARY_INTERVAL_MS);
    }

    async function loadLens() {
      const center = flightStore.lensCenter;
      if (center && !hidden()) {
        try {
          const payload = await getJson<AdsbPayload>(
            `/api/nearby?lat=${center.lat.toFixed(2)}&lon=${center.lon.toFixed(2)}`,
            abort.signal
          );
          flightStore.applyAdsb(payload.ac, payload.now);
        } catch (error) {
          if (abort.signal.aborted) return;
          console.warn(error);
        }
      }
      later(loadLens, LIVE_INTERVAL_MS);
    }

    loadGlobal();
    later(loadMilitary, 2_000);
    later(loadLens, 3_000);

    return () => {
      abort.abort();
      timers.forEach(clearTimeout);
    };
  }, [playback]);

  // Deep link: /?icao=<hex> selects that aircraft, and the address bar tracks the selection.
  const linked = useRef(false);
  useEffect(() => {
    if (!linked.current) {
      linked.current = true;
      const hex = new URLSearchParams(window.location.search).get('icao')?.toLowerCase();
      if (hex && /^[0-9a-f]{6}$/.test(hex)) {
        const unsubscribe = flightStore.subscribe(() => {
          if (flightStore.planes.length === 0) return;
          unsubscribe();
          if (flightStore.get(hex)) setSelectedPlane(hex);
        });
        return;
      }
    }
    const url = new URL(window.location.href);
    if (selectedHex) url.searchParams.set('icao', selectedHex);
    else url.searchParams.delete('icao');
    window.history.replaceState(null, '', url);
  }, [selectedHex, setSelectedPlane]);

  // Selected aircraft: flown track and route once, live state every few seconds.
  useEffect(() => {
    flightStore.setRoute(null);
    // A replay shows recorded positions; live lookups would drag the aircraft back to now.
    if (!selectedHex || playback) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let routeTried = false;

    getJson<{ path: TrackPoint[] }>(`/api/track/${selectedHex}`, abort.signal)
      .then(({ path }) => flightStore.setTrack(selectedHex, path))
      .catch((error) => {
        if (!abort.signal.aborted) console.warn(error);
      });

    // Routes come from adsbdb, keyed by callsign. They describe the flight number's usual
    // route, so one that the aircraft is nowhere near is dropped rather than shown.
    async function loadRoute() {
      const plane = flightStore.get(selectedHex);
      if (routeTried || !plane?.callsign) return;
      routeTried = true;
      try {
        const res = await fetch(
          `https://api.adsbdb.com/v0/callsign/${encodeURIComponent(plane.callsign)}`,
          { signal: abort.signal }
        );
        if (!res.ok) return;
        const fr = (await res.json())?.response?.flightroute;
        if (!fr?.origin || !fr?.destination) return;
        const airport = (a: Record<string, unknown>): Airport => ({
          code: String(a.iata_code || a.icao_code || ''),
          name: String(a.name ?? ''),
          city: String(a.municipality ?? ''),
          lat: Number(a.latitude),
          lon: Number(a.longitude),
        });
        const origin = airport(fr.origin);
        const destination = airport(fr.destination);
        if (![origin.lat, origin.lon, destination.lat, destination.lon].every(Number.isFinite)) return;

        const direct = distanceKm(origin.lat, origin.lon, destination.lat, destination.lon);
        const viaPlane =
          distanceKm(origin.lat, origin.lon, plane.lat, plane.lon) +
          distanceKm(plane.lat, plane.lon, destination.lat, destination.lon);
        if (viaPlane > direct * 1.35 + 300) return;

        flightStore.setRoute({
          hex: selectedHex!,
          callsign: plane.callsign,
          airline: String(fr.airline?.name ?? ''),
          origin,
          destination,
        });
      } catch (error) {
        if (!abort.signal.aborted) console.warn(error);
      }
    }

    async function loadLive() {
      if (document.visibilityState !== 'hidden') {
        try {
          const payload = await getJson<AdsbPayload>(`/api/aircraft/${selectedHex}`, abort.signal);
          flightStore.applyAdsb(payload.ac, payload.now);
        } catch (error) {
          if (abort.signal.aborted) return;
          console.warn(error);
        }
      }
      void loadRoute();
      timer = setTimeout(loadLive, LIVE_INTERVAL_MS);
    }
    void loadRoute();
    loadLive();

    return () => {
      abort.abort();
      if (timer) clearTimeout(timer);
    };
  }, [selectedHex, playback]);

  return null;
}
