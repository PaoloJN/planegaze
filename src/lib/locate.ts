import { toast } from 'sonner';
import type { GeoPoint } from '@/types';

/** Ask the browser where the visitor is, and explain it if that fails. */
export function requestLocation(onFound: (point: GeoPoint) => void) {
  if (!navigator.geolocation) {
    toast.error('Location is not available in this browser.');
    return;
  }
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => onFound({ lat: coords.latitude, lon: coords.longitude }),
    () =>
      toast.error('Could not get your location', {
        description: 'Allow location access to see what is flying above you.',
      }),
    { maximumAge: 60_000, timeout: 10_000 }
  );
}
