'use client';

import { useEffect, useState } from 'react';
import { useSetAtom } from 'jotai';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { AirportInfo } from '@/lib/airports';
import { flightStore } from '@/lib/flight-store';
import { lookupRoute, type RouteInfo } from '@/lib/routes';
import { fmtAlt, type Units } from '@/lib/units';
import { cn } from '@/lib/utils';
import { setSelectedPlaneAtom } from '@/state/atoms';
import type { Plane } from '@/types';

type Nearby = { plane: Plane; km: number };

interface Row {
  hex: string;
  /** Sort key and the time shown, ms; null when there is nothing honest to show. */
  time: number | null;
  flight: string;
  place: string;
  type: string;
  status: string;
  tone?: 'now' | 'warn';
}

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

const place = (a: { city: string; name: string; code: string }) => `${a.city || a.name} (${a.code})`;

function Column({ title, timeLabel, placeLabel, rows, empty, onPick }: {
  title: string;
  timeLabel: string;
  placeLabel: string;
  rows: Row[];
  empty: string;
  onPick: (hex: string) => void;
}) {
  return (
    <div className="min-w-0 rounded-md border">
      <div className="text-foreground flex items-baseline justify-between px-3 py-2 text-sm font-semibold">
        {title}
        <span className="text-muted-foreground text-xs font-normal tabular-nums">{rows.length}</span>
      </div>
      <div className="text-muted-foreground flex gap-2 border-y px-3 py-1.5 text-xs">
        <span className="w-11 shrink-0">{timeLabel}</span>
        <span className="w-[68px] shrink-0">Flight</span>
        <span className="min-w-0 flex-1">{placeLabel}</span>
        <span className="w-[120px] shrink-0 text-right">Status</span>
      </div>
      {rows.length === 0 ? (
        <div className="text-muted-foreground px-3 py-6 text-center text-xs">{empty}</div>
      ) : (
        rows.map((row) => (
          <button
            key={row.hex}
            type="button"
            onClick={() => onPick(row.hex)}
            title={row.type ? `${row.flight}, ${row.type}` : row.flight}
            className="hover:bg-accent focus-visible:bg-accent border-border/60 flex h-9 w-full items-center gap-2 border-b px-3 text-left font-mono text-xs outline-none last:border-none"
          >
            <span className="text-foreground w-11 shrink-0 tabular-nums">
              {row.time ? clock(row.time) : '—'}
            </span>
            <span className="text-foreground w-[68px] shrink-0 truncate font-medium">{row.flight}</span>
            <span className="text-muted-foreground min-w-0 flex-1 truncate font-sans">{row.place}</span>
            <span
              className={cn(
                'w-[120px] shrink-0 truncate text-right font-sans',
                row.tone === 'now' ? 'text-emerald-500' : row.tone === 'warn' ? 'text-amber-400' : 'text-muted-foreground'
              )}
            >
              {row.status}
            </span>
          </button>
        ))
      )}
    </div>
  );
}

/**
 * An arrivals and departures board built from live positions. There is no schedule
 * feed, so it only knows flights that are already near the airport; where they come
 * from or go to is the flight number's usual route, used only when it names this airport.
 */
