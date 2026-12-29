'use client';

import { useState } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import useSWR from 'swr';
import { toast } from 'sonner';
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  CrosshairIcon,
  ExternalLinkIcon,
  HistoryIcon,
  InfoIcon,
  PlaneIcon,
  RadioIcon,
  ScanEyeIcon,
  StarIcon,
  XIcon,
} from 'lucide-react';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard';
import { useTick } from '@/hooks/use-tick';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Drawer,
  DrawerTrigger,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerFooter,
  DrawerClose,
} from '@/components/ui/drawer';
import {
  followAtom,
  cockpitAtom,
  goBackAtom,
  goForwardAtom,
  selectedHistoryAtom,
  selectedHistoryIndexAtom,
  selectedPlaneAtom,
  setSelectedPlaneAtom,
  storeVersionAtom,
  toggleWatchAtom,
  unitsAtom,
  watchlistAtom,
} from '@/state/atoms';
import { flightStore } from '@/lib/flight-store';
import { CLASS_LABEL } from '@/lib/aircraft';
import { flagEmoji } from '@/lib/flags';
import { airlineOf, typeName } from '@/lib/registry';
import { mapBus } from '@/lib/map-bus';
import { useAirports } from '@/lib/airports';
import { openRadio, radioAirport, radioUrl } from '@/lib/radio';
import { tailwind, windAt } from '@/lib/winds';
import { altUnit, altValue, fmtAlt, fmtSpeed, fmtVrate, type Units } from '@/lib/units';
import { EMERGENCY_SQUAWKS } from '@/lib/constants';
import { compass, distanceKm, MS_TO_KMH } from '@/lib/geo';
import type { Airport } from '@/types';
import { cn } from '@/lib/utils';
import type { FlightRoute, Plane, PlanePhoto } from '@/types';

export default function FlightInformation() {
  const selectedHex = useAtomValue(selectedPlaneAtom);
  const [open, setOpen] = useState(false);
  const isDesktop = useMediaQuery('(min-width: 768px)');

  if (!selectedHex) return null;

  if (isDesktop) {
    return (
      <div className="pointer-events-none absolute top-20 bottom-20 left-4 flex w-[340px] flex-col justify-start">
        <div className="bg-background text-muted-foreground pointer-events-auto flex max-h-full flex-col overflow-hidden rounded-md border">
          <FlightCard hex={selectedHex} />
        </div>
      </div>
    );
  }

  return (
    <div className="absolute bottom-[4.5rem] left-4">
      <div className="bg-background text-muted-foreground rounded-md border p-2">
        <Drawer open={open} onOpenChange={setOpen}>
          <DrawerTrigger asChild>
            <Button variant="outline">
              <InfoIcon className="size-4" />
              Flight details
            </Button>
          </DrawerTrigger>
          <DrawerContent>
            <DrawerHeader className="hidden">
              <DrawerTitle>Flight details</DrawerTitle>
            </DrawerHeader>
            <div className="flex max-h-[70vh] flex-col overflow-hidden">
              <FlightCard hex={selectedHex} />
            </div>
            <DrawerFooter className="pt-2">
              <DrawerClose asChild>
                <Button variant="outline">Close</Button>
              </DrawerClose>
            </DrawerFooter>
          </DrawerContent>
        </Drawer>
      </div>
    </div>
  );
}

// Called from the browser on purpose: Planespotters' public API is meant for client-side
// use and asks for a credit and a link back, both rendered with the photo.
async function fetchPhoto(hex: string): Promise<PlanePhoto | null> {
  const res = await fetch(`https://api.planespotters.net/pub/photos/hex/${hex}`);
  if (!res.ok) return null;
  const photo = (await res.json())?.photos?.[0];
  const src = photo?.thumbnail_large?.src ?? photo?.thumbnail?.src;
  if (!src) return null;
  return { src, link: photo.link, photographer: photo.photographer };
}

