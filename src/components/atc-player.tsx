'use client';

import { useState } from 'react';
import { useAtomValue } from 'jotai';
import { ExternalLinkIcon, RadioIcon, SquareIcon, Volume2Icon } from 'lucide-react';
import { atc, channelsFor, useAtc, useAtcVolume, type AtcState } from '@/lib/atc';
import type { AirportExtra, AirportInfo } from '@/lib/airports';
import { openRadio, radioUrl } from '@/lib/radio';
import { cn } from '@/lib/utils';
import { cockpitAtom, selectedAirportAtom, selectedPlaneAtom } from '@/state/atoms';

/** LiveATC's condition for letting us play their audio: say whose it is, wherever it plays. */
function Credit({ icao, className }: { icao: string; className?: string }) {
  return (
    <a
      href={radioUrl(icao)}
      target="_blank"
      rel="noreferrer"
      className={cn('hover:text-foreground underline-offset-2 hover:underline', className)}
    >
      Audio: LiveATC.net
    </a>
  );
}

function Status({ state }: { state: AtcState }) {
  if (state.status === 'live') {
    return (
      <span className="flex items-center gap-1.5">
        <span className="size-2 animate-pulse rounded-full bg-emerald-500" />
        Live, about a minute behind
      </span>
    );
  }
  if (state.status === 'connecting') return <span>Connecting… this can take half a minute.</span>;
  return <span>LiveATC has no stream under this name, or did not let it play here.</span>;
}

/** The radio inside the airport panel: pick a channel, hear it, see whose audio it is. */
export default function AtcPlayer({ airport, extra }: { airport: AirportInfo; extra: AirportExtra | undefined }) {
  const playing = useAtc();
  const volume = useAtcVolume();
  const [open, setOpen] = useState(false);
  const channels = channelsFor(airport.icao, extra?.f);
  const here = playing?.icao === airport.icao ? playing : null;

  if (channels.length === 0) {
    return (
      <a
        href={radioUrl(airport.icao)}
        target="_blank"
        rel="noreferrer"
        onClick={(event) => {
          if (openRadio(airport.icao)) event.preventDefault();
        }}
        className="text-foreground hover:bg-accent focus-visible:ring-ring/50 mt-3 flex h-9 items-center justify-center gap-2 rounded-md border text-xs font-medium outline-none focus-visible:ring-[3px]"
      >
        <RadioIcon className="size-4" />
        Listen on LiveATC
      </a>
    );
  }

  if (!open && !here) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-foreground hover:bg-accent focus-visible:ring-ring/50 mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-md border text-xs font-medium outline-none focus-visible:ring-[3px]"
      >
        <RadioIcon className="size-4" />
        Listen to air traffic control
      </button>
    );
  }

  return (
    <div className="mt-3 rounded-md border p-2 text-xs">
      <div className="flex flex-wrap gap-1.5">
        {channels.map((channel) => {
          const active = here?.channel.mount === channel.mount;
          return (
            <button
              key={channel.mount}
              type="button"
              aria-pressed={active}
              title={channel.mhz ? `${channel.label}, ${channel.mhz} MHz` : channel.label}
              onClick={() => (active ? atc.stop() : atc.play(airport.iata, airport.icao, channel))}
              className={cn(
                'focus-visible:ring-ring/50 h-7 rounded-md border px-2 outline-none focus-visible:ring-[3px]',
                active ? 'bg-primary text-primary-foreground border-transparent' : 'text-foreground hover:bg-accent'
              )}
            >
              {channel.label}
            </button>
          );
        })}
      </div>

      <div className="mt-2 min-h-4 leading-snug">
        {here ? <Status state={here} /> : 'Pick a channel to listen.'}
      </div>

      {here && here.status !== 'failed' && (
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            aria-label="Stop"
            title="Stop"
            onClick={() => atc.stop()}
            className="text-foreground hover:bg-accent focus-visible:ring-ring/50 flex size-7 shrink-0 items-center justify-center rounded-md border outline-none focus-visible:ring-[3px]"
          >
            <SquareIcon className="size-3 fill-current" />
          </button>
          <Volume2Icon className="size-4 shrink-0" />
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            aria-label="Volume"
            onChange={(event) => atc.setVolume(Number(event.target.value))}
            className="accent-foreground h-1 min-w-0 flex-1"
          />
        </div>
      )}

      <div className="mt-2 flex items-center justify-between gap-2">
        <Credit icao={airport.icao} />
        <a
          href={radioUrl(airport.icao)}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => {
            if (openRadio(airport.icao)) event.preventDefault();
          }}
          className="hover:text-foreground flex items-center gap-1"
        >
          All channels
          <ExternalLinkIcon className="size-3" />
        </a>
      </div>
    </div>
  );
}

/**
 * The radio keeps playing when the airport panel is not on screen (an aircraft is
 * selected, or another airport is open). This small bar says what you are hearing,
 * whose audio it is, and lets you stop it.
 */
export function AtcNowPlaying() {
  const playing = useAtc();
  const selectedAirport = useAtomValue(selectedAirportAtom);
  const selectedPlane = useAtomValue(selectedPlaneAtom);
  const cockpit = useAtomValue(cockpitAtom);

  if (!playing || playing.status === 'failed') return null;
  // The panel's own player is showing the same thing.
  if (selectedAirport === playing.airport && !selectedPlane) return null;

  return (
    <div
      className={cn(
        'absolute z-20',
        // Under the search box, clear of both side panels; in the cockpit the instruments
        // are up there, so it moves to the empty bottom-left corner.
        cockpit
          ? 'bottom-20 left-4'
          : 'max-md:bottom-[8.5rem] max-md:left-4 md:top-[4.75rem] md:left-1/2 md:-translate-x-1/2'
      )}
    >
      <div className="bg-background text-muted-foreground flex items-center gap-2 rounded-md border p-2 text-xs">
        <span
          className={cn(
            'size-2 shrink-0 rounded-full',
            playing.status === 'live' ? 'animate-pulse bg-emerald-500' : 'bg-muted-foreground/50'
          )}
        />
        <span className="text-foreground font-medium">
          {playing.airport} {playing.channel.label}
        </span>
        <Credit icao={playing.icao} />
        <button
          type="button"
          aria-label="Stop the radio"
          title="Stop the radio"
          onClick={() => atc.stop()}
          className="text-foreground hover:bg-accent focus-visible:ring-ring/50 flex size-7 items-center justify-center rounded-md border outline-none focus-visible:ring-[3px]"
        >
          <SquareIcon className="size-3 fill-current" />
        </button>
      </div>
    </div>
  );
}
