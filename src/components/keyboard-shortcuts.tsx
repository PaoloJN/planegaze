'use client';

import { useEffect } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { mapBus } from '@/lib/map-bus';
import {
  cockpitAtom,
  orbitAtom,
  colorByAltitudeAtom,
  playbackAtom,
  selectedPlaneAtom,
  followAtom,
  projectionAtom,
  selectAirportAtom,
  selectRandomPlaneAtom,
  setSelectedPlaneAtom,
  showDayNightAtom,
  showHeatmapAtom,
  showLabelsAtom,
  showListAtom,
  showTrailsAtom,
  showWeatherAtom,
  unitsAtom,
} from '@/state/atoms';

/** Single-key shortcuts for the rail. Renders nothing. The keys are listed in the toolbar's menus and tooltips. */
export default function KeyboardShortcuts() {
  const setSelected = useSetAtom(setSelectedPlaneAtom);
  const setLabels = useSetAtom(showLabelsAtom);
  const setTrails = useSetAtom(showTrailsAtom);
  const setColor = useSetAtom(colorByAltitudeAtom);
  const setWeather = useSetAtom(showWeatherAtom);
  const setDayNight = useSetAtom(showDayNightAtom);
  const setHeatmap = useSetAtom(showHeatmapAtom);
  const setList = useSetAtom(showListAtom);
  const setFollow = useSetAtom(followAtom);
  const setProjection = useSetAtom(projectionAtom);
  const setUnits = useSetAtom(unitsAtom);
  const selectRandom = useSetAtom(selectRandomPlaneAtom);
  const selectAirport = useSetAtom(selectAirportAtom);
  const setCockpit = useSetAtom(cockpitAtom);
  const setOrbit = useSetAtom(orbitAtom);
  const setPlayback = useSetAtom(playbackAtom);
  const hasSelection = Boolean(useAtomValue(selectedPlaneAtom));

  useEffect(() => {
    const flip = (v: boolean) => !v;

    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      // Typing in the search box or a filter must not toggle layers.
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;

      switch (event.key.toLowerCase()) {
        case 'escape':
          setSelected(undefined);
          selectAirport(null);
          break;
        case 'v':
          // With nothing selected, ride along with a random aircraft.
          if (!hasSelection) selectRandom();
          setCockpit(hasSelection ? flip : true);
          break;
        case 'p':
          setPlayback(flip);
          break;
        case 'arrowleft':
          mapBus.look?.(-15, 0, true);
          break;
        case 'arrowright':
          mapBus.look?.(15, 0, true);
          break;
        case 'arrowup':
          mapBus.look?.(0, -8, true);
          break;
        case 'arrowdown':
          mapBus.look?.(0, 8, true);
          break;
        case 'l':
          setLabels(flip);
          break;
        case 't':
          setTrails(flip);
          break;
        case 'c':
          setColor(flip);
          break;
        case 'w':
          setWeather(flip);
          break;
        case 'n':
          setDayNight(flip);
          break;
        case 'h':
          setHeatmap(flip);
          break;
        case 'a':
          setList(flip);
          break;
        case 'f':
          setFollow(flip);
          break;
        case 'g':
          setProjection((p) => (p === '3d' ? '2d' : '3d'));
          break;
        case 'u':
          setUnits((u) => (u === 'metric' ? 'aviation' : 'metric'));
          break;
        case 'r':
          selectRandom();
          break;
        case 'o':
          setOrbit(flip);
          break;
        case '+':
        case '=':
          mapBus.zoomIn?.();
          break;
        case '-':
          mapBus.zoomOut?.();
          break;
        default:
          return;
      }
      event.preventDefault();
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    setOrbit,
    setSelected,
    setLabels,
    setTrails,
    setColor,
    setWeather,
    setDayNight,
    setHeatmap,
    setList,
    setFollow,
    setProjection,
    setUnits,
    selectRandom,
    selectAirport,
    setCockpit,
    setPlayback,
    hasSelection,
  ]);

  return null;
}
