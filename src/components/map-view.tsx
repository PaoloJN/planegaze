'use client';

import { useEffect, useRef, useState } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import maplibregl, { type GeoJSONSource, type Map as MapLibreMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

import SceneLoading from '@/components/scene-loading';
import PlaneTooltip from '@/components/plane-tooltip';
import { flightStore } from '@/lib/flight-store';
import {
  altitudeColorKey,
  GROUP_OF,
  ICON_COLORS,
  ICON_PIXEL_RATIO,
  ICONS,
  iconName,
  rasterizeIcon,
} from '@/lib/aircraft';
import { arcBehind, DEG, destination, smoothPath } from '@/lib/geo';
import { mapBus } from '@/lib/map-bus';
import { windGrid } from '@/lib/winds';
import { sharedCamera } from '@/lib/share';
import { Air3dLayer, type Air3dItem } from '@/lib/air3d-layer';
import { MODEL_SPAN } from '@/lib/aircraft-models';
import {
  MAP_GLYPHS,
  ESTIMATE_MAX_S,
  MAP_STYLES,
  MAX_EXTRAPOLATION_S,
  SATELLITE_TILES,
  STALE_AFTER_S,
  TERRAIN_TILES,
  type MapStyleKey,
} from '@/lib/constants';
import { airportsByCode, loadAirports, loadRunways } from '@/lib/airports';
import type { AircraftClass, Plane } from '@/types';

import {
  altitudeBandAtom,
  callsignFilterAtom,
  cockpitAtom,
  colorByAltitudeAtom,
  showTerrainAtom,
  showWindsAtom,
  englishNamesAtom,
  showAirspaceAtom,
  showHeatmapAtom,
  type AltitudeBand,
  followAtom,
  orbitAtom,
  hiddenGroupsAtom,
  hoveredPlaneAtom,
  isLoadingAtom,
  mapStyleAtom,
  militaryOnlyAtom,
  projectionAtom,
  selectedPlaneAtom,
  setSelectedPlaneAtom,
  showGroundAtom,
  highlightedPlaneAtom,
  selectAirportAtom,
  selectedAirportAtom,
  showDayNightAtom,
  showEstimatedAtom,
  showLabelsAtom,
  showListAtom,
  showTrailsAtom,
  showWeatherAtom,
  userLocationAtom,
} from '@/state/atoms';

const METERS_PER_DEG = 111320;
/** Trail opacity from the aircraft back to the tail. */
const TRAIL_FADE = [0.85, 0.5, 0.2];
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

/** Layers this component adds; everything else belongs to the basemap. */
const OWN_LAYERS = new Set([
  'planes',
  'trails',
  'track',
  'route',
  'selected',
  'me',
  'night',
  'airports',
  'airport-all',
  'airport-selected',
  'weather',
  'runways',
  'heat',
  'airspace',
  'hillshade',
  'buildings-3d',
  'air3d',
  'air3d-models',
  'winds',
]);

function styleFor(key: MapStyleKey): string | maplibregl.StyleSpecification {
  const url = MAP_STYLES[key]?.url;
  if (url) return url;
  return {
    version: 8,
    glyphs: MAP_GLYPHS,
    sources: {
      satellite: {
        type: 'raster',
        tiles: [SATELLITE_TILES],
        tileSize: 256,
        maxzoom: 18,
        attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
      },
    },
    layers: [{ id: 'satellite', type: 'raster', source: 'satellite' }],
  };
}

/** Bigger aircraft win when the world view has to thin the crowd. */
const CLASS_RANK: Record<AircraftClass, number> = {
  heavy: 9,
  wide: 8,
  narrow: 7,
  regional: 6,
  bizjet: 5,
  turboprop: 4,
  fighter: 4,
  heli: 3,
  unknown: 3,
  light: 2,
  glider: 1,
  balloon: 1,
  ground: 0,
};

function hashHex(hex: string) {
  let h = 0;
  for (let i = 0; i < hex.length; i++) h = (h * 31 + hex.charCodeAt(i)) | 0;
  return (h >>> 0) % 1000;
}

/** Dead reckoning: carry the aircraft along its last known track, speed and climb rate. */
function advance(p: Plane, nowS: number) {
  let lat = p.lat;
  let lon = p.lon;
  let alt = p.alt;
  p.ctrack = p.track;

  if (p.estimated) {
    // Out of coverage: follow the great circle it was on. Over an hour or two the
    // heading turns noticeably, so a straight compass line would drift off course.
    const dt = Math.min(Math.max(nowS - p.t, 0), ESTIMATE_MAX_S);
    const at = destination(lat, lon, p.track, p.gs * dt);
    p.clat = at.lat;
    p.clon = at.lon;
    p.calt = alt;
    p.ctrack = at.heading;
    return;
  }

  if (!p.ground) {
    let dt = nowS - p.t;
    if (dt < 0) dt = 0;
    else if (dt > MAX_EXTRAPOLATION_S) dt = MAX_EXTRAPOLATION_S;

    if (p.vrate < -0.5) {
      // Descending: once it would have touched down, hold it there.
      const untilGround = alt / -p.vrate;
      if (dt > untilGround) dt = untilGround;
      alt += p.vrate * dt;
    } else if (p.vrate > 0.5) {
      alt = Math.min(alt + p.vrate * dt, Math.max(alt, 11000));
    }

    if (dt > 0 && p.gs > 1) {
      const trk = p.track * DEG;
      const d = p.gs * dt;
      lat += (d * Math.cos(trk)) / METERS_PER_DEG;
      lon += (d * Math.sin(trk)) / (METERS_PER_DEG * Math.max(Math.cos(lat * DEG), 0.01));
      if (lat > 89.9) lat = 89.9;
      else if (lat < -89.9) lat = -89.9;
    }
  }

  p.clat = lat;
  p.clon = lon;
  p.calt = alt;
}

/** Keep a line continuous across the antimeridian by letting longitude run past ±180. */
function unwrap(lon: number, previous: number) {
  while (lon - previous > 180) lon -= 360;
  while (lon - previous < -180) lon += 360;
  return lon;
}

/** Points along the great circle from A to B. */
function greatCircle(lat1: number, lon1: number, lat2: number, lon2: number, steps: number) {
  const toVec = (lat: number, lon: number) => {
    const c = Math.cos(lat * DEG);
    return [c * Math.cos(lon * DEG), c * Math.sin(lon * DEG), Math.sin(lat * DEG)];
  };
  const a = toVec(lat1, lon1);
  const b = toVec(lat2, lon2);
  const omega = Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  const out: [number, number][] = [];
  let previous = lon1;
  for (let i = 0; i <= steps; i++) {
    const k = i / steps;
    const s1 = omega < 1e-6 ? 1 - k : Math.sin((1 - k) * omega) / Math.sin(omega);
    const s2 = omega < 1e-6 ? k : Math.sin(k * omega) / Math.sin(omega);
    const x = s1 * a[0] + s2 * b[0];
    const y = s1 * a[1] + s2 * b[1];
    const z = s1 * a[2] + s2 * b[2];
    const lon = unwrap(Math.atan2(y, x) / DEG, previous);
    previous = lon;
    out.push([lon, Math.atan2(z, Math.hypot(x, y)) / DEG]);
  }
  return out;
}

type MapApi = {
  markDirty: () => void;
  flyToPlane: (hex: string) => void;
  flyTo: (lat: number, lon: number, zoom: number) => void;
  setProjection: (globe: boolean) => void;
  setWeather: (on: boolean) => void;
  setLabels: (on: boolean) => void;
  setDayNight: (on: boolean) => void;
  setHeatmap: (on: boolean) => void;
  setAirspace: (on: boolean) => void;
  setAirport: (code: string | null, fly?: boolean) => void;
  setStyle: (key: MapStyleKey) => void;
  setEnglishNames: (on: boolean) => void;
  setUser: (lat: number, lon: number) => void;
  setTerrain: (on: boolean) => void;
  setWinds: (on: boolean) => void;
  setCockpit: (on: boolean) => void;
  setOrbit: (on: boolean) => void;
};

export default function MapView() {
  const container = useRef<HTMLDivElement | null>(null);
  const api = useRef<MapApi | null>(null);

  const selectedRef = useRef<string | null>(null);
  const hoveredRef = useRef<string | null>(null);
  const followRef = useRef(false);
  const cockpitRef = useRef(false);
  const terrainRef = useRef(false);
  const highlightedRef = useRef<string | null>(null);
  const selectedAirportRef = useRef<string | null>(null);
  const airportShownRef = useRef(false);
  const listOpenRef = useRef(true);
  const settingsRef = useRef({
    colorByAltitude: false,
    showGround: true,
    militaryOnly: false,
    showTrails: true,
    showEstimated: true,
    showHeatmap: false,
    band: 'any' as AltitudeBand,
    callsign: '',
    hidden: {} as Record<string, boolean>,
  });

  const [isLoading, setIsLoading] = useAtom(isLoadingAtom);
  const [mapFailed, setMapFailed] = useState(false);
  const [follow, setFollow] = useAtom(followAtom);
  const [orbit, setOrbit] = useAtom(orbitAtom);
  const selectedHex = useAtomValue(selectedPlaneAtom);
  const userLocation = useAtomValue(userLocationAtom);
  const projection = useAtomValue(projectionAtom);
  const colorByAltitude = useAtomValue(colorByAltitudeAtom);
  const showGround = useAtomValue(showGroundAtom);
  const militaryOnly = useAtomValue(militaryOnlyAtom);
  const showTrails = useAtomValue(showTrailsAtom);
  const showLabels = useAtomValue(showLabelsAtom);
  const showWeather = useAtomValue(showWeatherAtom);
  const hiddenGroups = useAtomValue(hiddenGroupsAtom);
  const showList = useAtomValue(showListAtom);
  const showDayNight = useAtomValue(showDayNightAtom);
  const highlighted = useAtomValue(highlightedPlaneAtom);
  const selectedAirport = useAtomValue(selectedAirportAtom);
  const mapStyle = useAtomValue(mapStyleAtom);
  const showEstimated = useAtomValue(showEstimatedAtom);
  const showHeatmap = useAtomValue(showHeatmapAtom);
  const showAirspace = useAtomValue(showAirspaceAtom);
  const altitudeBand = useAtomValue(altitudeBandAtom);
  const callsignFilter = useAtomValue(callsignFilterAtom);
  const englishNames = useAtomValue(englishNamesAtom);
  const cockpit = useAtomValue(cockpitAtom);
  const showTerrain = useAtomValue(showTerrainAtom);
  const showWinds = useAtomValue(showWindsAtom);
  const selectAirport = useSetAtom(selectAirportAtom);

  const setSelectedPlane = useSetAtom(setSelectedPlaneAtom);
  const setHoveredPlane = useSetAtom(hoveredPlaneAtom);

  // Latest values, for the map's one-time setup; later changes go through the effects below.
  const initial = useRef({
    projection,
    showLabels,
    showWeather,
    showDayNight,
    showAirspace,
    mapStyle,
    englishNames,
  });
  initial.current = {
    projection,
    showLabels,
    showWeather,
    showDayNight,
    showAirspace,
    mapStyle,
    englishNames,
  };

  useEffect(() => {
    const el = container.current;
    if (!el) return;

    // The browser can refuse a WebGL context: graphics acceleration switched off, the
    // GPU process having crashed, or too many contexts open. Say so instead of crashing.
    let map: MapLibreMap;
    // A shared link can carry the camera it was made from.
    const start = sharedCamera();
    try {
      map = new maplibregl.Map({
        container: el,
        style: styleFor(initial.current.mapStyle),
        center: start ? [start.lon, start.lat] : [-35, 38],
        zoom: start?.zoom ?? 2.3,
        bearing: start?.bearing ?? 0,
        pitch: start?.pitch ?? 0,
        minZoom: 1.2,
        maxZoom: 17,
        maxPitch: 85,
        attributionControl: false,
      });
    } catch (error) {
      console.error('map:', error);
      setMapFailed(true);
      setIsLoading(false);
      return;
    }
    setMapFailed(false);
    map.addControl(new maplibregl.ScaleControl({ unit: 'nautical', maxWidth: 100 }), 'bottom-right');
    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: 'Flights: OpenSky Network, adsb.fi · Routes: adsbdb',
      }),
      'bottom-right'
    );

    let ready = false;
    let disposed = false;
    let dirty = true;
    let loaded = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let weatherRequested = false;
    const prio = new Map<string, number>();
    let onScreen: string[] = [];
    let tickS = flightStore.now() / 1000;
    let contextLost = false;
    let lastHeat = 0;
    let airspaceOn = false;
    let windsOn = false;
    let windsTimer: ReturnType<typeof setTimeout> | null = null;

    function priority(p: Plane) {
      let v = prio.get(p.hex);
      if (v === undefined) {
        v = hashHex(p.hex);
        prio.set(p.hex, v);
      }
      // An estimate never crowds out an aircraft we can actually hear.
      return CLASS_RANK[p.cls] * 1000 + v - (p.estimated ? 20000 : 0);
    }

    function visible(p: Plane) {
      const s = settingsRef.current;
      if (p.hex === selectedRef.current || p.hex === highlightedRef.current) return true;
      if (p.estimated && !s.showEstimated) return false;
      if (s.callsign && !p.callsign.startsWith(s.callsign)) return false;
      if (s.band !== 'any') {
        const ft = p.ground ? 0 : p.calt * 3.28084;
        if (s.band === 'low' ? ft >= 10000 : s.band === 'mid' ? ft < 10000 || ft >= 30000 : ft < 30000)
          return false;
      }
      if (s.militaryOnly && !p.mil) return false;
      if (!s.showGround && p.ground) return false;
      if (s.hidden[GROUP_OF[p.cls]]) return false;
      return true;
    }

    function colorKey(p: Plane) {
      if (p.hex === selectedRef.current) return 'sel';
      if (p.hex === hoveredRef.current || p.hex === highlightedRef.current) return 'hov';
      if (p.emergency) return 'emg';
      if (p.mil) return 'mil';
      if (p.estimated) return 'est';
      if (p.ground) return 'gnd';
      if (tickS - p.t > STALE_AFTER_S) return 'old';
      if (settingsRef.current.colorByAltitude) return altitudeColorKey(p.calt);
      return 'def';
    }

    /** Basemap label text as the style shipped it, so English-only can be switched off again. */
    const originalLabels = new Map<string, unknown>();
    let currentStyle = initial.current.mapStyle;
    let lastUser: [number, number] | null = null;

    function localize(english: boolean) {
      for (const layer of map.getStyle().layers) {
        if (layer.type !== 'symbol' || OWN_LAYERS.has(layer.id)) continue;
        const field = layer.layout?.['text-field'];
        if (!field) continue;
        if (!originalLabels.has(layer.id)) originalLabels.set(layer.id, field);
        const original = originalLabels.get(layer.id);
        // Leave road numbers and the like alone; only place names have translations.
        if (!JSON.stringify(original).includes('name')) continue;
        map.setLayoutProperty(
          layer.id,
          'text-field',
          english
            ? ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']]
            : original
        );
      }
    }

    // Runs for the first style and again after every basemap switch, which wipes our layers.
    function setup() {
      ready = true;
      weatherRequested = false;
      originalLabels.clear();
      localize(initial.current.englishNames);
      // The attribution starts expanded and would cover the live bar; keep it one tap away.
      const attribution = el!.querySelector('.maplibregl-ctrl-attrib');
      attribution?.classList.remove('maplibregl-compact-show');
      attribution?.removeAttribute('open');
      for (const cls of Object.keys(ICONS) as AircraftClass[]) {
        for (const [key, color] of Object.entries(ICON_COLORS)) {
          const name = iconName(cls, key);
          if (!map.hasImage(name)) {
            map.addImage(name, rasterizeIcon(cls, color), { pixelRatio: ICON_PIXEL_RATIO });
          }
        }
      }

      // Small ring used for the selected flight's origin and destination.
      const dot = document.createElement('canvas');
      dot.width = dot.height = 28;
      const dc = dot.getContext('2d')!;
      dc.beginPath();
      dc.arc(14, 14, 8, 0, Math.PI * 2);
      dc.fillStyle = '#0b0b0d';
      dc.fill();
      dc.lineWidth = 4;
      dc.strokeStyle = '#ffffff';
      dc.stroke();
      if (!map.hasImage('airport-dot')) {
        map.addImage('airport-dot', dc.getImageData(0, 0, 28, 28), { pixelRatio: 2 });
      }

      // Wind arrow, drawn pointing north and tinted by speed in the layer.
      if (!map.hasImage('wind-arrow')) {
        const arrow = document.createElement('canvas');
        arrow.width = arrow.height = 48;
        const ac = arrow.getContext('2d')!;
        ac.strokeStyle = ac.fillStyle = '#ffffff';
        ac.lineWidth = 4;
        ac.lineCap = 'round';
        ac.beginPath();
        ac.moveTo(24, 42);
        ac.lineTo(24, 14);
        ac.stroke();
        ac.beginPath();
        ac.moveTo(24, 4);
        ac.lineTo(35, 20);
        ac.lineTo(13, 20);
        ac.closePath();
        ac.fill();
        map.addImage('wind-arrow', ac.getImageData(0, 0, 48, 48), { pixelRatio: 2, sdf: true });
      }
      map.addSource('winds', {
        type: 'geojson',
        data: EMPTY,
        attribution: 'Winds: Open-Meteo',
      });

      for (const id of [
        'planes',
        'trails',
        'track',
        'route',
        'selected',
        'me',
        'night',
        'airports',
        'airport-all',
        'airport-selected',
        'runways',
        'heat',
      ]) {
        map.addSource(id, { type: 'geojson', data: EMPTY });
      }

      // Relief: one elevation source drapes the map, a second shades it (sharing one
      // source between the two makes the shading blocky).
      map.addSource('dem', {
        type: 'raster-dem',
        tiles: [TERRAIN_TILES],
        tileSize: 256,
        maxzoom: 12,
        encoding: 'terrarium',
        attribution: 'Elevation: Mapzen, AWS Open Data',
      });
      map.addSource('dem-shade', {
        type: 'raster-dem',
        tiles: [TERRAIN_TILES],
        tileSize: 256,
        maxzoom: 12,
        encoding: 'terrarium',
      });
      const basemap = map.getStyle().layers;
      const firstLabel = basemap.find((layer) => layer.type === 'symbol')?.id;
      const light = currentStyle === 'light' || currentStyle === 'streets';
      map.addLayer(
        {
          id: 'hillshade',
          type: 'hillshade',
          source: 'dem-shade',
          layout: { visibility: 'none' },
          paint: {
            'hillshade-exaggeration': light ? 0.35 : 0.5,
            'hillshade-shadow-color': light ? '#5a5a5a' : '#000000',
            'hillshade-highlight-color': light ? '#ffffff' : '#8a8f98',
            'hillshade-accent-color': light ? '#6b6b6b' : '#000000',
          },
        },
        firstLabel
      );
      // Extruded buildings, where the basemap carries footprints and has none of its own.
      const footprints = basemap.find(
        (layer) => 'source-layer' in layer && layer['source-layer'] === 'building'
      );
      if (
        footprints &&
        'source' in footprints &&
        !basemap.some((layer) => layer.type === 'fill-extrusion')
      ) {
        map.addLayer(
          {
            id: 'buildings-3d',
            type: 'fill-extrusion',
            source: footprints.source,
            'source-layer': 'building',
            minzoom: 13,
            layout: { visibility: 'none' },
            paint: {
              'fill-extrusion-color': light ? '#d9d9de' : '#2b2d33',
              'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
              'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
              'fill-extrusion-opacity': 0.85,
            },
          },
          firstLabel
        );
      }

      map.addLayer({
        id: 'night',
        type: 'fill',
        source: 'night',
        layout: { visibility: initial.current.showDayNight ? 'visible' : 'none' },
        paint: { 'fill-color': '#000000', 'fill-opacity': 0.42 },
      });
      // Where traffic is densest. Fed with every aircraft, not the thinned set the icons use.
      map.addLayer({
        id: 'heat',
        type: 'heatmap',
        source: 'heat',
        // Past this zoom it is one blob per aircraft, which the icons already show.
        maxzoom: 7.5,
        layout: { visibility: settingsRef.current.showHeatmap ? 'visible' : 'none' },
        paint: {
          'heatmap-weight': 1,
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 1, 0.1, 5, 0.35, 10, 1.4],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 1, 4, 6, 18, 10, 44],
          'heatmap-opacity': 0.7,
          'heatmap-color': [
            'interpolate',
            ['linear'],
            ['heatmap-density'],
            0,
            'rgba(0, 0, 0, 0)',
            0.15,
            '#3b4cc0',
            0.4,
            '#22a8f5',
            0.6,
            '#34d07a',
            0.8,
            '#ffd02e',
            1,
            '#ee4b2b',
          ],
        },
      });
      map.addLayer({
        id: 'runways',
        type: 'line',
        source: 'runways',
        minzoom: 8.5,
        layout: { 'line-cap': 'butt' },
        paint: {
          'line-color': '#ffffff',
          'line-opacity': 0.75,
          'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 8.5, 1, 12, 4, 15, 14],
        },
      });
      // Every airport: large ones from mid zoom, medium ones closer in.
      map.addLayer({
        id: 'airport-all',
        type: 'symbol',
        source: 'airport-all',
        // Big airports from far out, medium ones closer in, small fields only when near.
        filter: [
          'any',
          ['all', ['get', 'large'], ['>=', ['zoom'], 4.5]],
          ['all', ['!', ['get', 'small']], ['>=', ['zoom'], 7]],
          ['>=', ['zoom'], 9],
        ],
        layout: {
          'icon-image': 'airport-dot',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 4.5, 0.45, 9, 0.8],
          'icon-allow-overlap': true,
          'text-field': ['step', ['zoom'], '', 6, ['get', 'code']],
          'text-font': ['Noto Sans Regular'],
          'text-size': 10.5,
          'text-offset': [0, 0.7],
          'text-anchor': 'top',
          'text-optional': true,
        },
        paint: {
          'icon-opacity': 0.9,
          // White on a dark halo reads on every basemap, light ones included.
          'text-color': '#ffffff',
          'text-halo-color': 'rgba(0, 0, 0, 0.85)',
          'text-halo-width': 1.4,
        },
      });
      map.addLayer({
        id: 'airport-selected',
        type: 'circle',
        source: 'airport-selected',
        paint: {
          'circle-radius': 16,
          'circle-color': 'rgba(255, 255, 255, 0.08)',
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 1.5,
        },
      });
      map.addLayer({
        id: 'winds',
        type: 'symbol',
        source: 'winds',
        layout: {
          visibility: windsOn ? 'visible' : 'none',
          'icon-image': 'wind-arrow',
          'icon-rotate': ['get', 'to'],
          'icon-rotation-alignment': 'map',
          'icon-size': ['interpolate', ['linear'], ['get', 'kt'], 0, 0.55, 60, 0.95, 150, 1.5],
          'icon-allow-overlap': true,
          'text-field': ['concat', ['to-string', ['get', 'kt']], ' kt'],
          'text-font': ['Noto Sans Regular'],
          'text-size': 10,
          'text-offset': [0, 1.5],
          'text-anchor': 'top',
          'text-optional': true,
        },
        paint: {
          // Calm air stays quiet; the jet stream stands out.
          'icon-color': [
            'interpolate',
            ['linear'],
            ['get', 'kt'],
            0,
            '#7c8594',
            50,
            '#38bdf8',
            100,
            '#facc15',
            150,
            '#ef4444',
          ],
          'icon-opacity': 0.9,
          'text-color': '#ffffff',
          'text-halo-color': 'rgba(0, 0, 0, 0.85)',
          'text-halo-width': 1.2,
        },
      });
      map.addLayer({
        id: 'trails',
        type: 'line',
        source: 'trails',
        layout: { 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'c'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.2, 9, 2.2],
          'line-opacity': ['get', 'o'],
        },
      });
      map.addLayer({
        id: 'route',
        type: 'line',
        source: 'route',
        paint: {
          'line-color': '#ffffff',
          'line-width': 1.5,
          'line-opacity': 0.75,
          'line-dasharray': [2, 2.5],
        },
      });
      map.addLayer({
        id: 'track',
        type: 'line',
        source: 'track',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'c'], 'line-width': 2.5 },
      });
      map.addLayer({
        id: 'airports',
        type: 'symbol',
        source: 'airports',
        layout: {
          'text-field': ['get', 'code'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 12,
          'text-offset': [0, 0.9],
          'text-anchor': 'top',
          'text-allow-overlap': true,
          'icon-image': 'airport-dot',
          'icon-allow-overlap': true,
        },
        paint: {
          'text-color': '#ffffff',
          'text-halo-color': 'rgba(0, 0, 0, 0.9)',
          'text-halo-width': 1.6,
        },
      });
      map.addLayer({
        id: 'me',
        type: 'circle',
        source: 'me',
        paint: {
          'circle-radius': 6,
          'circle-color': '#38bdf8',
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2,
        },
      });
      map.addLayer({
        id: 'selected',
        type: 'circle',
        source: 'selected',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 12, 8, 22],
          'circle-color': 'rgba(61, 255, 122, 0.12)',
          'circle-stroke-color': '#3dff7a',
          'circle-stroke-width': 1.5,
        },
      });
      // Aircraft as 3D models at their real height, for tilted views and the cockpit.
      // The extrusion layer under them only draws the thin pole down to the ground.
      models = new Air3dLayer();
      map.addLayer(models);
      map.addSource('air3d', { type: 'geojson', data: EMPTY });
      map.addLayer({
        id: 'air3d',
        type: 'fill-extrusion',
        source: 'air3d',
        paint: {
          'fill-extrusion-color': ['get', 'c'],
          'fill-extrusion-base': ['get', 'b'],
          'fill-extrusion-height': ['get', 'h'],
          'fill-extrusion-opacity': 0.55,
          'fill-extrusion-vertical-gradient': false,
        },
      });
      map.addLayer({
        id: 'planes',
        type: 'symbol',
        source: 'planes',
        layout: {
          'icon-image': ['get', 'icon'],
          'icon-rotate': ['get', 'rot'],
          'icon-rotation-alignment': 'map',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 1, 0.55, 4, 0.75, 7, 1.05, 11, 1.35],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'symbol-sort-key': ['get', 'sort'],
          'text-field': initial.current.showLabels ? ['step', ['zoom'], '', 6, ['get', 'label']] : '',
          'text-font': ['Noto Sans Bold'],
          'text-size': 11.5,
          'text-offset': [1.1, 0.9],
          'text-anchor': 'top-left',
          'text-optional': true,
          'text-padding': 5,
        },
        paint: {
          'text-color': '#ffffff',
          'text-halo-color': 'rgba(0, 0, 0, 0.9)',
          'text-halo-width': 1.6,
        },
      });

      api.current?.setProjection(initial.current.projection === '3d');
      applyTerrain();
      if (windsOn) refreshWinds();
      if (initial.current.showWeather) api.current?.setWeather(true);
      if (initial.current.showAirspace) api.current?.setAirspace(true);
      updateNight();
      if (lastUser) api.current?.setUser(lastUser[0], lastUser[1]);
      if (cockpitRef.current) applyCockpit(true);
      dirty = false;
      markDirty();
      loadAirports()
        .then((airports) => {
          if (disposed) return;
          source('airport-all')?.setData({
            type: 'FeatureCollection',
            features: airports.map((airport) => ({
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [airport.lon, airport.lat] },
              properties: { code: airport.iata, large: airport.large, small: airport.small },
            })),
          });
          // An airport link or page opens before the list has loaded: go there once it has.
          // Later runs are basemap switches, which must not move the camera.
          api.current?.setAirport(selectedAirportRef.current, !airportShownRef.current);
          airportShownRef.current = true;
        })
        .catch((error) => console.warn(error));
      loadRunways()
        .then((byCode) => {
          if (disposed) return;
          const features: GeoJSON.Feature[] = [];
          for (const runways of byCode.values()) {
            for (const runway of runways) {
              features.push({
                type: 'Feature',
                geometry: {
                  type: 'LineString',
                  coordinates: [
                    [runway.lowEnd[1], runway.lowEnd[0]],
                    [runway.highEnd[1], runway.highEnd[0]],
                  ],
                },
                properties: {},
              });
            }
          }
          source('runways')?.setData({ type: 'FeatureCollection', features });
        })
        .catch((error) => console.warn(error));
      schedule(0);
    }

    function source(id: string) {
      // getSource throws while a style is being swapped or after the map is torn down;
      // a timer firing in that window should skip a beat, not crash.
      try {
        return map.getSource(id) as GeoJSONSource | undefined;
      } catch {
        return undefined;
      }
    }

    // ---- Per-tick rebuild -------------------------------------------------------
    function rebuild() {
      const nowS = flightStore.now() / 1000;
      tickS = nowS;
      const zoom = map.getZoom();
      const planes = flightStore.planes;
      const selected = flightStore.get(selectedRef.current);

      // Only cull to the viewport once zoomed in; a globe's bounds are not a rectangle.
      let west = -Infinity;
      let east = Infinity;
      let south = -90;
      let north = 90;
      if (zoom >= 4.5) {
        const b = map.getBounds();
        const padLon = (b.getEast() - b.getWest()) * 0.25;
        const padLat = (b.getNorth() - b.getSouth()) * 0.25;
        west = b.getWest() - padLon;
        east = b.getEast() + padLon;
        south = b.getSouth() - padLat;
        north = b.getNorth() + padLat;
      }
      const centerLon = map.getCenter().lng;

      // At world zoom thousands of icons would pile into a blob, so keep the highest
      // priority aircraft per ~14 px cell. The pick is stable, so nothing flickers.
      const cellDeg = zoom < 5.5 ? (360 / (512 * 2 ** zoom)) * 18 : 0;
      const cells = cellDeg ? new Map<number, Plane>() : null;
      const shown: Plane[] = [];

      for (let i = 0; i < planes.length; i++) {
        const p = planes[i];
        advance(p, nowS);
        if (!visible(p)) continue;
        if (p.clat < south || p.clat > north) continue;
        if (east !== Infinity) {
          const lon = unwrap(p.clon, centerLon);
          if (lon < west || lon > east) continue;
        }

        if (cells && p !== selected && !p.emergency) {
          const key = Math.floor((p.clat + 90) / cellDeg) * 100000 + Math.floor((p.clon + 180) / cellDeg);
          const held = cells.get(key);
          if (!held || priority(p) > priority(held)) cells.set(key, p);
        } else {
          shown.push(p);
        }
      }
      if (cells) for (const p of cells.values()) shown.push(p);

      const withTrails = settingsRef.current.showTrails && zoom >= 4;
      // Trails cover more flight time when zoomed out, so a cruising jet's trail keeps a
      // steady length on screen; slower aircraft get shorter ones. Icons grow as you zoom
      // in, so the trail grows too, from 18 px to 170, or it would hide under them.
      const metersPerPixel = 78271.5 / 2 ** zoom;
      const trailPx = Math.min(170, 18 + Math.max(0, zoom - 5) * 30);
      const trailS = (trailPx * metersPerPixel) / 230;

      const features: GeoJSON.Feature[] = [];
      const trails: GeoJSON.Feature[] = [];

      for (const p of shown) {
        const key = colorKey(p);
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [p.clon, p.clat] },
          properties: {
            hex: p.hex,
            icon: iconName(p.cls, key),
            rot: ICONS[p.cls].rotates ? p.ctrack : 0,
            label: p.callsign,
            sort: p === selected ? 99999 : priority(p),
          },
        });

        if (withTrails && !p.ground && p.gs > 30) {
          // Bent into an arc while the aircraft turns, capped so a long trail at a wide
          // zoom never winds into a spiral. Three pieces, fading towards the tail.
          const seconds = trailS * Math.cos(p.clat * DEG);
          let rate = turnRate(p, nowS);
          if (Math.abs(rate * seconds) > 150) rate = (Math.sign(rate) * 150) / seconds;
          const steps = Math.abs(rate * seconds) > 4 ? 6 : 3;
          const path = arcBehind(p.clat, p.clon, p.ctrack, p.gs, rate, seconds, steps);
          const per = steps / 3;
          for (let band = 0; band < 3; band++) {
            trails.push({
              type: 'Feature',
              geometry: { type: 'LineString', coordinates: path.slice(band * per, (band + 1) * per + 1) },
              properties: { c: ICON_COLORS[key], o: TRAIL_FADE[band] },
            });
          }
        }
      }

      onScreen = shown.map((p) => p.hex);

      if (settingsRef.current.showHeatmap && nowS - lastHeat > 5) {
        lastHeat = nowS;
        const points: GeoJSON.Feature[] = [];
        for (const p of planes) {
          if (p.ground || p.estimated || !visible(p)) continue;
          points.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [p.clon, p.clat] },
            properties: {},
          });
        }
        source('heat')?.setData({ type: 'FeatureCollection', features: points });
      }
      source('planes')?.setData({ type: 'FeatureCollection', features });
      source('trails')?.setData({ type: 'FeatureCollection', features: trails });
      rebuildAir3d(shown, selected, zoom);
      rebuildSelection(selected);

      // While circling, the orbit loop keeps the camera on the aircraft itself.
      if (selected && followRef.current && !cockpitRef.current && !orbiting && !map.isMoving()) {
        map.easeTo({
          center: [selected.clon, selected.clat],
          duration: interval(),
          easing: (t) => t,
          padding: sidePadding(),
        });
      }
    }

    let air3dShown = false;
    let models: Air3dLayer | null = null;
    /** Smoothed bank per aircraft, worked out from how fast its track is turning. */
    const attitude = new Map<string, { track: number; t: number; rate: number; bank: number }>();

    function attitudeOf(p: Plane) {
      let a = attitude.get(p.hex);
      if (!a) {
        a = { track: p.track, t: p.t, rate: 0, bank: 0 };
        attitude.set(p.hex, a);
      }
      if (p.t > a.t + 0.5) {
        const turned = ((p.track - a.track + 540) % 360) - 180;
        // Reports far apart say nothing about how tight the turn was.
        a.rate = p.t - a.t < 60 ? turned / (p.t - a.t) : 0; // degrees per second
        a.track = p.track;
        a.t = p.t;
      }
      return a;
    }

    /** Degrees per second, right positive; zero once the last report is too old to trust. */
    function turnRate(p: Plane, nowS: number): number {
      const a = attitudeOf(p);
      return nowS - a.t > 45 || Math.abs(a.rate) < 0.2 ? 0 : Math.max(-4, Math.min(4, a.rate));
    }

    function bankOf(p: Plane): number {
      const a = attitudeOf(p);
      // A coordinated turn: tan(bank) = speed × turn rate / g.
      const wanted = p.ground
        ? 0
        : Math.max(-35, Math.min(35, Math.atan((p.gs * a.rate * DEG) / 9.81) / DEG));
      a.bank += (wanted - a.bank) * 0.2;
      return a.bank;
    }

    /**
     * Flat icons sit on the ground, which reads wrong once the view is tilted. There,
     * and in the cockpit, each aircraft is also drawn as a 3D model at its real height
     * on a thin pole, scaled up so it stays visible at a distance.
     */
    function rebuildAir3d(shown: Plane[], selected: Plane | undefined, zoom: number) {
      const inCockpit = cockpitRef.current && eye;
      if (!inCockpit && (map.getPitch() < 40 || zoom < 7)) {
        if (air3dShown) {
          source('air3d')?.setData(EMPTY);
          models?.set([0, 0], []);
          attitude.clear();
        }
        air3dShown = false;
        return;
      }
      air3dShown = true;
      const center = map.getCenter();
      const fromLat = inCockpit ? eye!.lat : center.lat;
      const fromLon = inCockpit ? eye!.lon : center.lng;
      const perLon = METERS_PER_DEG * Math.max(Math.cos(fromLat * DEG), 0.01);
      // On the map every model is about 34 px wide; in the cockpit it grows with distance.
      const mapSpan = (78271.5 / 2 ** zoom) * Math.cos(fromLat * DEG) * 34;

      const near: { p: Plane; d: number; east: number; north: number }[] = [];
      for (const p of shown) {
        if (inCockpit && p === selected) continue;
        const east = (unwrap(p.clon, fromLon) - fromLon) * perLon;
        const north = (p.clat - fromLat) * METERS_PER_DEG;
        const d = Math.hypot(east, north);
        if (d > 300_000) continue;
        near.push({ p, d, east, north });
      }
      near.sort((a, b) => a.d - b.d);

      const items: Air3dItem[] = [];
      const poles: GeoJSON.Feature[] = [];
      for (const { p, d, east, north } of near.slice(0, 300)) {
        const span = MODEL_SPAN[p.cls];
        const scale = inCockpit
          ? Math.min(Math.max(1.5, (d * 0.02) / span), 6000 / span)
          : Math.max(1, mapSpan / span);
        const ground = groundAt(p.clon, p.clat);
        const color = ICON_COLORS[colorKey(p)];
        // Far aircraft sit lower as the Earth curves away from where we measure from.
        const drop = (d * d) / (2 * 6_371_000);
        const up = (p.ground ? ground + 1 : Math.max(p.calt, ground + 15)) - drop;
        items.push({
          cls: p.cls,
          east,
          north,
          up,
          heading: p.ctrack,
          pitch: p.ground || p.gs < 20 ? 0 : Math.max(-12, Math.min(15, Math.atan2(p.vrate, p.gs) / DEG)),
          bank: bankOf(p),
          scale,
          color,
        });

        if (!p.ground) {
          const half = span * scale * 0.012;
          const dLat = half / METERS_PER_DEG;
          const dLon = half / (METERS_PER_DEG * Math.max(Math.cos(p.clat * DEG), 0.01));
          poles.push({
            type: 'Feature',
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [p.clon - dLon, p.clat - dLat],
                  [p.clon + dLon, p.clat - dLat],
                  [p.clon + dLon, p.clat + dLat],
                  [p.clon - dLon, p.clat + dLat],
                  [p.clon - dLon, p.clat - dLat],
                ],
              ],
            },
            // Extrusions stand on the terrain, so take the ground's height back off.
            properties: { c: color, b: 0, h: Math.max(p.calt - ground, 20) },
          });
        }
      }

      // Seen from outside, the aircraft we are riding is drawn too, at its true size.
      if (inCockpit && look.outside && selected) {
        items.push({
          cls: selected.cls,
          east: 0,
          north: 0,
          up: Math.max(selected.ground ? 0 : eye!.alt, groundAt(eye!.lon, eye!.lat) + 2),
          heading: eye!.heading,
          pitch: selected.ground ? 0 : Math.max(-12, Math.min(15, Math.atan2(selected.vrate, Math.max(selected.gs, 1)) / DEG)),
          bank: bankOf(selected),
          scale: 1,
          color: '#f4f4f5',
        });
      }

      models?.set([fromLon, fromLat], items);
      source('air3d')?.setData({ type: 'FeatureCollection', features: poles });
    }

    let smoothed: { path: unknown; n: number; features: GeoJSON.Feature[] } = { path: null, n: 0, features: [] };

    function rebuildSelection(plane: Plane | undefined) {
      if (!plane) {
        source('selected')?.setData(EMPTY);
        source('track')?.setData(EMPTY);
        source('route')?.setData(EMPTY);
        source('airports')?.setData(EMPTY);
        return;
      }

      source('selected')?.setData({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [plane.clon, plane.clat] },
        properties: {},
      });

      // Flown path, one segment per waypoint pair, coloured by the altitude it was flown at.
      const track = flightStore.track;
      let segments: GeoJSON.Feature[] = [];
      if (track && track.hex === plane.hex && track.path.length > 0) {
        const n = track.path.length;
        // Waypoints with the aircraft's live position on the end, longitudes unwrapped.
        const points: [number, number][] = [];
        let prevLon = track.path[0][1];
        for (let i = 0; i <= n; i++) {
          prevLon = unwrap(i === n ? plane.clon : track.path[i][1], prevLon);
          points.push([prevLon, i === n ? plane.clat : track.path[i][0]]);
        }
        const feature = (coordinates: [number, number][], alt: number): GeoJSON.Feature => ({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates },
          properties: { c: ICON_COLORS[altitudeColorKey(alt)] },
        });
        // Corners are rounded. Only the last two segments bend with the moving aircraft,
        // so the rest is worked out once per track rather than on every frame.
        const fixed = Math.max(0, n - 2);
        if (smoothed.path !== track.path || smoothed.n !== n) {
          smoothed = {
            path: track.path,
            n,
            features: smoothPath(points.slice(0, fixed + 2))
              .slice(0, fixed)
              .map((piece, i) => feature(piece, track.path[i + 1][2])),
          };
        }
        const tail = smoothPath(points.slice(Math.max(0, fixed - 1)));
        segments = smoothed.features.concat(
          tail.slice(fixed > 0 ? 1 : 0).map((piece, k) => {
            const i = fixed + k; // segment from waypoint i to i + 1
            return feature(piece, i + 1 === n ? plane.calt : track.path[i + 1][2]);
          })
        );
      }
      source('track')?.setData({ type: 'FeatureCollection', features: segments });

      const route = flightStore.route?.hex === plane.hex ? flightStore.route : null;
      source('airports')?.setData({
        type: 'FeatureCollection',
        features: route
          ? [route.origin, route.destination].map((airport) => ({
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [airport.lon, airport.lat] },
              properties: { code: airport.code },
            }))
          : [],
      });
      source('route')?.setData(
        route
          ? {
              type: 'Feature',
              geometry: {
                type: 'LineString',
                coordinates: greatCircle(
                  plane.clat,
                  plane.clon,
                  route.destination.lat,
                  route.destination.lon,
                  64
                ),
              },
              properties: {},
            }
          : EMPTY
      );
    }

    // ---- Day and night ---------------------------------------------------------
    /** Polygon covering the half of the Earth the sun is not shining on, right now. */
    function updateNight() {
      const now = flightStore.now();
      const date = new Date(now);
      const dayOfYear = (now - Date.UTC(date.getUTCFullYear(), 0, 0)) / 86_400_000;
      const declination = -23.44 * Math.cos(((2 * Math.PI) / 365) * (dayOfYear + 10));
      const sunLon = (12 - (date.getUTCHours() + date.getUTCMinutes() / 60)) * 15;
      // Avoid dividing by zero on the equinoxes.
      const tanDec = Math.tan((Math.abs(declination) < 0.1 ? 0.1 : declination) * DEG);

      const ring: [number, number][] = [];
      for (let lon = -180; lon <= 180; lon += 2) {
        ring.push([lon, Math.atan(-Math.cos((lon - sunLon) * DEG) / tanDec) / DEG]);
      }
      // Close the shape over whichever pole is in polar night.
      const darkPole = declination > 0 ? -85 : 85;
      ring.push([180, darkPole], [-180, darkPole], ring[0]);

      source('night')?.setData({
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [ring] },
        properties: {},
      });
    }
    const nightTimer = setInterval(() => ready && updateNight(), 60_000);

    /**
     * How often to redraw. The cost is the number of aircraft sent to the map, so the
     * fewer are in view the smoother they move: 20 fps when zoomed in on an airport,
     * once a second for the whole world, where a second of flight is far under a pixel.
     */
    function interval() {
      const n = onScreen.length;
      if (n <= 400) return 50;
      if (n <= 1200) return 120;
      if (n <= 3000) return 300;
      return 1000;
    }

    function schedule(ms: number) {
      if (disposed) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        if (ready && !contextLost && document.visibilityState !== 'hidden') {
          try {
            rebuild();
          } catch (error) {
            // One bad frame must not stop the loop; the next tick tries again.
            console.warn('map rebuild:', error);
          }
        }
        dirty = false;
        schedule(interval());
      }, ms);
    }

    function markDirty() {
      if (dirty) return;
      dirty = true;
      schedule(0);
    }

    // ---- Interaction ------------------------------------------------------------
    function planeAt(point: maplibregl.Point): string | null {
      if (!ready) return null;
      const hits = map.queryRenderedFeatures(
        [
          [point.x - 7, point.y - 7],
          [point.x + 7, point.y + 7],
        ],
        { layers: ['planes'] }
      );
      if (hits.length === 0) return null;
      // Several icons can be under the cursor; take the closest one.
      let best = hits[0];
      let bestD = Infinity;
      for (const hit of hits) {
        const [lon, lat] = (hit.geometry as GeoJSON.Point).coordinates;
        const at = map.project([lon, lat]);
        const d = (at.x - point.x) ** 2 + (at.y - point.y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = hit;
        }
      }
      return (best.properties?.hex as string) ?? null;
    }

    function setHovered(hex: string | null) {
      if (hex === hoveredRef.current) return;
      hoveredRef.current = hex;
      setHoveredPlane(hex);
      map.getCanvas().style.cursor = hex ? 'pointer' : '';
      markDirty();
    }

    function airportAt(point: maplibregl.Point): string | null {
      if (!ready) return null;
      const hits = map.queryRenderedFeatures(
        [
          [point.x - 8, point.y - 8],
          [point.x + 8, point.y + 8],
        ],
        { layers: ['airport-all'] }
      );
      return (hits[0]?.properties?.code as string) ?? null;
    }

    map.on('mousemove', (e) => {
      const hex = planeAt(e.point);
      setHovered(hex);
      if (!hex) map.getCanvas().style.cursor = airportAt(e.point) ? 'pointer' : '';
    });
    map.on('mouseout', () => setHovered(null));
    map.on('click', (e) => {
      const hex = planeAt(e.point);
      if (hex) {
        setSelectedPlane(hex);
        return;
      }
      const code = airportAt(e.point);
      if (code) selectAirport(code);
    });
    // Dragging the map means the visitor wants to look elsewhere.
    map.on('dragstart', () => setFollow(false));

    // ---- Orbit -------------------------------------------------------------------
    // Hands-off viewing: far out the globe turns under the camera; closer in, the camera
    // tilts and circles whatever is at the centre (or the followed aircraft).
    let orbiting = false;
    let orbitFrame = 0;
    let orbitLast = 0;
    function orbitStep(now: number) {
      orbitFrame = requestAnimationFrame(orbitStep);
      const dt = Math.min(0.1, (now - orbitLast) / 1000);
      orbitLast = now;
      // A flight to a new selection is under way: let it finish, then carry on.
      if (map.isEasing()) return;
      const followed =
        followRef.current && selectedRef.current ? flightStore.get(selectedRef.current) : undefined;
      if (!followed && map.getZoom() < 4.5) {
        const center = map.getCenter();
        map.jumpTo({ center: [center.lng + 3 * dt, center.lat] });
        return;
      }
      const pitch = map.getPitch();
      map.jumpTo({
        bearing: map.getBearing() + 5 * dt,
        pitch: pitch < 50 ? Math.min(50, pitch + 30 * dt) : pitch,
        ...(followed ? { center: [followed.clon, followed.clat] as [number, number] } : {}),
      });
    }
    function applyOrbit(on: boolean) {
      if (on === orbiting) return;
      orbiting = on;
      if (orbitFrame) cancelAnimationFrame(orbitFrame);
      orbitFrame = 0;
      if (on) {
        orbitLast = performance.now();
        orbitFrame = requestAnimationFrame(orbitStep);
      }
    }
    // Touching the map takes the controls back.
    const stopOrbit = () => {
      if (orbiting) setOrbit(false);
    };
    el.addEventListener('pointerdown', stopOrbit);
    el.addEventListener('wheel', stopOrbit, { passive: true });
    map.on('moveend', () => {
      const center = map.getCenter();
      flightStore.lensCenter =
        map.getZoom() >= 5 ? { lat: center.lat, lon: center.lng } : null;
      if (windsOn && !cockpitRef.current) refreshWinds();
      markDirty();
    });

    // Keep the aircraft clear of the detail panel on the left and the table on the right.
    const sidePadding = () =>
      window.innerWidth >= 1024
        ? { left: 360, right: listOpenRef.current ? 460 : 20, top: 70, bottom: 80 }
        : // An object, not undefined: the map reads its fields without checking.
          { left: 0, right: 0, top: 0, bottom: 0 };

    /** Fetch winds for what is in view. Debounced, since every pan would otherwise ask again. */
    function refreshWinds() {
      if (windsTimer) clearTimeout(windsTimer);
      windsTimer = setTimeout(() => {
        if (disposed || !ready || !windsOn) return;
        const zoom = map.getZoom();
        const center = map.getCenter();
        // A globe has no rectangular bounds, so size the box from the zoom instead.
        const canvas = map.getCanvas();
        const lonSpan = Math.min(360, (360 / 2 ** zoom) * (canvas.clientWidth / 512) * 1.1);
        const latSpan = Math.min(160, lonSpan * (canvas.clientHeight / Math.max(canvas.clientWidth, 1)));
        windGrid(
          center.lat - latSpan / 2,
          center.lat + latSpan / 2,
          center.lng - lonSpan / 2,
          center.lng + lonSpan / 2
        )
          .then((winds) => {
            if (disposed || !windsOn) return;
            source('winds')?.setData({
              type: 'FeatureCollection',
              features: winds.map((wind) => ({
                type: 'Feature',
                geometry: { type: 'Point', coordinates: [wind.lon, wind.lat] },
                properties: { kt: Math.round(wind.kt), to: (wind.from + 180) % 360 },
              })),
            });
          })
          .catch((error) => console.warn(error));
      }, 400);
    }

    /** A sky for tilted views: dusk on the dark maps, daylight on the bright ones. */
    function skyFor(globe: boolean): maplibregl.SkySpecification {
      const day = currentStyle === 'light' || currentStyle === 'streets' || currentStyle === 'satellite';
      return {
        'sky-color': day ? '#3f8fe0' : '#070d1c',
        'horizon-color': day ? '#d5e6f7' : '#3a557d',
        'fog-color': day ? '#dbe6f0' : '#141c2b',
        'sky-horizon-blend': 0.7,
        'horizon-fog-blend': 0.7,
        'fog-ground-blend': 0.35,
        // The glow only makes sense around a globe, and fades out as you zoom in.
        'atmosphere-blend': globe ? ['interpolate', ['linear'], ['zoom'], 0, 1, 4, 1, 6.5, 0] : 0,
      };
    }

    /** Relief is on when asked for, and always in the cockpit, where it is the view. */
    function applyTerrain() {
      if (!ready) return;
      const on = terrainRef.current || cockpitRef.current;
      try {
        map.setTerrain(on ? { source: 'dem', exaggeration: 1.2 } : null);
        for (const id of ['hillshade', 'buildings-3d']) {
          if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
        }
      } catch (error) {
        console.warn('terrain:', error);
      }
    }

    // ---- Cockpit ----------------------------------------------------------------
    // The camera sits where the aircraft is, at its real height, looking along its track.
    let cockpitFrame = 0;
    let eye: { lat: number; lon: number; alt: number; heading: number; at: number } | null = null;
    let before: { zoom: number; pitch: number; bearing: number } | null = null;
    /** Where the head is turned, degrees: yaw right of the nose, and down from straight ahead. */
    const look = { yaw: 0, down: 0, toYaw: 0, toDown: 0, outside: false };
    const setLook = (yaw: number, down: number) => {
      look.toYaw = Math.max(-175, Math.min(175, yaw));
      look.toDown = Math.max(-8, Math.min(70, down));
    };
    const HANDLERS = ['dragPan', 'dragRotate', 'scrollZoom', 'touchZoomRotate', 'doubleClickZoom', 'keyboard'] as const;

    function groundAt(lon: number, lat: number): number {
      try {
        const terrain = map.terrain;
        if (!terrain) return 0;
        const h = terrain.getElevationForLngLatZoom(new maplibregl.LngLat(lon, lat), map.transform.tileZoom);
        return Number.isFinite(h) ? Math.max(h, 0) : 0;
      } catch {
        return 0;
      }
    }

    function cockpitStep() {
      cockpitFrame = 0;
      if (disposed || !cockpitRef.current) return;
      cockpitFrame = requestAnimationFrame(cockpitStep);
      const plane = flightStore.get(selectedRef.current);
      if (!ready || contextLost || !plane) return;

      advance(plane, flightStore.now() / 1000);
      const now = performance.now();
      if (!eye) {
        eye = { lat: plane.clat, lon: plane.clon, alt: plane.calt, heading: plane.ctrack, at: now };
      } else {
        // Ease towards the aircraft so a fresh position report glides instead of jumping.
        const k = 1 - Math.exp(-Math.min((now - eye.at) / 1000, 0.25) * 2.5);
        eye.at = now;
        eye.lat += (plane.clat - eye.lat) * k;
        eye.lon += (unwrap(plane.clon, eye.lon) - eye.lon) * k;
        eye.alt += (plane.calt - eye.alt) * k;
        eye.heading += ((((plane.ctrack - eye.heading) % 360) + 540) % 360 - 180) * k;
      }

      look.yaw += (look.toYaw - look.yaw) * 0.15;
      look.down += (look.toDown - look.down) * 0.15;

      const ground = groundAt(eye.lon, eye.lat);

      if (look.outside) {
        // Chase view: the camera trails the aircraft and looks at it; dragging orbits.
        const size = MODEL_SPAN[plane.cls];
        const back = Math.max(size * 3.2, 40);
        const planeAlt = Math.max(plane.ground ? 0 : eye.alt, ground + 2);
        const at = destination(eye.lat, eye.lon, eye.heading + 180 + look.yaw, back);
        const camAlt = Math.max(planeAlt + back * (0.22 + look.down / 70), groundAt(at.lon, at.lat) + 4);
        try {
          map.jumpTo(
            map.calculateCameraOptionsFromTo(
              new maplibregl.LngLat(at.lon, at.lat),
              camAlt,
              new maplibregl.LngLat(eye.lon, eye.lat),
              planeAlt
            )
          );
        } catch (error) {
          console.warn('cockpit:', error);
        }
        return;
      }

      const altitude = Math.max(plane.ground ? 0 : eye.alt, ground + 35);
      const height = altitude - ground;
      // Look further ahead the higher we are, without asking for more tilt than the map
      // has; turning the head down shortens that distance.
      const level = Math.atan2(Math.min(Math.max(height * 6, 2500), height * 9), height) / DEG;
      const tilt = Math.max(12, Math.min(84, level - look.down));
      const ahead = height * Math.tan(tilt * DEG);
      const target = destination(eye.lat, eye.lon, eye.heading + look.yaw, ahead);
      try {
        map.jumpTo(
          map.calculateCameraOptionsFromTo(
            new maplibregl.LngLat(eye.lon, eye.lat),
            altitude,
            new maplibregl.LngLat(target.lon, target.lat),
            groundAt(target.lon, target.lat)
          )
        );
      } catch (error) {
        console.warn('cockpit:', error);
      }
    }

    function applyCockpit(on: boolean) {
      if (!ready) return;
      applyTerrain();
      api.current?.setAirspace(airspaceOn);
      if (on) {
        if (cockpitFrame) return;
        before ??= { zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
        eye = null;
        look.yaw = look.down = look.toYaw = look.toDown = 0;
        look.outside = false;
        // The flat icons and their labels sit on the ground; the 3D aircraft replace them.
        for (const id of ['planes', 'trails', 'selected']) {
          if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
        }
        map.getCanvas().style.cursor = 'grab';
        map.stop();
        map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
        // Otherwise the map pins the view's centre to the ground and moves the camera with it.
        map.setCenterClampedToGround(false);
        // The camera can sit a few dozen metres from its subject, far closer than map zoom allows.
        map.setMaxZoom(22);
        for (const name of HANDLERS) map[name].disable();
        cockpitFrame = requestAnimationFrame(cockpitStep);
        return;
      }
      if (cockpitFrame) cancelAnimationFrame(cockpitFrame);
      cockpitFrame = 0;
      for (const name of HANDLERS) map[name].enable();
      map.setCenterClampedToGround(true);
      map.setMaxZoom(17);
      for (const id of ['planes', 'trails', 'selected']) {
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible');
      }
      map.getCanvas().style.cursor = '';
      eye = null;
      if (!before) return;
      const plane = flightStore.get(selectedRef.current);
      map.easeTo({
        ...(plane ? { center: [plane.clon, plane.clat] as [number, number] } : {}),
        zoom: Math.min(before.zoom, 9),
        pitch: before.pitch,
        bearing: before.bearing,
        duration: 1200,
        padding: sidePadding(),
      });
      before = null;
    }

    api.current = {
      markDirty,
      setTerrain: () => applyTerrain(),
      setWinds: (on) => {
        windsOn = on;
        if (!ready) return;
        if (map.getLayer('winds')) map.setLayoutProperty('winds', 'visibility', on ? 'visible' : 'none');
        if (on) refreshWinds();
      },
      setCockpit: applyCockpit,
      setOrbit: applyOrbit,
      flyToPlane: (hex) => {
        const plane = flightStore.get(hex);
        if (!plane || cockpitRef.current) return;
        advance(plane, flightStore.now() / 1000);
        map.flyTo({
          center: [plane.clon, plane.clat],
          zoom: Math.max(map.getZoom(), 5.5),
          duration: 1400,
          padding: sidePadding(),
        });
      },
      flyTo: (lat, lon, zoom) => map.flyTo({ center: [lon, lat], zoom, duration: 1600 }),
      setProjection: (globe) => {
        if (!ready) return;
        map.setProjection({ type: globe ? 'globe' : 'mercator' });
        map.setSky(skyFor(globe));
      },
      setStyle: (key) => {
        if (key === currentStyle) return;
        currentStyle = key;
        ready = false;
        map.setStyle(styleFor(key), { diff: false });
      },
      setEnglishNames: (on) => {
        if (ready) localize(on);
      },
      setAirport: (code, fly = true) => {
        if (!ready) return;
        const airport = code ? airportsByCode.get(code) : undefined;
        source('airport-selected')?.setData(
          airport
            ? {
                type: 'Feature',
                geometry: { type: 'Point', coordinates: [airport.lon, airport.lat] },
                properties: {},
              }
            : EMPTY
        );
        if (airport && fly) {
          map.flyTo({
            center: [airport.lon, airport.lat],
            zoom: Math.max(map.getZoom(), 8.5),
            duration: 1400,
            padding: sidePadding(),
          });
        }
      },
      setAirspace: (on) => {
        airspaceOn = on;
        if (!ready) return;
        // Flat airspace tiles smear into bands when seen edge-on from the cockpit.
        if (cockpitRef.current) on = false;
        if (map.getLayer('airspace')) {
          map.setLayoutProperty('airspace', 'visibility', on ? 'visible' : 'none');
          return;
        }
        if (!on) return;
        // Tiles come through our own route, which holds the OpenAIP key.
        map.addSource('airspace', {
          type: 'raster',
          tiles: [`${window.location.origin}/api/airspace/{z}/{x}/{y}`],
          tileSize: 256,
          minzoom: 4,
          maxzoom: 14,
          attribution: 'Airspace: openAIP',
        });
        map.addLayer(
          { id: 'airspace', type: 'raster', source: 'airspace', paint: { 'raster-opacity': 0.85 } },
          'night'
        );
      },
      setHeatmap: (on) => {
        if (on) lastHeat = 0; // fill it on the next rebuild instead of waiting out the timer
        if (map.getLayer('heat')) {
          map.setLayoutProperty('heat', 'visibility', on ? 'visible' : 'none');
        }
      },
      setDayNight: (on) => {
        if (map.getLayer('night')) {
          map.setLayoutProperty('night', 'visibility', on ? 'visible' : 'none');
        }
      },
      setLabels: (on) => {
        if (map.getLayer('planes')) {
          map.setLayoutProperty(
            'planes',
            'text-field',
            on ? ['step', ['zoom'], '', 6, ['get', 'label']] : ''
          );
        }
      },
      setUser: (lat, lon) => {
        lastUser = [lat, lon];
        if (!ready) return;
        source('me')?.setData({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [lon, lat] },
          properties: {},
        });
      },
      setWeather: (on) => {
        if (!ready) return;
        if (map.getLayer('weather')) {
          map.setLayoutProperty('weather', 'visibility', on ? 'visible' : 'none');
          return;
        }
        if (!on || weatherRequested) return;
        weatherRequested = true;
        // RainViewer publishes the latest radar composite as plain raster tiles.
        fetch('https://api.rainviewer.com/public/weather-maps.json')
          .then((res) => res.json())
          .then((data) => {
            const frame = data?.radar?.past?.at(-1);
            if (disposed || !frame || map.getLayer('weather')) return;
            map.addSource('weather', {
              type: 'raster',
              tiles: [`${data.host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`],
              tileSize: 256,
              maxzoom: 7,
              attribution: 'Radar: RainViewer',
            });
            map.addLayer(
              { id: 'weather', type: 'raster', source: 'weather', paint: { 'raster-opacity': 0.55 } },
              'trails'
            );
          })
          .catch((error) => {
            weatherRequested = false;
            console.warn('weather:', error);
          });
      },
    };

    // Drag to look around from the cockpit, the way street-level viewers work.
    let dragFrom: { x: number; y: number; yaw: number; down: number } | null = null;
    const onPointerDown = (event: PointerEvent) => {
      if (!cockpitRef.current) return;
      dragFrom = { x: event.clientX, y: event.clientY, yaw: look.toYaw, down: look.toDown };
      el.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!dragFrom || !cockpitRef.current) return;
      setLook(
        dragFrom.yaw - (event.clientX - dragFrom.x) * 0.18,
        dragFrom.down - (event.clientY - dragFrom.y) * 0.14
      );
    };
    const onPointerUp = () => {
      dragFrom = null;
    };
    const onDoubleClick = () => {
      if (cockpitRef.current) setLook(0, 0);
    };
    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onPointerUp);
    el.addEventListener('dblclick', onDoubleClick);
    mapBus.look = (yaw, down, relative) =>
      relative ? setLook(look.toYaw + yaw, look.toDown + down) : setLook(yaw, down);
    mapBus.outside = (on) => {
      look.outside = on;
      setLook(0, 0);
      markDirty();
    };

    mapBus.zoomIn = () => map.zoomIn();
    mapBus.zoomOut = () => map.zoomOut();
    mapBus.resetNorth = () => map.easeTo({ bearing: 0, pitch: 0 });
    mapBus.goHome = () => map.flyTo({ center: [-35, 38], zoom: 2.3, bearing: 0, pitch: 0 });
    mapBus.onScreen = () => onScreen;
    mapBus.getView = () => {
      const center = map.getCenter();
      return { lat: center.lat, lon: center.lng, zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
    };
    mapBus.flyTo = (lat, lon, zoom) => map.flyTo({ center: [lon, lat], zoom, duration: 1600 });

    // The browser can take the graphics context away mid-session (driver reset, memory
    // pressure, a sleeping laptop). MapLibre redraws by itself once it is given back.
    const canvasEl = map.getCanvas();
    const onContextLost = () => {
      contextLost = true;
      setMapFailed(true);
    };
    const onContextRestored = () => {
      contextLost = false;
      setMapFailed(false);
      markDirty();
    };
    canvasEl.addEventListener('webglcontextlost', onContextLost);
    canvasEl.addEventListener('webglcontextrestored', onContextRestored);

    map.on('style.load', setup);

    const unsubscribe = flightStore.subscribe(() => {
      markDirty();
      if (!loaded && flightStore.planes.length > 0) {
        loaded = true;
        setIsLoading(false);
      }
    });
    if (flightStore.planes.length > 0) {
      loaded = true;
      setIsLoading(false);
    }

    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      if (cockpitFrame) cancelAnimationFrame(cockpitFrame);
      if (windsTimer) clearTimeout(windsTimer);
      clearInterval(nightTimer);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onPointerUp);
      el.removeEventListener('dblclick', onDoubleClick);
      mapBus.look = mapBus.outside = undefined;
      applyOrbit(false);
      el.removeEventListener('pointerdown', stopOrbit);
      el.removeEventListener('wheel', stopOrbit);
      canvasEl.removeEventListener('webglcontextlost', onContextLost);
      canvasEl.removeEventListener('webglcontextrestored', onContextRestored);
      unsubscribe();
      api.current = null;
      mapBus.zoomIn = mapBus.zoomOut = mapBus.resetNorth = undefined;
      mapBus.goHome = mapBus.onScreen = mapBus.flyTo = mapBus.getView = undefined;
      flightStore.lensCenter = null;
      map.remove();
    };
  }, [setIsLoading, setSelectedPlane, setHoveredPlane, setFollow, setOrbit, selectAirport]);

  // Selection → camera.
  useEffect(() => {
    selectedRef.current = selectedHex;
    flightStore.pinned = selectedHex;
    api.current?.markDirty();
    if (selectedHex) api.current?.flyToPlane(selectedHex);
  }, [selectedHex]);

  useEffect(() => {
    listOpenRef.current = showList;
  }, [showList]);

  useEffect(() => {
    followRef.current = follow;
    if (follow && selectedRef.current) api.current?.flyToPlane(selectedRef.current);
  }, [follow]);

  useEffect(() => {
    cockpitRef.current = cockpit && Boolean(selectedHex);
    api.current?.setCockpit(cockpitRef.current);
    if (cockpit) setFollow(false);
  }, [cockpit, selectedHex, setFollow]);

  useEffect(() => {
    api.current?.setWinds(showWinds);
  }, [showWinds]);

  useEffect(() => {
    terrainRef.current = showTerrain;
    api.current?.setTerrain(showTerrain);
  }, [showTerrain]);

  useEffect(() => {
    if (!userLocation) return;
    api.current?.setUser(userLocation.lat, userLocation.lon);
    api.current?.flyTo(userLocation.lat, userLocation.lon, 8);
  }, [userLocation]);

  useEffect(() => {
    settingsRef.current = {
      colorByAltitude,
      showGround,
      militaryOnly,
      showTrails,
      showEstimated,
      showHeatmap,
      band: altitudeBand,
      callsign: callsignFilter.trim().toUpperCase(),
      hidden: hiddenGroups,
    };
    api.current?.setHeatmap(showHeatmap);
    api.current?.markDirty();
  }, [
    colorByAltitude,
    showGround,
    militaryOnly,
    showTrails,
    showEstimated,
    showHeatmap,
    altitudeBand,
    callsignFilter,
    hiddenGroups,
  ]);

  useEffect(() => {
    api.current?.setProjection(projection === '3d');
  }, [projection]);

  useEffect(() => {
    api.current?.setLabels(showLabels);
  }, [showLabels]);

  useEffect(() => {
    api.current?.setDayNight(showDayNight);
  }, [showDayNight]);

  useEffect(() => {
    api.current?.setAirspace(showAirspace);
  }, [showAirspace]);

  useEffect(() => {
    api.current?.setStyle(mapStyle);
  }, [mapStyle]);

  // The cockpit has its own camera, so circling stops when you get in.
  useEffect(() => {
    if (orbit && cockpit) setOrbit(false);
    else api.current?.setOrbit(orbit);
  }, [orbit, cockpit, setOrbit]);

  useEffect(() => {
    api.current?.setEnglishNames(englishNames);
  }, [englishNames]);

  useEffect(() => {
    selectedAirportRef.current = selectedAirport;
    api.current?.setAirport(selectedAirport);
  }, [selectedAirport]);

  useEffect(() => {
    highlightedRef.current = highlighted;
    api.current?.markDirty();
  }, [highlighted]);

  useEffect(() => {
    api.current?.setWeather(showWeather);
  }, [showWeather]);

  return (
    <>
      <PlaneTooltip />
      {isLoading && <SceneLoading />}
      {mapFailed && (
        <div className="absolute inset-0 z-40 flex items-center justify-center p-6">
          <div className="bg-background text-muted-foreground max-w-md rounded-md border p-6 text-sm">
            <div className="text-foreground text-sm font-semibold">The map could not start</div>
            <p className="mt-2 leading-relaxed">
              Your browser would not give this page access to graphics acceleration (WebGL),
              which the map needs. This usually clears up if you reload the page.
            </p>
            <p className="mt-2 leading-relaxed">
              If it does not, quit and reopen the browser, and check that hardware
              acceleration is turned on in its settings.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:ring-ring/50 mt-4 h-9 rounded-md px-4 text-sm font-medium outline-none focus-visible:ring-[3px]"
            >
              Reload the page
            </button>
          </div>
        </div>
      )}
      <div ref={container} className="pointer-events-auto h-screen w-screen bg-[#0b0b0d]" />
    </>
  );
}
