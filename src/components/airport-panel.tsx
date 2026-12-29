'use client';

import { useMemo, useState } from 'react';
import useSWR from 'swr';
import { useAtomValue, useSetAtom } from 'jotai';
import { ClipboardListIcon, InfoIcon, XIcon } from 'lucide-react';
import { useMediaQuery } from '@/hooks/use-media-query';
import { Button } from '@/components/ui/button';
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerTrigger } from '@/components/ui/drawer';
import AirportBoard from '@/components/airport-board';
import AtcPlayer from '@/components/atc-player';
import { useTick } from '@/hooks/use-tick';
import {
  airportsByCode,
  runwayWind,
  useAirportExtra,
  useAirports,
  useRunways,
  type AirportExtra,
} from '@/lib/airports';
import { isoFlag } from '@/lib/flags';
import { airlineName } from '@/lib/registry';
import { flightStore } from '@/lib/flight-store';
import { bearingDeg, distanceKm } from '@/lib/geo';
import { fmtAlt, type Units } from '@/lib/units';
import { cn } from '@/lib/utils';
import {
  highlightedPlaneAtom,
  selectAirportAtom,
  selectedAirportAtom,
  selectedPlaneAtom,
  setSelectedPlaneAtom,
  unitsAtom,
} from '@/state/atoms';
import type { Metar, Plane, Taf, TafPeriod } from '@/types';

const NEAR_KM = 90;
const GROUND_KM = 8;
/** Above this (metres), traffic is passing over, not using the airport. */
const CEILING_M = 5500;

type Nearby = { plane: Plane; km: number };

/** Height above the airport, in feet: label and upper bound. */
const BANDS: [label: string, ceilingFt: number][] = [
  ['Below 3,000 ft', 3000],
  ['3,000 to 10,000', 10000],
  ['10,000 to 25,000', 25000],
  ['Above 25,000', Infinity],
];

const regionNames =
  typeof Intl !== 'undefined' ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;

function countryName(iso: string) {
  try {
    return regionNames?.of(iso) ?? iso;
  } catch {
    return iso;
  }
}

function Row({ entry, detail }: { entry: Nearby; detail: string }) {
  const setSelectedPlane = useSetAtom(setSelectedPlaneAtom);
  const setHighlighted = useSetAtom(highlightedPlaneAtom);
  const { plane, km } = entry;

  return (
    <button
      type="button"
      onClick={() => {
        setHighlighted(null);
        setSelectedPlane(plane.hex);
      }}
      onMouseEnter={() => setHighlighted(plane.hex)}
      onMouseLeave={() => setHighlighted(null)}
      className="hover:bg-accent focus-visible:bg-accent border-muted flex h-8 w-full items-center gap-2 border-b px-4 text-left text-xs tabular-nums outline-none last:border-none"
    >
      <span className={cn('text-foreground w-[84px] shrink-0 truncate', plane.mil && 'text-sky-400')}>
        {plane.callsign || plane.hex.toUpperCase()}
      </span>
      <span className="min-w-0 flex-1 truncate">{plane.type}</span>
      <span className="shrink-0">{detail}</span>
      <span className="w-12 shrink-0 text-right">{Math.round(km)} km</span>
    </button>
  );
}

function Section({
  title,
  empty,
  entries,
  detail,
}: {
  title: string;
  empty: string;
  entries: Nearby[];
  detail: (plane: Plane) => string;
}) {
  return (
    <div className="border-t py-2">
      <div className="flex justify-between px-4 pb-1 text-xs">
        <span>{title}</span>
        <span className="text-foreground tabular-nums">{entries.length}</span>
      </div>
      {entries.length === 0 ? (
        <div className="px-4 py-1.5 text-xs">{empty}</div>
      ) : (
        entries.slice(0, 12).map((entry) => (
          <Row key={entry.plane.hex} entry={entry} detail={detail(entry.plane)} />
        ))
      )}
    </div>
  );
}

