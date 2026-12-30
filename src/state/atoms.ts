import { atom } from 'jotai';
import { atomWithStorage } from 'jotai/utils';
import { flightStore } from '@/lib/flight-store';
import type { FilterGroup } from '@/lib/aircraft';
import type { MapStyleKey } from '@/lib/constants';
import type { Units } from '@/lib/units';
import type { GeoPoint, Projection, SkyStats } from '@/types';

// UI
export const isLoadingAtom = atom<boolean>(true);
export const isFullscreenAtom = atom<boolean>(false);

// Preferences below are remembered between visits. They hydrate after mount, so the
// first render always uses the defaults (no server/client mismatch).
const stored = <T,>(key: string, initial: T) => atomWithStorage<T>(`planegaze:${key}`, initial);

// Map
export const projectionAtom = stored<Projection>('projection', '2d');
export const mapStyleAtom = stored<MapStyleKey>('mapStyle', 'satellite');
/** Show place names in English instead of doubled up with the local script. */
export const englishNamesAtom = stored<boolean>('englishNames', true);
/** Keep the camera on the selected aircraft as it moves. */
export const followAtom = atom<boolean>(false);
/** The camera slowly circles the centre of the view, or the globe turns when zoomed out. */
export const orbitAtom = atom<boolean>(false);
/** Ride along: the camera sits at the selected aircraft, looking where it is heading. */
export const cockpitAtom = atom<boolean>(false);
/** Mountains with real relief, hill shading and 3D buildings. */
export const showTerrainAtom = stored<boolean>('terrain', false);
/** Replaying the recorded last hour instead of showing live traffic. */
export const playbackAtom = atom<boolean>(false);

// Layers and filters
export const colorByAltitudeAtom = stored<boolean>('colorByAltitude', true);
export const showLabelsAtom = stored<boolean>('labels', true);
export const showTrailsAtom = stored<boolean>('trails', true);
export const showDayNightAtom = stored<boolean>('dayNight', false);
/** Draw aircraft that are out of coverage at their estimated position. */
export const showEstimatedAtom = stored<boolean>('estimated', true);
export const showWeatherAtom = atom<boolean>(false);
export const showGroundAtom = atom<boolean>(true);
export const militaryOnlyAtom = atom<boolean>(false);
export type AltitudeBand = 'any' | 'low' | 'mid' | 'high';
/** Only draw aircraft in this height band. */
export const altitudeBandAtom = atom<AltitudeBand>('any');
/** Only draw aircraft whose callsign starts with this (an airline code such as DAL). */
export const callsignFilterAtom = atom<string>('');
export const showHeatmapAtom = atom<boolean>(false);
/** Wind arrows at airliner cruise height (about 34,000 ft). */
export const showWindsAtom = atom<boolean>(false);
/** Controlled, restricted and danger areas, from OpenAIP. */
export const showAirspaceAtom = stored<boolean>('airspace', false);
/** Notify about starred aircraft taking off or landing, and emergencies. */
export const alertsAtom = stored<boolean>('alerts', false);

/** Filter groups (see FILTER_GROUPS) the visitor has switched off. */
export const hiddenGroupsAtom = atom<Partial<Record<FilterGroup, boolean>>>({});

// Panels and preferences
/** Whether the aircraft table on the right is open. */
export const showListAtom = stored<boolean>('list', true);
/** On phones the list is a sheet that starts closed, whatever the desktop preference. */
export const mobileListAtom = atom<boolean>(false);
export const unitsAtom = stored<Units>('units', 'aviation');
/** ICAO hex codes the visitor has starred. */
export const watchlistAtom = stored<string[]>('watchlist', []);
export const toggleWatchAtom = atom(null, (get, set, hex: string) => {
  const list = get(watchlistAtom);
  set(watchlistAtom, list.includes(hex) ? list.filter((h) => h !== hex) : [...list, hex]);
});
/** Aircraft a list row is pointing at; the map lights it up without opening the hover card. */
export const highlightedPlaneAtom = atom<string | null>(null);

// Flights
// The aircraft themselves live in `flightStore` (mutable, outside React). Atoms only
// hold ICAO hex codes plus a version counter that ticks when the store changes.
export const storeVersionAtom = atom<number>(0);
export const statsAtom = atom<SkyStats | null>(null);
export const hoveredPlaneAtom = atom<string | null>(null);
export const selectedPlaneAtom = atom<string | null>(null);
export const userLocationAtom = atom<GeoPoint | null>(null);
/** IATA code of the airport whose panel is open. An aircraft and an airport are never both selected. */
export const selectedAirportAtom = atom<string | null>(null);
export const selectAirportAtom = atom(null, (_get, set, code: string | null) => {
  set(selectedAirportAtom, code);
  if (code) {
    set(selectedPlaneAtom, null);
    set(followAtom, false);
    set(cockpitAtom, false);
  }
});

// Always select through this wrapper: it keeps the history stack in sync.
export const setSelectedPlaneAtom = atom(
  (get) => get(selectedPlaneAtom),
  (get, set, hex: string | undefined) => {
    set(selectedPlaneAtom, hex ?? null);
    if (!hex) {
      set(followAtom, false);
      set(cockpitAtom, false);
      return;
    }
    set(selectedAirportAtom, null);

    const history = get(selectedHistoryAtom);
    const index = get(selectedHistoryIndexAtom);

    const truncated = history.slice(0, index + 1);
    if (truncated[truncated.length - 1] !== hex) {
      const updatedHistory = [...truncated, hex];
      set(selectedHistoryAtom, updatedHistory);
      set(selectedHistoryIndexAtom, updatedHistory.length - 1);
    }
  }
);

// History
export const selectedHistoryAtom = atom<string[]>([]);
export const selectedHistoryIndexAtom = atom<number>(-1);

// Navigation actions
export const selectRandomPlaneAtom = atom(null, (_get, set) => {
  // Prefer aircraft heard from in the last two minutes, so the pick is really in the air.
  const nowS = flightStore.now() / 1000;
  const flying = flightStore.planes.filter(
    (p) => !p.ground && !p.lost && !p.estimated && p.callsign
  );
  const fresh = flying.filter((p) => nowS - p.t < 120);
  const airborne = fresh.length > 0 ? fresh : flying;
  if (airborne.length === 0) return;

  const random = airborne[Math.floor(Math.random() * airborne.length)];
  set(setSelectedPlaneAtom, random.hex);
});

export const goBackAtom = atom(null, (get, set) => {
  const index = get(selectedHistoryIndexAtom);
  if (index > 0) {
    const newIndex = index - 1;
    set(selectedHistoryIndexAtom, newIndex);
    set(selectedAirportAtom, null);
    set(selectedPlaneAtom, get(selectedHistoryAtom)[newIndex]);
  }
});

export const goForwardAtom = atom(null, (get, set) => {
  const history = get(selectedHistoryAtom);
  const index = get(selectedHistoryIndexAtom);
  if (index < history.length - 1) {
    const newIndex = index + 1;
    set(selectedHistoryIndexAtom, newIndex);
    set(selectedAirportAtom, null);
    set(selectedPlaneAtom, history[newIndex]);
  }
});

export const resetSelectionAtom = atom(null, (_get, set) => {
  set(selectedPlaneAtom, null);
  set(selectedHistoryAtom, []);
  set(selectedHistoryIndexAtom, -1);
});
