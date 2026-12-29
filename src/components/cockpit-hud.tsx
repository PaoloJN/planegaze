'use client';

import { useEffect, useState } from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { cn } from '@/lib/utils';
import { XIcon } from 'lucide-react';
import { useTick } from '@/hooks/use-tick';
import { flightStore } from '@/lib/flight-store';
import { compass } from '@/lib/geo';
import { mapBus } from '@/lib/map-bus';
import { fmtAlt, fmtSpeed, fmtVrate } from '@/lib/units';
import { cockpitAtom, selectedPlaneAtom, unitsAtom } from '@/state/atoms';

/** Instruments for the ride-along view, which hides the side panels to free the windscreen. */
export default function CockpitHud() {
  const [cockpit, setCockpit] = useAtom(cockpitAtom);
  const hex = useAtomValue(selectedPlaneAtom);
  const units = useAtomValue(unitsAtom);
  useTick(500);
  const [outside, setOutside] = useState(false);
  // Every ride starts in the seat.
  useEffect(() => {
    setOutside(false);
    mapBus.outside?.(false);
  }, [cockpit, hex]);

  const plane = flightStore.get(hex);
  if (!cockpit || !plane) return null;

  const route = flightStore.route?.hex === plane.hex ? flightStore.route : null;
  const readings = [
    ['Altitude', plane.ground ? 'Ground' : fmtAlt(plane.calt, units)],
    ['Speed', fmtSpeed(plane.gs, units)],
    ['Heading', `${Math.round(plane.ctrack)}° ${compass(plane.ctrack)}`],
    ['Climb', plane.ground ? '—' : fmtVrate(plane.vrate, units)],
  ];

  return (
    <div className="absolute top-[4.5rem] left-1/2 w-[min(600px,calc(100vw-2rem))] -translate-x-1/2 md:top-4">
      <div className="bg-background text-muted-foreground rounded-md border p-2">
        <div className="flex items-center gap-3 px-2 pt-1">
          <div className="min-w-0 flex-1">
            <div className="text-foreground truncate text-sm leading-none font-semibold">
              {plane.callsign || plane.hex.toUpperCase()}
              {plane.type && <span className="text-muted-foreground ml-2 font-normal">{plane.type}</span>}
            </div>
            <div className="mt-1.5 truncate text-xs">
              {route
                ? `${route.origin.code} to ${route.destination.code}, from the flight deck`
                : 'View from the flight deck'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCockpit(false)}
            title="Leave the cockpit (V or Esc)"
            className="hover:bg-accent hover:text-foreground focus-visible:ring-ring/50 flex h-9 shrink-0 items-center gap-2 rounded-md border px-3 text-sm font-medium outline-none focus-visible:ring-[3px]"
          >
            <XIcon className="size-3.5" />
            <span className="hidden sm:inline">Leave cockpit</span>
            <span className="sm:hidden">Leave</span>
          </button>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 px-2 text-xs">
          <span className="mr-auto hidden truncate sm:inline">Drag to look around.</span>
          {(
            [
              ['Left', -90, 6],
              ['Ahead', 0, 0],
              ['Down', 0, 45],
              ['Right', 90, 6],
            ] as const
          ).map(([label, yaw, down]) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                setOutside(false);
                mapBus.outside?.(false);
                mapBus.look?.(yaw, down);
              }}
              className="hover:bg-accent hover:text-foreground focus-visible:ring-ring/50 h-7 shrink-0 rounded-md border px-2 font-medium outline-none focus-visible:ring-[3px]"
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={outside}
            title="Watch the aircraft from behind; drag to circle it"
            onClick={() => {
              setOutside(!outside);
              mapBus.outside?.(!outside);
            }}
            className={cn(
              'focus-visible:ring-ring/50 h-7 shrink-0 rounded-md border px-2 font-medium outline-none focus-visible:ring-[3px]',
              outside ? 'bg-primary text-primary-foreground border-primary' : 'hover:bg-accent hover:text-foreground'
            )}
          >
            Outside
          </button>
        </div>
        <div className="mt-2 grid grid-cols-4 gap-2">
          {readings.map(([label, value]) => (
            <div key={label} className="rounded-md border px-3 py-2">
              <div className="text-xs">{label}</div>
              <div className="text-foreground mt-1 truncate text-sm font-medium tabular-nums">{value}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