const CATEGORY: Record<string, { label: string; tone: string }> = {
  VFR: { label: 'Clear flying weather', tone: 'bg-emerald-500' },
  MVFR: { label: 'Marginal visibility', tone: 'bg-sky-500' },
  IFR: { label: 'Low cloud or poor visibility', tone: 'bg-red-500' },
  LIFR: { label: 'Very low cloud or visibility', tone: 'bg-fuchsia-500' },
};

const CLOUD: Record<string, string> = {
  FEW: 'Few clouds',
  SCT: 'Scattered',
  BKN: 'Broken',
  OVC: 'Overcast',
  CLR: 'Clear',
  SKC: 'Clear',
  CAVOK: 'Clear',
};

async function fetchMetar(icao: string): Promise<Metar | null> {
  const res = await fetch(`/api/metar/${icao}`);
  if (!res.ok) throw new Error(`metar: HTTP ${res.status}`);
  return (await res.json()).metar;
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="border-muted flex min-h-8 items-center justify-between gap-3 border-b last:border-none">
      <dt>{label}</dt>
      <dd className="text-foreground min-w-0 truncate text-right tabular-nums">{value}</dd>
    </div>
  );
}

function Weather({ icao, units }: { icao: string; units: Units }) {
  const { data: metar, error, isLoading } = useSWR(['metar', icao], () => fetchMetar(icao), {
    refreshInterval: 5 * 60_000,
    revalidateOnFocus: false,
  });

  if (isLoading) return <div className="px-4 py-2 text-xs">Loading the latest weather report…</div>;
  if (error || !metar) {
    return <div className="px-4 py-2 text-xs">No weather report is available for this airport.</div>;
  }

  const category = metar.category ? CATEGORY[metar.category] : undefined;
  const ageMin = Math.max(0, Math.round((Date.now() / 1000 - metar.observed) / 60));
  const metric = units === 'metric';
  const wind =
    metar.windKt === null
      ? '—'
      : metar.windKt < 1
        ? 'Calm'
        : `${metar.windDir === null ? 'Variable' : `${String(metar.windDir).padStart(3, '0')}°`} at ${
            metric ? `${Math.round(metar.windKt * 1.852)} km/h` : `${metar.windKt} kt`
          }${
            metar.gustKt
              ? `, gusts ${metric ? Math.round(metar.gustKt * 1.852) : metar.gustKt}`
              : ''
          }`;
  const ceiling = metar.clouds.find((c) => c.cover === 'BKN' || c.cover === 'OVC');
  const lowest = ceiling ?? metar.clouds[0];

  return (
    <div className="px-4">
      {category && (
        <div className="mb-1 flex items-center gap-2 text-xs">
          <span className={cn('size-2 rounded-full', category.tone)} />
          <span className="text-foreground">{category.label}</span>
          <span className="ml-auto">{ageMin} min ago</span>
        </div>
      )}
      <dl className="text-xs">
        <Fact label="Wind" value={wind} />
        <Fact
          label="Temperature"
          value={metar.temp === null ? '—' : `${Math.round(metar.temp)} °C`}
        />
        <Fact
          label="Visibility"
          value={
            metar.visibility === null
              ? '—'
              : `${metar.visibility} mi${metar.weather ? `, ${metar.weather}` : ''}`
          }
        />
        <Fact
          label="Cloud"
          value={
            lowest
              ? `${CLOUD[lowest.cover] ?? lowest.cover}${
                  lowest.baseFt === null ? '' : ` at ${fmtAlt(lowest.baseFt * 0.3048, units)}`
                }`
              : 'Clear'
          }
        />
        <Fact
          label="Pressure"
          value={metar.pressureHpa === null ? '—' : `${Math.round(metar.pressureHpa)} hPa`}
        />
      </dl>
      <div className="mt-2 font-mono text-[0.6875rem] leading-relaxed break-words select-text">
        {metar.raw}
      </div>
    </div>
  );
}

async function fetchTaf(icao: string): Promise<Taf | null> {
  const res = await fetch(`/api/taf/${icao}`);
  if (!res.ok) throw new Error(`taf: HTTP ${res.status}`);
  return (await res.json()).taf;
}

