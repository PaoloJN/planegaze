import { toast } from 'sonner';
import { mapBus } from '@/lib/map-bus';
import type { MapStyleKey } from '@/lib/constants';
import type { Projection } from '@/types';

export interface ShareState {
  hex: string | null;
  airport: string | null;
  cockpit: boolean;
  mapStyle: MapStyleKey;
  projection: Projection;
}

/**
 * A link that reopens what is on screen: the selected aircraft (and the cockpit, if
 * you are in it), or the open airport, or failing those the camera position.
 */
export function shareUrl(state: ShareState): string {
  const url = new URL(window.location.origin);
  if (state.hex) {
    url.searchParams.set('icao', state.hex);
    if (state.cockpit) url.searchParams.set('view', 'cockpit');
  } else if (state.airport) {
    url.searchParams.set('airport', state.airport);
  } else {
    const view = mapBus.getView?.();
    if (view) {
      url.searchParams.set(
        'at',
        [view.lat.toFixed(4), view.lon.toFixed(4), view.zoom.toFixed(2), Math.round(view.bearing), Math.round(view.pitch)].join(',')
      );
    }
  }
  url.searchParams.set('map', state.mapStyle);
  url.searchParams.set('proj', state.projection);
  return url.toString();
}

export async function share(state: ShareState) {
  const url = shareUrl(state);
  // Phones have a proper share sheet; elsewhere the clipboard is what people expect.
  if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title: 'Planegaze', url });
    } catch {
      // Dismissing the sheet is not an error.
    }
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    toast.success('Link copied', { description: 'It opens this exact view.', duration: 2500 });
  } catch {
    toast.error('Could not copy the link', { description: url });
  }
}

/** Camera position from a shared link's `at` parameter, if there is a valid one. */
export function sharedCamera(): { lat: number; lon: number; zoom: number; bearing: number; pitch: number } | null {
  if (typeof window === 'undefined') return null;
  const parts = new URLSearchParams(window.location.search).get('at')?.split(',').map(Number);
  if (!parts || parts.length < 3 || !parts.every(Number.isFinite)) return null;
  const [lat, lon, zoom, bearing = 0, pitch = 0] = parts;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon, zoom: Math.min(Math.max(zoom, 1.2), 17), bearing, pitch: Math.min(Math.max(pitch, 0), 85) };
}

/** Busy airspace to open on, by the first part of the visitor's time zone. */
const START_VIEWS: Record<string, [lat: number, lon: number]> = {
  America: [40.68, -73.85], // New York
  Europe: [51.42, -0.3], // London
  Asia: [35.6, 139.9], // Tokyo
  Australia: [-33.9, 151.2], // Sydney
  Pacific: [-33.9, 151.2],
  Africa: [30.1, 31.4], // Cairo
};
/** Time zones whose nearest busy airspace is not their continent's default. */
const START_ZONES: Record<string, [lat: number, lon: number]> = {
  'America/Los_Angeles': [33.95, -118.3],
  'America/Vancouver': [33.95, -118.3],
  'America/Phoenix': [33.95, -118.3],
  'America/Denver': [39.8, -104.8],
  'America/Chicago': [41.9, -87.8],
  'America/Mexico_City': [19.4, -99.1],
  'America/Sao_Paulo': [-23.5, -46.6],
  'America/Argentina/Buenos_Aires': [-34.7, -58.5],
  'America/Bogota': [4.7, -74.1],
  'America/Lima': [-12.0, -77.1],
  'Asia/Dubai': [25.2, 55.3],
  'Asia/Riyadh': [25.2, 55.3],
  'Asia/Kolkata': [28.6, 77.1],
  'Asia/Calcutta': [28.6, 77.1],
  'Asia/Singapore': [1.35, 103.9],
  'Asia/Bangkok': [13.7, 100.7],
  'Asia/Hong_Kong': [22.3, 113.9],
  'Asia/Shanghai': [31.2, 121.5],
  'Asia/Seoul': [37.5, 126.6],
  'Africa/Johannesburg': [-26.1, 28.2],
};

/**
 * The view a first visit opens on: close in and tilted over busy airspace near the
 * visitor, guessed from the time zone (no location request), so the map starts full
 * of labelled, moving aircraft instead of a distant globe.
 */
export function startView(): { lat: number; lon: number; zoom: number; bearing: number; pitch: number } {
  let zone = '';
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  } catch {
    // Keep the default.
  }
  const [lat, lon] = START_ZONES[zone] ?? START_VIEWS[zone.split('/')[0]] ?? START_VIEWS.America;
  return { lat, lon, zoom: 8.2, bearing: 0, pitch: 45 };
}
