import { useSyncExternalStore } from 'react';

/**
 * Live air traffic control audio, played in the page.
 *
 * The audio is LiveATC.net's. Paolo asked them and was told yes, on condition that they
 * are credited (29 December 2026), so every place this plays shows "Audio: LiveATC.net"
 * with a link. The listener's browser connects to LiveATC directly: nothing is fetched,
 * relayed, recorded or stored by our server, and it must stay that way. Do not add a
 * proxy, and do not dress requests up as coming from LiveATC's own site.
 *
 * LiveATC publishes no list of its channels, so the ones offered here are the usual
 * names for the kinds of frequency the airport has. Some will not exist; the player
 * says so and points to LiveATC's own page.
 */

export interface AtcChannel {
  /** LiveATC's name for the stream, e.g. "kjfk_twr". */
  mount: string;
  /** "Tower" */
  label: string;
  /** "119.100", when we know the frequency. */
  mhz?: string;
}

/** Frequency type (as OurAirports labels it) -> stream suffix and plain name, in listening order. */
const KINDS: [type: string, suffix: string, label: string][] = [
  ['TWR', 'twr', 'Tower'],
  ['GND', 'gnd', 'Ground'],
  ['APP', 'app', 'Approach'],
  ['DEP', 'dep', 'Departure'],
  ['CLD', 'del', 'Clearance'],
  ['ATIS', 'atis', 'Airport information'],
];

/** Channels worth offering for an airport, from the frequencies we know it has. */
export function channelsFor(
  icao: string,
  frequencies: [type: string, description: string, mhz: number][] | undefined
): AtcChannel[] {
  const code = icao.toLowerCase();
  if (!/^[a-z0-9]{4}$/.test(code)) return [];
  const channels: AtcChannel[] = [];
  for (const [type, suffix, label] of KINDS) {
    const match = frequencies?.find((f) => f[0] === type);
    // With no frequency data at all, the three every towered airport has are still worth a try.
    if (!match && (frequencies?.length || !['twr', 'gnd', 'app'].includes(suffix))) continue;
    channels.push({ mount: `${code}_${suffix}`, label, mhz: match?.[2].toFixed(3) });
  }
  return channels;
}

export const streamUrl = (mount: string) => `https://d.liveatc.net/${mount}`;

export interface AtcState {
  /** IATA code of the airport being listened to, for the label. */
  airport: string;
  icao: string;
  channel: AtcChannel;
  status: 'connecting' | 'live' | 'failed';
}

// These are low-bitrate streams: a browser can take half a minute to buffer enough to start.
const CONNECT_TIMEOUT_MS = 45_000;

let state: AtcState | null = null;
let volume = 0.8;
let audio: HTMLAudioElement | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function set(next: AtcState | null) {
  state = next;
  for (const listener of listeners) listener();
}

function release() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (audio) {
    audio.onplaying = audio.onerror = audio.onwaiting = audio.onended = null;
    audio.pause();
    // Dropping the source is what actually closes the connection to the stream.
    audio.removeAttribute('src');
    audio.load();
    audio = null;
  }
}

export const atc = {
  play(airport: string, icao: string, channel: AtcChannel) {
    release();
    const element = new Audio();
    audio = element;
    element.preload = 'none';
    element.volume = volume;
    const mine = () => audio === element;
    const fail = () => {
      if (!mine()) return;
      release();
      set({ airport, icao, channel, status: 'failed' });
    };
    element.onplaying = () => {
      if (!mine()) return;
      if (timer) clearTimeout(timer);
      set({ airport, icao, channel, status: 'live' });
    };
    element.onwaiting = () => mine() && state?.status === 'live' && set({ ...state, status: 'connecting' });
    element.onerror = fail;
    element.onended = fail;
    timer = setTimeout(fail, CONNECT_TIMEOUT_MS);
    set({ airport, icao, channel, status: 'connecting' });
    element.src = streamUrl(channel.mount);
    element.play().catch(fail);
  },
  stop() {
    release();
    set(null);
  },
  setVolume(value: number) {
    volume = Math.min(1, Math.max(0, value));
    if (audio) audio.volume = volume;
    for (const listener of listeners) listener();
  },
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** What is playing, if anything. */
export function useAtc(): AtcState | null {
  return useSyncExternalStore(subscribe, () => state, () => null);
}

export function useAtcVolume(): number {
  return useSyncExternalStore(subscribe, () => volume, () => 0.8);
}