/** The same four flying-weather grades a report carries, worked out for a forecast period. */
function grade(period: TafPeriod): string | null {
  const ceiling = period.clouds.find((c) => c.cover === 'BKN' || c.cover === 'OVC')?.baseFt ?? null;
  const vis = period.visibility === null ? null : parseFloat(period.visibility);
  if (ceiling === null && (vis === null || Number.isNaN(vis)) && period.clouds.length === 0) return null;
  const c = ceiling ?? Infinity;
  const v = vis === null || Number.isNaN(vis) ? Infinity : vis;
  if (c < 500 || v < 1) return 'LIFR';
  if (c < 1000 || v < 3) return 'IFR';
  if (c <= 3000 || v <= 5) return 'MVFR';
  return 'VFR';
}

const hour = (s: number) =>
  new Date(s * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function periodText(period: TafPeriod, units: Units): string {
  const metric = units === 'metric';
  const parts: string[] = [];
  if (period.windKt !== null) {
    const speed = (kt: number) => (metric ? Math.round(kt * 1.852) : kt);
    parts.push(
      period.windKt < 1
        ? 'Calm'
        : `${period.windDir === null ? 'Variable' : `${String(period.windDir).padStart(3, '0')}°`} ${speed(period.windKt)}${
            period.gustKt ? ` gusting ${speed(period.gustKt)}` : ''
          } ${metric ? 'km/h' : 'kt'}`
    );
  }
  if (period.weather) parts.push(period.weather);
  const ceiling = period.clouds.find((c) => c.cover === 'BKN' || c.cover === 'OVC') ?? period.clouds[0];
  if (ceiling) {
    parts.push(
      `${CLOUD[ceiling.cover] ?? ceiling.cover}${
        ceiling.baseFt === null ? '' : ` at ${fmtAlt(ceiling.baseFt * 0.3048, units)}`
      }`
    );
  }
  const miles = period.visibility && !period.visibility.includes('+') ? parseFloat(period.visibility) : NaN;
  if (!Number.isNaN(miles)) {
    const shown = metric ? miles * 1.609 : miles;
    parts.push(`${shown < 10 ? Math.round(shown * 10) / 10 : Math.round(shown)} ${metric ? 'km' : 'mi'} visibility`);
  }
  return parts.join(', ') || 'No change given';
}

/** What the airport's own forecasters expect over the next day or so. */
function Forecast({ icao, units }: { icao: string; units: Units }) {
  const { data: taf, error, isLoading } = useSWR(['taf', icao], () => fetchTaf(icao), {
    refreshInterval: 15 * 60_000,
    revalidateOnFocus: false,
  });

  if (isLoading) return <div className="px-4 py-1.5 text-xs">Loading the forecast…</div>;
  const nowS = Date.now() / 1000;
  const periods = (taf?.periods ?? []).filter((p) => p.to > nowS).slice(0, 8);
  if (error || !taf || periods.length === 0) {
    return <div className="px-4 py-1.5 text-xs">This airport does not publish a forecast.</div>;
  }

  return (
    <div className="px-4">
      <div className="space-y-2">
        {periods.map((period, i) => {
          const tone = CATEGORY[grade(period) ?? '']?.tone;
          const passing =
            period.change === 'TEMPO' || period.change === 'PROB' || period.probability !== null;
          const lead = period.probability
            ? `${period.probability}% chance`
            : period.change === 'TEMPO'
              ? 'At times'
              : period.change === 'BECMG'
                ? 'Becoming'
                : null;
          return (
            <div key={i} className={cn('flex gap-2 text-xs', passing && 'pl-3')}>
              <span
                className={cn('mt-1 size-2 shrink-0 rounded-full', tone ?? 'bg-muted-foreground/40')}
              />
              <div className="min-w-0">
                <div className="tabular-nums">
                  {period.from <= nowS ? 'Now' : hour(period.from)} to {hour(period.to)}
                  {lead && <span className="ml-1.5">· {lead}</span>}
                </div>
                <div className="text-foreground leading-snug">{periodText(period, units)}</div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-2 text-xs">Times are in your time zone.</div>
      <div className="mt-2 font-mono text-[0.6875rem] leading-relaxed break-words select-text">
        {taf.raw}
      </div>
    </div>
  );
}

const FREQUENCY: Record<string, string> = {
  TWR: 'Tower',
  GND: 'Ground',
  APP: 'Approach',
  DEP: 'Departure',
  ARR: 'Arrival',
  DIR: 'Director',
  ATIS: 'Recorded airport information',
  CLD: 'Clearance delivery',
  CTAF: 'Common traffic frequency',
  UNIC: 'Unicom',
  AFIS: 'Flight information',
  CNTR: 'Area control',
  ACC: 'Area control',
  'A/D': 'Approach and departure',
  FSS: 'Flight service',
  ASOS: 'Automated weather',
  AWOS: 'Automated weather',
  RDO: 'Radio',
  INFO: 'Information',
  RDR: 'Radar',
  OPS: 'Operations',
};
/** The order someone listening along would want them in. */
const FREQUENCY_ORDER = ['ATIS', 'CLD', 'GND', 'TWR', 'DEP', 'APP', 'ARR', 'DIR', 'A/D', 'CNTR', 'ACC'];

/** Published voice frequencies. Reference only: nothing here plays audio. */
function Frequencies({ extra }: { extra: AirportExtra | undefined }) {
  const rows = [...(extra?.f ?? [])].sort((a, b) => {
    const rank = (type: string) => {
      const i = FREQUENCY_ORDER.indexOf(type);
      return i < 0 ? FREQUENCY_ORDER.length : i;
    };
    return rank(a[0]) - rank(b[0]) || a[2] - b[2];
  });
  if (rows.length === 0) return <div className="px-4 py-1.5 text-xs">No frequencies are listed.</div>;

  return (
    <dl className="px-4 text-xs">
      {rows.slice(0, 16).map(([type, description, mhz], i) => (
        <div
          key={`${type}-${mhz}-${i}`}
          className="border-muted flex min-h-8 items-center justify-between gap-3 border-b last:border-none"
        >
          <dt className="min-w-0 truncate" title={description || undefined}>
            {FREQUENCY[type] || description || type}
            {FREQUENCY[type] && description && (
              <span className="text-muted-foreground/70 ml-1.5 lowercase">{description}</span>
            )}
          </dt>
          <dd className="text-foreground shrink-0 font-mono tabular-nums">{mhz.toFixed(3)}</dd>
        </div>
      ))}
    </dl>
  );
}

interface WikiSummary {
  thumbnail?: { source: string; width: number; height: number };
  content_urls?: { desktop?: { page?: string } };
}

/** The lead photo of the airport's Wikipedia article, when it has one that is a photo. */
function Photo({ title, name }: { title: string; name: string }) {
  const { data } = useSWR(
    ['wiki', title],
    async () => {
      const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${title}`);
      if (!res.ok) throw new Error(`wikipedia: HTTP ${res.status}`);
      return (await res.json()) as WikiSummary;
    },
    { revalidateOnFocus: false, shouldRetryOnError: false }
  );
  const [failed, setFailed] = useState(false);

  const src = data?.thumbnail?.source;
  // Many articles lead with the airport's logo or a diagram; those make poor banners.
  if (!src || failed || /logo|diagram|\.svg/i.test(src) || data!.thumbnail!.width < data!.thumbnail!.height) {
    return null;
  }

  return (
    <div className="relative h-24 shrink-0 overflow-hidden border-b">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={name}
        loading="lazy"
        onError={() => setFailed(true)}
        className="size-full object-cover"
      />
      <a
        href={data?.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${title}`}
        target="_blank"
        rel="noreferrer"
        className="absolute right-1.5 bottom-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[0.625rem] text-white hover:bg-black/80"
      >
        Photo: Wikipedia
      </a>
    </div>
  );
}

/** Each runway with today's wind on it, and which end that wind favours. */
function Runways({ code, icao }: { code: string; icao: string }) {
  const runways = useRunways(code);
  const { data: metar } = useSWR(['metar', icao], () => fetchMetar(icao), {
    refreshInterval: 5 * 60_000,
    revalidateOnFocus: false,
  });

  if (runways.length === 0) return <div className="px-4 py-1.5 text-xs">No runway data.</div>;

  const hasWind = Boolean(metar && metar.windDir !== null && metar.windKt && metar.windKt >= 3);
  const rows = runways
    .map((runway) => ({
      runway,
      wind: hasWind ? runwayWind(runway, metar!.windDir!, metar!.windKt!) : null,
    }))
    .sort((a, b) => b.runway.lengthFt - a.runway.lengthFt);
  const strongest = Math.max(1, ...rows.map((r) => r.wind?.headwindKt ?? 0));

  return (
    <div className="space-y-2.5 px-4">
      {rows.map(({ runway, wind }) => (
        <div key={`${runway.low}-${runway.high}`} className="text-xs">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-foreground font-medium">
              {runway.low} / {runway.high}
            </span>
            <span className="tabular-nums">
              {runway.lengthFt.toLocaleString()} ft, {Math.round(runway.lengthFt * 0.3048).toLocaleString()} m
            </span>
          </div>
          {wind && (
            <>
              <div className="bg-muted mt-1.5 h-1.5 overflow-hidden rounded-full">
                <div
                  className="bg-foreground h-full rounded-full"
                  style={{ width: `${(wind.headwindKt / strongest) * 100}%` }}
                />
              </div>
              <div className="mt-1 flex justify-between tabular-nums">
                <span>
                  Favours <span className="text-foreground">{wind.end}</span>
                </span>
                <span>
                  {Math.round(wind.headwindKt)} kt headwind, {Math.round(wind.crosswindKt)} kt across
                </span>
              </div>
            </>
          )}
        </div>
      ))}
      {!hasWind && <div className="text-xs">Wind is calm or unreported, so no end is favoured.</div>}
    </div>
  );
}

/** Horizontal bars for a small ranked list. */
function Bars({ rows, empty }: { rows: [label: string, count: number][]; empty: string }) {
  if (rows.length === 0) return <div className="px-4 py-1.5 text-xs">{empty}</div>;
  const max = Math.max(1, ...rows.map(([, n]) => n));
  return (
    <div className="space-y-1.5 px-4">
      {rows.map(([label, count]) => (
        <div key={label} className="flex items-center gap-2 text-xs">
          <span className="w-24 shrink-0 truncate" title={label}>
            {label}
          </span>
          <div className="bg-muted h-1.5 flex-1 overflow-hidden rounded-full">
            <div
              className="bg-foreground h-full rounded-full"
              style={{ width: `${(count / max) * 100}%` }}
            />
          </div>
          <span className="text-foreground w-6 shrink-0 text-right tabular-nums">{count}</span>
        </div>
      ))}
    </div>
  );
}

function top(counts: Map<string, number>, limit: number): [string, number][] {
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-t py-3">
      <div className="px-4 pb-2 text-xs">{title}</div>
      {children}
    </div>
  );
}

/**
 * Left panel for an airport. We have no schedule data, so "arriving" and "departing"
 * are read off what the aircraft nearby are doing: descending towards the field, or
 * climbing away from it.
 */
export default function AirportPanel() {
  const code = useAtomValue(selectedAirportAtom);
  const selectedHex = useAtomValue(selectedPlaneAtom);
  const selectAirport = useSetAtom(selectAirportAtom);
  const units: Units = useAtomValue(unitsAtom);
  useAirports(); // re-render once the airport list has loaded
  const now = useTick(2000);
  const [boardOpen, setBoardOpen] = useState(false);
  // On a narrow window the card is a pull-up sheet behind a button. Someone who arrived
  // on an airport's own page or link came for that card, so it starts open for them.
  const [sheetOpen, setSheetOpen] = useState(
    () =>
      typeof window !== 'undefined' &&
      (window.location.pathname.startsWith('/airport/') ||
        new URLSearchParams(window.location.search).has('airport'))
  );
  const isDesktop = useMediaQuery('(min-width: 768px)');

  const airport = code ? airportsByCode.get(code) : undefined;
  const extra = useAirportExtra(airport?.iata);

  const traffic = useMemo(() => {
    const inbound: Nearby[] = [];
    const outbound: Nearby[] = [];
    const ground: Nearby[] = [];
    const bands = new Map<string, number>(BANDS.map(([label]) => [label, 0]));
    const types = new Map<string, number>();
    const operators = new Map<string, number>();
    if (!airport) return { inbound, outbound, ground, bands: [], types: [], operators: [] };

    const elevationM = airport.elevationFt * 0.3048;
    for (const plane of flightStore.planes) {
      // Estimates are projections; they say nothing about who is really using the airport.
      if (plane.lost || plane.estimated || Math.abs(plane.clat - airport.lat) > 1.2) continue;
      const km = distanceKm(airport.lat, airport.lon, plane.clat, plane.clon);
      if (km > NEAR_KM) continue;

      if (plane.ground || (km < GROUND_KM && plane.calt - elevationM < 60 && plane.gs < 40)) {
        if (km < GROUND_KM) ground.push({ plane, km });
        continue;
      }

      // Everything airborne nearby feeds the charts, overflights included.
      const aboveFt = (plane.calt - elevationM) * 3.28084;
      const band = BANDS.find(([, ceiling]) => aboveFt < ceiling) ?? BANDS[BANDS.length - 1];
      bands.set(band[0], (bands.get(band[0]) ?? 0) + 1);
      if (plane.type) types.set(plane.type, (types.get(plane.type) ?? 0) + 1);
      // Airline flights use a three-letter operator code followed by the flight number.
      const operator = /^([A-Z]{3})\d/.exec(plane.callsign)?.[1];
      if (operator) operators.set(operator, (operators.get(operator) ?? 0) + 1);

      if (plane.calt - elevationM > CEILING_M) continue;

      // Angle between where the aircraft is heading and the direction of the airport.
      const toAirport = bearingDeg(plane.clat, plane.clon, airport.lat, airport.lon);
      const off = Math.abs(((plane.track - toAirport + 540) % 360) - 180);
      if (off < 60 && plane.vrate < 1) inbound.push({ plane, km });
      else if (off > 110 && plane.vrate > -1) outbound.push({ plane, km });
    }

    const byDistance = (a: Nearby, b: Nearby) => a.km - b.km;
    return {
      inbound: inbound.sort(byDistance),
      outbound: outbound.sort(byDistance),
      ground: ground.sort(byDistance),
      bands: [...bands.entries()],
      types: top(types, 5),
      operators: top(operators, 5),
    };
    // Recomputed on the 2 s tick, from dead-reckoned positions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [airport, now]);

  if (!airport || selectedHex) return null;

  const card = (
      <div
        className={cn(
          'bg-background text-muted-foreground pointer-events-auto flex max-h-full flex-col overflow-hidden',
          isDesktop && 'rounded-md border'
        )}
      >
        {extra?.w && <Photo key={extra.w} title={extra.w} name={airport.name} />}
        <div className="shrink-0 px-4 pt-4 pb-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-foreground text-sm leading-none font-semibold">
                {airport.iata}
                <span className="text-muted-foreground ml-2 font-mono text-xs font-normal">
                  {airport.icao}
                </span>
              </div>
              <div className="text-foreground mt-2 text-xs leading-snug">{airport.name}</div>
              <div className="mt-1 text-xs">
                {isoFlag(airport.country)} {[airport.city, countryName(airport.country)].filter(Boolean).join(', ')}
              </div>
            </div>
            <button
              type="button"
              aria-label="Close"
              title="Close (Esc)"
              onClick={() => selectAirport(null)}
              className="hover:bg-accent hover:text-foreground focus-visible:ring-ring/50 -mt-1 -mr-1.5 flex size-7 shrink-0 items-center justify-center rounded-md outline-none focus-visible:ring-[3px]"
            >
              <XIcon className="size-4" />
            </button>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2">
            {(
              [
                ['Arriving', traffic.inbound.length],
                ['Departing', traffic.outbound.length],
                ['On ground', traffic.ground.length],
              ] as const
            ).map(([label, count]) => (
              <div key={label} className="rounded-md border px-3 py-2">
                <div className="text-xs">{label}</div>
                <div className="text-foreground mt-1 text-sm font-medium tabular-nums">{count}</div>
              </div>
            ))}
          </div>
          <div className="mt-2 text-xs">
            Elevation {fmtAlt(airport.elevationFt * 0.3048, units)}. Counts are aircraft within{' '}
            {NEAR_KM} km, judged by where they are heading.
          </div>
          <AtcPlayer key={airport.icao} airport={airport} extra={extra} />
          <button
            type="button"
            onClick={() => setBoardOpen(true)}
            className="text-foreground hover:bg-accent focus-visible:ring-ring/50 mt-2 flex h-9 w-full items-center justify-center gap-2 rounded-md border text-xs font-medium outline-none focus-visible:ring-[3px]"
          >
            <ClipboardListIcon className="size-4" />
            Arrivals and departures board
          </button>
          <AirportBoard
            airport={airport}
            inbound={traffic.inbound}
            outbound={traffic.outbound}
            ground={traffic.ground}
            units={units}
            now={now}
            open={boardOpen}
            onOpenChange={setBoardOpen}
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <Block title="Weather">
            <Weather icao={airport.icao} units={units} />
          </Block>
          <Block title="Forecast">
            <Forecast icao={airport.icao} units={units} />
          </Block>
          <Block title="Runways and today's wind">
            <Runways code={airport.iata} icao={airport.icao} />
          </Block>
          <Block title="Radio frequencies (MHz)">
            <Frequencies extra={extra} />
          </Block>
          <Block title={`In the air within ${NEAR_KM} km, by height above the airport`}>
            <Bars rows={traffic.bands as [string, number][]} empty="No aircraft nearby." />
          </Block>
          <Block title="Most common aircraft types nearby">
            <Bars rows={traffic.types} empty="No typed aircraft nearby." />
          </Block>
          <Block title="Busiest airlines nearby">
            <Bars
              rows={traffic.operators.map(([code, n]) => [airlineName(code), n])}
              empty="No airline flights nearby."
            />
          </Block>
          <Section
            title="Arriving"
            empty="Nothing on approach right now."
            entries={traffic.inbound}
            detail={(p) => fmtAlt(p.calt, units)}
          />
          <Section
            title="Departing"
            empty="Nothing climbing out right now."
            entries={traffic.outbound}
            detail={(p) => fmtAlt(p.calt, units)}
          />
          <Section
            title="On the ground"
            empty="No aircraft reporting from the ground here."
            entries={traffic.ground}
            detail={(p) => (p.gs > 2 ? 'taxiing' : 'parked')}
          />
        </div>
      </div>
  );

  if (isDesktop) {
    return (
      <div className="pointer-events-none absolute top-20 bottom-20 left-4 flex w-[340px] flex-col justify-start">
        {card}
      </div>
    );
  }

  return (
    <div className="absolute bottom-[4.5rem] left-4">
      <div className="bg-background text-muted-foreground rounded-md border p-2">
        <Drawer open={sheetOpen} onOpenChange={setSheetOpen}>
          <DrawerTrigger asChild>
            <Button variant="outline">
              <InfoIcon className="size-4" />
              {airport.iata} details
            </Button>
          </DrawerTrigger>
          <DrawerContent>
            <DrawerHeader className="hidden">
              <DrawerTitle>{airport.name}</DrawerTitle>
            </DrawerHeader>
            <div className="flex max-h-[72vh] flex-col overflow-hidden">{card}</div>
          </DrawerContent>
        </Drawer>
      </div>
    </div>
  );
}