function status(plane: Plane): { label: string; tone: string } {
  if (plane.lost) return { label: 'Signal lost', tone: 'bg-zinc-500' };
  if (plane.estimated) return { label: 'Estimated', tone: 'bg-zinc-400' };
  if (plane.emergency) return { label: 'Emergency', tone: 'bg-red-500' };
  if (plane.ground) return { label: 'On the ground', tone: 'bg-zinc-400' };
  // Estimated: the last report was a descent that would have reached the ground by now.
  if (plane.calt <= 1) return { label: 'Landed', tone: 'bg-zinc-400' };
  if (plane.vrate > 2.5) return { label: 'Climbing', tone: 'bg-emerald-500' };
  if (plane.vrate < -2.5) return { label: 'Descending', tone: 'bg-amber-400' };
  return { label: 'Cruising', tone: 'bg-emerald-500' };
}

function formatAge(seconds: number) {
  if (seconds < 90) return `${Math.max(0, Math.round(seconds))} s ago`;
  return `${Math.round(seconds / 60)} min ago`;
}

function formatDuration(hours: number) {
  const minutes = Math.round(hours * 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

function AirportButton({ airport, alignRight }: { airport: Airport; alignRight?: boolean }) {
  return (
    <button
      type="button"
      title={`Go to ${airport.name}`}
      onClick={() => mapBus.flyTo?.(airport.lat, airport.lon, 10)}
      className={cn(
        'group/airport min-w-0 rounded-sm outline-none focus-visible:underline',
        alignRight ? 'text-right' : 'text-left'
      )}
    >
      <div className="text-foreground text-2xl leading-none font-semibold tracking-tight group-hover/airport:underline">
        {airport.code}
      </div>
      <div className="mt-1 truncate text-xs">{airport.city || airport.name}</div>
    </button>
  );
}

function RouteBlock({ plane, route }: { plane: Plane; route: FlightRoute }) {
  const flown = distanceKm(route.origin.lat, route.origin.lon, plane.clat, plane.clon);
  const left = distanceKm(plane.clat, plane.clon, route.destination.lat, route.destination.lon);
  const progress = Math.min(Math.max(flown / Math.max(flown + left, 1), 0), 1);
  const kmh = plane.gs * MS_TO_KMH;

  return (
    <div className="space-y-2 rounded-md border px-3 py-3">
      <div className="flex items-end justify-between gap-3">
        <AirportButton airport={route.origin} />
        <AirportButton airport={route.destination} alignRight />
      </div>

      <div className="relative h-4">
        <div className="bg-muted absolute top-1/2 right-0 left-0 h-0.5 -translate-y-1/2 rounded-full" />
        <div
          className="absolute top-1/2 left-0 h-0.5 -translate-y-1/2 rounded-full bg-foreground"
          style={{ width: `${progress * 100}%` }}
        />
        <PlaneIcon
          className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 text-foreground rotate-45 fill-current"
          style={{ left: `${progress * 100}%` }}
        />
      </div>

      <div className="flex justify-between text-xs tabular-nums">
        <span>{Math.round(flown).toLocaleString()} km flown</span>
        <span>
          {!plane.ground && kmh > 150
            ? `Lands in about ${formatDuration(left / kmh)}, around ${new Date(
                flightStore.now() + (left / kmh) * 3_600_000
              ).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
            : `${Math.round(left).toLocaleString()} km to go`}
        </span>
      </div>
    </div>
  );
}

/** Altitude over the flight so far, from the same waypoints as the track on the map. */
function AltitudeProfile({ plane, units }: { plane: Plane; units: Units }) {
  const track = flightStore.track;
  if (!track || track.hex !== plane.hex || track.path.length < 4) {
    return <div className="px-3 pb-3 text-xs">No track recorded for this flight yet.</div>;
  }

  const alts = [...track.path.map((p) => p[2]), plane.calt];
  const max = Math.max(...alts, 1000);
  const W = 355;
  const H = 52;
  const points = alts.map(
    (alt, i) =>
      `${((i / (alts.length - 1)) * W).toFixed(1)},${(H - 2 - (alt / max) * (H - 6)).toFixed(1)}`
  );

  return (
    <div className="px-3 pb-3">
      <div className="mb-2 flex justify-between text-xs">
        <span>Altitude since takeoff</span>
        <span className="tabular-nums">
          peak {altValue(max, units).toLocaleString()} {altUnit(units)}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" preserveAspectRatio="none">
        <polygon points={`0,${H} ${points.join(' ')} ${W},${H}`} className="fill-foreground/10" />
        <polyline
          points={points.join(' ')}
          className="stroke-foreground fill-none"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}

function Tile({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-md border px-3 py-2">
      <div className="text-xs">{label}</div>
      <div className="text-foreground mt-1 truncate text-sm font-medium tabular-nums">{value}</div>
    </div>
  );
}

function IconButton({ label, className, ...props }: React.ComponentProps<'button'> & { label: string }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={cn(
        'hover:bg-accent hover:text-foreground focus-visible:ring-ring/50 flex size-7 items-center justify-center rounded-md outline-none focus-visible:ring-[3px] disabled:opacity-40',
        className
      )}
      {...props}
    />
  );
}

function FlightCard({ hex }: { hex: string }) {
  // Subscribing to the version re-renders when the feeds deliver; the tick keeps the
  // dead-reckoned numbers moving in between.
  useAtomValue(storeVersionAtom);
  const now = useTick(1000);
  const [minimized, setMinimized] = useState(false);
  const [showHistory, setShowHistory] = useState(true);
  const [follow, setFollow] = useAtom(followAtom);
  const setCockpit = useSetAtom(cockpitAtom);
  const index = useAtomValue(selectedHistoryIndexAtom);
  const history = useAtomValue(selectedHistoryAtom);
  const goBack = useSetAtom(goBackAtom);
  const goForward = useSetAtom(goForwardAtom);
  const setSelectedPlane = useSetAtom(setSelectedPlaneAtom);
  const [, copyText] = useCopyToClipboard();
  const units = useAtomValue(unitsAtom);
  const watchlist = useAtomValue(watchlistAtom);
  const toggleWatch = useSetAtom(toggleWatchAtom);
  const starred = watchlist.includes(hex);

  const { data: photo } = useSWR(['photo', hex], () => fetchPhoto(hex), {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  });

  const plane = flightStore.get(hex);
  // Wind where the aircraft is, at its height; the position is rounded so this is asked rarely.
  const windKey =
    plane && !plane.ground && !plane.estimated && !flightStore.playback
      ? ['wind', Math.round(plane.clat * 2) / 2, Math.round(plane.clon * 2) / 2, Math.round(plane.calt / 1500)]
      : null;
  const { data: wind } = useSWR(windKey, () => windAt(plane!.clat, plane!.clon, plane!.calt), {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
    keepPreviousData: true,
  });
  const push = wind && plane ? tailwind(wind, plane.track) : 0;
  const airports = useAirports();
  const radio =
    plane && !plane.estimated && !plane.lost
      ? radioAirport(airports, plane.clat, plane.clon, plane.calt, plane.ground)
      : undefined;

  const copyLink = () => {
    const url = `${window.location.origin}/?icao=${hex}`;
    copyText(url)
      .then(() => toast.success('Link copied', { description: url, duration: 2000 }))
      .catch(() => toast.error('Could not copy the link'));
  };

  if (!plane) {
    return (
      <div className="flex items-center justify-between gap-2 px-3 py-3 text-sm">
        <span className="flex items-center">
          <CircleAlertIcon className="mr-2 size-4" />
          No longer being tracked.
        </span>
        <IconButton label="Close" onClick={() => setSelectedPlane(undefined)}>
          <XIcon className="size-4" />
        </IconButton>
      </div>
    );
  }

  const route = flightStore.route?.hex === hex ? flightStore.route : null;
  const squawkMeaning = EMERGENCY_SQUAWKS[plane.squawk];
  const state = status(plane);
  const flag = flagEmoji(plane.country);
  const airline = airlineOf(plane.callsign);

  return (
    <>
      <div className="shrink-0 px-4 pt-4 pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-foreground truncate text-sm leading-none font-semibold">
            {plane.callsign || plane.hex.toUpperCase()}
          </div>
          <div className="flex shrink-0 items-center">
            <IconButton
              label={starred ? 'Remove from starred' : 'Star this aircraft'}
              aria-pressed={starred}
              onClick={() => toggleWatch(hex)}
            >
              <StarIcon className={cn('size-4', starred && 'fill-amber-400 text-amber-400')} />
            </IconButton>
            <IconButton label="Previous aircraft" disabled={index <= 0} onClick={goBack}>
              <ChevronLeftIcon className="size-4" />
            </IconButton>
            <IconButton
              label="Next aircraft"
              disabled={index >= history.length - 1}
              onClick={goForward}
            >
              <ChevronRightIcon className="size-4" />
            </IconButton>
            <IconButton
              label={minimized ? 'Show the details' : 'Minimize the details'}
              onClick={() => setMinimized(!minimized)}
            >
              <ChevronUpIcon className={cn('size-4 transition-transform', minimized && 'rotate-180')} />
            </IconButton>
            <IconButton label="Close" onClick={() => setSelectedPlane(undefined)}>
              <XIcon className="size-4" />
            </IconButton>
          </div>
        </div>
        <div className="mt-2 flex items-center gap-1.5 text-xs">
          {flag && <span>{flag}</span>}
          <span className="truncate">
            {[plane.reg, plane.type].filter(Boolean).join(' · ') || CLASS_LABEL[plane.cls]}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            <span className={cn('size-1.5 rounded-full', state.tone)} />
            {state.label}
          </span>
        </div>
        <div className="mt-1.5 flex items-center justify-between">
          <span className="font-mono text-xs">{plane.hex.toUpperCase()}</span>
          <button
            type="button"
            onClick={copyLink}
            className="hover:bg-accent hover:text-foreground focus-visible:ring-ring/50 rounded-md border px-2 py-1 text-xs outline-none focus-visible:ring-[3px]"
          >
            Copy link
          </button>
        </div>
      </div>

      {!minimized && (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-4">
          {photo && (
            <a
              href={photo.link}
              target="_blank"
              rel="noopener noreferrer"
              className="relative block overflow-hidden rounded-lg"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photo.src}
                alt={`Photo of ${plane.reg ?? plane.callsign ?? plane.hex}`}
                className="aspect-[3/2] w-full object-cover"
              />
              <span className="absolute bottom-1.5 left-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[0.625rem] text-white/90">
                Image © {photo.photographer} · Planespotters.net
              </span>
            </a>
          )}

          <div className="text-xs leading-relaxed">
            <div className="text-foreground">
              {route?.airline || airline?.name || plane.operator || 'Operator unknown'}
            </div>
            <div>{plane.desc ?? typeName(plane.type) ?? plane.type ?? CLASS_LABEL[plane.cls]}</div>
          </div>

          {plane.estimated && (
            <div className="rounded-md border px-3 py-2 text-xs leading-relaxed">
              <span className="text-foreground">Out of coverage.</span> Last heard{' '}
              {formatAge(now / 1000 - plane.t)}; the position shown is projected from its heading
              and speed at that moment, and may be off.
            </div>
          )}

          {(plane.mil || squawkMeaning) && (
            <div className="flex flex-wrap gap-1.5">
              {plane.mil && <Badge variant="secondary">Military</Badge>}
              {squawkMeaning && (
                <Badge variant="destructive">
                  Squawk {plane.squawk}: {squawkMeaning}
                </Badge>
              )}
            </div>
          )}

          {route && <RouteBlock plane={plane} route={route} />}

          <div className="grid grid-cols-2 gap-1.5">
            <Tile label="Altitude" value={plane.ground ? 'Ground' : fmtAlt(plane.calt, units)} />
            <Tile label="Ground speed" value={fmtSpeed(plane.gs, units)} />
            <Tile label="Vertical rate" value={fmtVrate(plane.vrate, units)} />
            <Tile label="Track" value={`${plane.track.toFixed(1)}° ${compass(plane.track)}`} />
            {wind && windKey && (
              <>
                <Tile
                  label="Wind at this height"
                  value={`${Math.round(wind.kt)} kt from ${compass(wind.from)}`}
                />
                <Tile
                  label={push >= 0 ? 'Tailwind' : 'Headwind'}
                  value={`${Math.abs(Math.round(push))} kt`}
                />
              </>
            )}
            <Tile
              label="Squawk"
              value={
                squawkMeaning ? <span className="text-red-500">{plane.squawk}</span> : plane.squawk || '—'
              }
            />
            <Tile label="Last heard" value={formatAge(now / 1000 - plane.t)} />
          </div>

          <button
            type="button"
            aria-pressed={follow}
            onClick={() => setFollow(!follow)}
            className={cn(
              'focus-visible:ring-ring/50 flex h-9 w-full items-center gap-2 rounded-md border px-3 text-sm font-medium outline-none focus-visible:ring-[3px]',
              follow
                ? 'bg-primary text-primary-foreground border-primary'
                : 'hover:bg-accent hover:text-foreground'
            )}
          >
            <CrosshairIcon className="size-3.5" />
            {follow ? 'Following this aircraft' : 'Follow this aircraft'}
          </button>

          <button
            type="button"
            onClick={() => setCockpit(true)}
            title="See what the pilots see: the camera rides at the aircraft's real height (V)"
            className="hover:bg-accent hover:text-foreground focus-visible:ring-ring/50 flex h-9 w-full items-center gap-2 rounded-md border px-3 text-sm font-medium outline-none focus-visible:ring-[3px]"
          >
            <ScanEyeIcon className="size-3.5" />
            Cockpit view
          </button>

          {radio && (
            <a
              href={radioUrl(radio.icao)}
              target="_blank"
              rel="noreferrer"
              title={`Opens ${radio.name} radio on LiveATC in a small window beside the map`}
              onClick={(event) => {
                if (openRadio(radio.icao)) event.preventDefault();
              }}
              className="hover:bg-accent hover:text-foreground focus-visible:ring-ring/50 flex h-9 w-full items-center gap-2 rounded-md border px-3 text-sm font-medium outline-none focus-visible:ring-[3px]"
            >
              <RadioIcon className="size-3.5" />
              <span className="truncate">Listen to {radio.iata} radio</span>
            </a>
          )}

          <div className="rounded-md border">
            <button
              type="button"
              aria-expanded={showHistory}
              onClick={() => setShowHistory(!showHistory)}
              className="hover:text-foreground flex w-full items-center justify-between px-3 py-2.5 text-xs outline-none focus-visible:underline"
            >
              <span className="flex items-center gap-2">
                <HistoryIcon className="size-3.5" />
                History
              </span>
              <ChevronDownIcon className={cn('size-3.5 transition-transform', !showHistory && '-rotate-90')} />
            </button>
            {showHistory && <AltitudeProfile plane={plane} units={units} />}
          </div>

          <dl className="rounded-md border px-3 py-1 text-xs">
            <Detail label="Class" value={CLASS_LABEL[plane.cls]} />
            <Detail label="Registration" value={plane.reg ?? '—'} />
            {plane.year && <Detail label="Built" value={plane.year} />}
            {plane.country && (
              <Detail label="Registered in" value={`${flag} ${plane.country}`.trim()} />
            )}
            {airline && (
              <Detail
                label="Airline"
                value={`${flagEmoji(airline.country)} ${airline.name} (${airline.code})`.trim()}
              />
            )}
            {airline?.radio && (
              <Detail label="On the radio" value={`"${airline.radio} ${airline.flight}"`} />
            )}
          </dl>

          <div>
            <div className="text-muted-foreground mb-1 text-xs">Position and speed</div>
            <dl className="rounded-md border px-3 py-1 text-xs">
              <Detail label="Position" value={`${plane.clat.toFixed(3)}°, ${plane.clon.toFixed(3)}°`} />
              <Detail label="Altitude" value={`${fmtAlt(plane.calt, 'aviation')} / ${fmtAlt(plane.calt, 'metric')}`} />
              <Detail label="Groundspeed" value={`${fmtSpeed(plane.gs, 'aviation')} / ${Math.round(plane.gs * MS_TO_KMH)} km/h`} />
            </dl>
          </div>

          {/* The same aircraft on other trackers, for history and details we do not have. */}
          <div className="flex flex-wrap gap-1.5 text-xs">
            {(
              [
                plane.callsign && [
                  'FlightAware',
                  `https://www.flightaware.com/live/flight/${encodeURIComponent(plane.callsign)}`,
                ],
                ['ADS-B Exchange', `https://globe.adsbexchange.com/?icao=${plane.hex}`],
                ['Planespotters', `https://www.planespotters.net/hex/${plane.hex.toUpperCase()}`],
              ].filter(Boolean) as [string, string][]
            ).map(([name, href]) => (
              <a
                key={name}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:bg-accent hover:text-foreground flex items-center gap-1 rounded-md border px-2 py-1"
              >
                {name}
                <ExternalLinkIcon className="size-3" />
              </a>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-muted flex min-h-8 items-center justify-between gap-3 border-b last:border-none">
      <dt>{label}</dt>
      <dd className="text-foreground min-w-0 truncate text-right tabular-nums">{value}</dd>
    </div>
  );
}
