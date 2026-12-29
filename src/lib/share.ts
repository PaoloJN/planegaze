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
