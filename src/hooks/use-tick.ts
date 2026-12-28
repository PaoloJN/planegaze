import { useEffect, useState } from 'react';
import { flightStore } from '@/lib/flight-store';

/** Re-render the caller every `ms` milliseconds. Returns the current time (the replay's time during playback). */
export function useTick(ms: number): number {
  const [now, setNow] = useState(() => flightStore.now());
  useEffect(() => {
    const id = setInterval(() => setNow(flightStore.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}
