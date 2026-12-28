'use client';

import { useMemo, useState } from 'react';
import useSWR from 'swr';
import { useAtomValue, useSetAtom } from 'jotai';
import { ClipboardListIcon, RadioIcon, XIcon } from 'lucide-react';
import AirportBoard from '@/components/airport-board';
import { openRadio, radioUrl } from '@/lib/radio';
import { useTick } from '@/hooks/use-tick';
import { airportsByCode, runwayWind, useAirports, useRunways } from '@/lib/airports';
import { isoFlag } from '@/lib/flags';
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
import type { Metar, Plane } from '@/types';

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
          <span className="w-24 shrink-0 truncate">{label}</span>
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

  const airport = code ? airportsByCode.get(code) : undefined;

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

  return (
    <div className="pointer-events-none absolute top-20 bottom-20 left-4 hidden w-[340px] flex-col justify-start md:flex">
      <div className="bg-background text-muted-foreground pointer-events-auto flex max-h-full flex-col overflow-hidden rounded-md border">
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
          <a
            href={radioUrl(airport.icao)}
            target="_blank"
            rel="noreferrer"
            title="Opens this airport's live radio on LiveATC in a small window beside the map"
            onClick={(event) => {
              if (openRadio(airport.icao)) event.preventDefault();
            }}
            className="text-foreground hover:bg-accent focus-visible:ring-ring/50 mt-3 flex h-9 items-center justify-center gap-2 rounded-md border text-xs font-medium outline-none focus-visible:ring-[3px]"
          >
            <RadioIcon className="size-4" />
            Listen to air traffic control
          </a>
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
          <Block title="Runways and today's wind">
            <Runways code={airport.iata} icao={airport.icao} />
          </Block>
          <Block title={`In the air within ${NEAR_KM} km, by height above the airport`}>
            <Bars rows={traffic.bands as [string, number][]} empty="No aircraft nearby." />
          </Block>
          <Block title="Most common aircraft types nearby">
            <Bars rows={traffic.types} empty="No typed aircraft nearby." />
          </Block>
          <Block title="Busiest operators nearby, by callsign code">
            <Bars rows={traffic.operators} empty="No airline flights nearby." />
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
    </div>
  );
}