export default function AirportBoard({ airport, inbound, outbound, ground, units, now, open, onOpenChange }: {
  airport: AirportInfo;
  inbound: Nearby[];
  outbound: Nearby[];
  ground: Nearby[];
  units: Units;
  now: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const setSelectedPlane = useSetAtom(setSelectedPlaneAtom);
  const [routes, setRoutes] = useState<Record<string, RouteInfo | null>>({});

  const callsigns = [...inbound, ...outbound, ...ground]
    .map(({ plane }) => plane.callsign)
    .filter(Boolean)
    .slice(0, 60);
  const wanted = callsigns.join(',');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    for (const callsign of wanted.split(',')) {
      if (!callsign) continue;
      lookupRoute(callsign).then((route) => {
        if (!cancelled) setRoutes((prev) => (callsign in prev ? prev : { ...prev, [callsign]: route }));
      });
    }
    return () => {
      cancelled = true;
    };
  }, [open, wanted]);

  const here = (a: { code: string }, icao: string) => a.code === airport.iata || icao === airport.icao;
  const origin = (p: Plane) => {
    const route = routes[p.callsign];
    if (route === undefined) return p.callsign ? 'Looking up…' : 'Unknown';
    return route && here(route.destination, route.destinationIcao) ? place(route.origin) : 'Unknown';
  };
  const destination = (p: Plane) => {
    const route = routes[p.callsign];
    if (route === undefined) return p.callsign ? 'Looking up…' : 'Unknown';
    return route && here(route.origin, route.originIcao) ? place(route.destination) : 'Unknown';
  };
  const name = (p: Plane) => p.callsign || p.reg || p.hex.toUpperCase();

  const arrivals: Row[] = [];
  const departures: Row[] = [];

  // A known route that names another airport means the aircraft is using a neighbour
  // (LaGuardia traffic passes close to JFK); it does not belong on this board.
  const elsewhere = (p: Plane, end: 'origin' | 'destination') => {
    const route = routes[p.callsign];
    if (!route) return false;
    return end === 'destination'
      ? !here(route.destination, route.destinationIcao)
      : !here(route.origin, route.originIcao);
  };

  for (const { plane, km } of inbound) {
    if (elsewhere(plane, 'destination')) continue;
    const pattern = flightStore.patterns.get(plane.hex);
    const eta = plane.gs > 40 ? now + (km * 1000 * 1.15) / plane.gs * 1000 : null;
    arrivals.push({
      hex: plane.hex,
      time: eta,
      flight: name(plane),
      place: origin(plane),
      type: plane.type ?? '',
      status:
        pattern?.kind === 2
          ? 'Going around'
          : pattern?.kind === 1
            ? 'Holding'
            : km < 18
              ? 'On final approach'
              : `${Math.round(km)} km out`,
      tone: pattern ? 'warn' : km < 18 ? 'now' : undefined,
    });
  }
  for (const { plane } of ground) {
    const route = routes[plane.callsign];
    const moving = plane.gs > 2;
    if (route && here(route.destination, route.destinationIcao)) {
      arrivals.push({
        hex: plane.hex,
        time: null,
        flight: name(plane),
        place: place(route.origin),
        type: plane.type ?? '',
        status: moving ? 'Landed, taxiing in' : 'Arrived',
        tone: 'now',
      });
    } else if (route && here(route.origin, route.originIcao)) {
      departures.push({
        hex: plane.hex,
        time: null,
        flight: name(plane),
        place: place(route.destination),
        type: plane.type ?? '',
        status: moving ? 'Taxiing out' : 'At the gate',
        tone: moving ? 'now' : undefined,
      });
    }
  }
  for (const { plane, km } of outbound) {
    if (elsewhere(plane, 'origin')) continue;
    departures.push({
      hex: plane.hex,
      time: plane.gs > 40 ? now - ((km * 1000) / plane.gs) * 1000 : null,
      flight: name(plane),
      place: destination(plane),
      type: plane.type ?? '',
      status: `Climbing, ${fmtAlt(plane.calt, units)}`,
    });
  }

  // Soonest arrival first, with those already down at the top; latest departure first.
  arrivals.sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
  departures.sort((a, b) => (b.time ?? Infinity) - (a.time ?? Infinity));

  const pick = (hex: string) => {
    onOpenChange(false);
    setSelectedPlane(hex);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] gap-3 overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="text-sm">
            {airport.iata} <span className="text-muted-foreground font-normal">{airport.name}</span>
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Built from live aircraft positions, not airline schedules. Only flights already near the
            airport appear, and the times are estimates in your local time.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 lg:grid-cols-2">
          <Column
            title="Arrivals"
            timeLabel="Lands"
            placeLabel="From"
            rows={arrivals.slice(0, 40)}
            empty="Nothing on approach right now."
            onPick={pick}
          />
          <Column
            title="Departures"
            timeLabel="Left"
            placeLabel="To"
            rows={departures.slice(0, 40)}
            empty="Nothing leaving right now."
            onPick={pick}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
