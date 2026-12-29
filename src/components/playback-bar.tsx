'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAtom } from 'jotai';
import { PauseIcon, PlayIcon, RadioIcon } from 'lucide-react';
import { toast } from 'sonner';
import { flightStore } from '@/lib/flight-store';
import { cn } from '@/lib/utils';
import { playbackAtom } from '@/state/atoms';
import type { FlightsPayload } from '@/types';

const SPEEDS = [10, 30, 120] as const;

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 90 ? `${s} s ago` : `${Math.round(s / 60)} min ago`;
}

/**
 * Replays what the server recorded (up to the last hour). It drives the flight
 * store's clock and swaps recorded frames in, so the map, the list and the panels
 * all show the past without knowing about it.
 */
export default function PlaybackBar() {
  const [active, setActive] = useAtom(playbackAtom);
  const [frames, setFrames] = useState<number[]>([]);
  const [interval, setIntervalS] = useState(30);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(30);

  const cache = useRef(new Map<number, FlightsPayload>());
  const applied = useRef(-1);
  const live = useRef({ frames, interval, playing, speed });
  live.current = { frames, interval, playing, speed };

  const setClock = useCallback((atMs: number, run: boolean) => {
    flightStore.playback = { at: atMs, anchor: Date.now(), speed: run ? live.current.speed : 0 };
  }, []);

  const loadIndex = useCallback(async () => {
    const res = await fetch('/api/history');
    if (!res.ok) throw new Error(`history: HTTP ${res.status}`);
    const data = (await res.json()) as { interval: number; frames: number[] };
    setIntervalS(data.interval);
    setFrames(data.frames);
    return data;
  }, []);

  // Entering and leaving playback.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    applied.current = -1;
    loadIndex()
      .then((data) => {
        if (cancelled) return;
        if (data.frames.length < 2) {
          toast('Nothing to replay yet', {
            description:
              'Recording starts when the first visitor arrives and keeps the last hour. Try again in a minute.',
          });
          setActive(false);
          return;
        }
        setPlaying(true);
        flightStore.playback = { at: data.frames[0] * 1000, anchor: Date.now(), speed: 30 };
        setSpeed(30);
      })
      .catch((error) => {
        console.warn(error);
        toast.error('The recording could not be loaded');
        setActive(false);
      });
    const frameCache = cache.current;
    return () => {
      cancelled = true;
      flightStore.playback = null;
      frameCache.clear();
    };
  }, [active, loadIndex, setActive]);

  // The driver: keeps the frame under the clock applied, and stops at the end.
  useEffect(() => {
    if (!active) return;
    let busy = false;
    let lastIndexLoad = Date.now();

    async function frame(t: number) {
      const hit = cache.current.get(t);
      if (hit) return hit;
      const res = await fetch(`/api/history?t=${t}`);
      if (!res.ok) throw new Error(`history frame: HTTP ${res.status}`);
      const payload = (await res.json()) as FlightsPayload;
      cache.current.set(t, payload);
      if (cache.current.size > 40) cache.current.delete(cache.current.keys().next().value!);
      return payload;
    }

    const id = setInterval(async () => {
      const { frames: list, interval: step, playing: run } = live.current;
      if (!flightStore.playback || list.length === 0 || busy) return;
      const now = flightStore.now();
      setPosition(now);

      const end = (list[list.length - 1] + step) * 1000;
      if (now >= end) {
        // Caught up with the recording; more may have been recorded meanwhile.
        setClock(end, false);
        setPlaying(false);
        if (Date.now() - lastIndexLoad > 5000) {
          lastIndexLoad = Date.now();
          loadIndex().catch(() => undefined);
        }
        return;
      }

      let index = 0;
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i] * 1000 <= now) {
          index = i;
          break;
        }
      }
      if (list[index] === applied.current) {
        // Fetch the next frame ahead of time so playback does not stall on it.
        const next = list[index + 1];
        if (next && !cache.current.has(next)) frame(next).catch(() => undefined);
        return;
      }

      busy = true;
      // Hold the clock while the frame downloads, so nothing runs ahead of the data.
      setClock(now, false);
      try {
        const payload = await frame(list[index]);
        if (flightStore.playback) {
          flightStore.replace(payload, now);
          applied.current = list[index];
        }
      } catch (error) {
        console.warn(error);
      } finally {
        busy = false;
        if (flightStore.playback) setClock(now, run);
      }
    }, 200);
    return () => clearInterval(id);
  }, [active, loadIndex, setClock]);

  if (!active || frames.length < 2) return null;

  const start = frames[0] * 1000;
  const end = (frames[frames.length - 1] + interval) * 1000;
  const at = Math.min(Math.max(position || start, start), end);
  const atEnd = at >= end - 500;

  const seek = (ms: number) => {
    setPosition(ms);
    setClock(ms, playing);
  };
  const toggle = () => {
    const run = !playing;
    setPlaying(run);
    // Pressing play at the end starts the recording over.
    setClock(run && atEnd ? start : flightStore.now(), run);
  };
  const changeSpeed = (next: (typeof SPEEDS)[number]) => {
    setSpeed(next);
    live.current.speed = next;
    setClock(flightStore.now(), playing);
  };

  return (
    <div className="absolute bottom-20 left-1/2 w-[min(560px,calc(100vw-2rem))] -translate-x-1/2">
      <div className="bg-background text-muted-foreground rounded-md border p-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggle}
            aria-label={playing ? 'Pause' : 'Play'}
            className="hover:bg-accent hover:text-foreground focus-visible:ring-ring/50 flex size-9 shrink-0 items-center justify-center rounded-md border outline-none focus-visible:ring-[3px]"
          >
            {playing ? <PauseIcon className="size-4" /> : <PlayIcon className="size-4" />}
          </button>
          <div className="min-w-0 flex-1 px-1">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="text-foreground font-medium tabular-nums">{clock(at)}</span>
              <span className="truncate tabular-nums">
                {atEnd ? 'End of the recording' : ago(Date.now() - at)} · {Math.round((end - start) / 60000)} min
                recorded
              </span>
            </div>
            <input
              type="range"
              min={start}
              max={end}
              step={1000}
              value={at}
              onChange={(e) => seek(Number(e.target.value))}
              aria-label="Position in the recording"
              className="accent-foreground mt-1.5 block h-1.5 w-full cursor-pointer"
            />
          </div>
          <div className="hidden shrink-0 rounded-md border p-0.5 sm:flex" role="group" aria-label="Playback speed">
            {SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={speed === s}
                onClick={() => changeSpeed(s)}
                className={cn(
                  'focus-visible:ring-ring/50 h-[30px] rounded-sm px-2 text-xs font-medium tabular-nums outline-none focus-visible:ring-[3px]',
                  speed === s ? 'bg-primary text-primary-foreground' : 'hover:text-foreground'
                )}
              >
                {s}×
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setActive(false)}
            className="hover:bg-accent hover:text-foreground focus-visible:ring-ring/50 flex h-9 shrink-0 items-center gap-2 rounded-md border px-3 text-sm font-medium outline-none focus-visible:ring-[3px]"
          >
            <RadioIcon className="size-3.5" />
            Live
          </button>
        </div>
      </div>
    </div>
  );
}
