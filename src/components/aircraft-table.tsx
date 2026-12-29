'use client';

import { useMemo, useRef, useState } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { useVirtualizer } from '@tanstack/react-virtual';
import { BellIcon, BellRingIcon, LocateFixedIcon, SearchIcon, StarIcon, XIcon } from 'lucide-react';
import { toast } from 'sonner';
import { useTick } from '@/hooks/use-tick';
import { useMediaQuery } from '@/hooks/use-media-query';
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@/components/ui/drawer';
import { flagEmoji } from '@/lib/flags';
import { flightStore } from '@/lib/flight-store';
import { findNotable } from '@/lib/notable';
import { findOverhead, OVERHEAD_RANGE_KM, type OverheadItem } from '@/lib/overhead';
import { requestLocation } from '@/lib/locate';
import { compass } from '@/lib/geo';
import { mapBus } from '@/lib/map-bus';
import { altUnit, altValue, fmtAlt, speedUnit, speedValue } from '@/lib/units';
import { cn } from '@/lib/utils';
import {
  alertsAtom,
  highlightedPlaneAtom,
  isLoadingAtom,
  mobileListAtom,
  selectedPlaneAtom,
  setSelectedPlaneAtom,
  showListAtom,
  unitsAtom,
  userLocationAtom,
  watchlistAtom,
} from '@/state/atoms';
import type { Plane } from '@/types';

type SortKey = 'hex' | 'callsign' | 'type' | 'alt' | 'gs' | 'track' | 'squawk';
type Tab = 'view' | 'military' | 'notable' | 'overhead' | 'watch';

const value = (p: Plane, key: SortKey): string | number => {
  switch (key) {
    case 'hex':
      return p.hex;
    case 'callsign':
      return p.callsign;
    case 'type':
      return p.type ?? '';
    case 'alt':
      return p.ground ? -1 : p.calt;
    case 'gs':
      return p.gs;
    case 'track':
      return p.track;
    case 'squawk':
      return p.squawk;
  }
};

/** How recently we heard from the aircraft, as the row's left edge. */
function freshness(ageS: number) {
  if (ageS < 15) return 'bg-emerald-500';
  if (ageS < 120) return 'bg-amber-400';
  return 'bg-zinc-500';
}

const EMPTY_TEXT: Record<Tab, string> = {
  view: 'No aircraft in this view. Zoom out or move the map.',
  military: 'No military aircraft are being tracked right now.',
  notable: 'Nothing unusual in the air right now.',
  overhead: 'Nothing above you right now. Aircraft appear here once they are high enough in your sky to see.',
  watch: 'Nothing starred yet. Select an aircraft and press the star to keep it here.',
};

const ROW_HEIGHT = 32;

/** Right-hand table: what is in view, plus worldwide lists of military, emergencies and starred aircraft. */
export default function AircraftTable() {
  const isLoading = useAtomValue(isLoadingAtom);
  const [showList, setShowList] = useAtom(showListAtom);
  const selectedHex = useAtomValue(selectedPlaneAtom);
  const setSelectedPlane = useSetAtom(setSelectedPlaneAtom);
  const setHighlighted = useSetAtom(highlightedPlaneAtom);
  const watchlist = useAtomValue(watchlistAtom);
  const units = useAtomValue(unitsAtom);
  const [alerts, setAlerts] = useAtom(alertsAtom);
  const [userLocation, setUserLocation] = useAtom(userLocationAtom);
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [mobileList, setMobileList] = useAtom(mobileListAtom);
  const [tab, setTab] = useState<Tab>('view');

  // On a phone the sheet covers the map, so picking an aircraft puts it away.
  const pick = (hex: string) => {
    setSelectedPlane(hex);
    setMobileList(false);
  };

  const toggleAlerts = () => {
    if (alerts) {
      setAlerts(false);
      return;
    }
    setAlerts(true);
    // In-page notices always work; system notifications need the browser's permission.
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => undefined);
    }
    toast.success('Alerts are on', {
      description:
        'You will hear when a starred aircraft takes off or lands, and when an emergency is declared.',
    });
  };
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'alt', desc: true });
  const scroller = useRef<HTMLDivElement>(null);
  const now = useTick(2000);

  const columns: { key: SortKey; label: string; className: string; numeric?: boolean }[] = [
    { key: 'callsign', label: 'Callsign', className: 'w-[92px]' },
    { key: 'type', label: 'Type', className: 'min-w-[44px]' },
    { key: 'alt', label: `Alt. ${altUnit(units)}`, className: 'w-[68px] text-right', numeric: true },
    { key: 'gs', label: `Spd. ${speedUnit(units)}`, className: 'w-[66px] text-right', numeric: true },
    { key: 'track', label: 'Trk.', className: 'w-[44px] text-right max-sm:hidden', numeric: true },
    { key: 'squawk', label: 'Sqk.', className: 'w-[44px] text-right' },
  ];

  const { rows, counts, notable, overhead } = useMemo(() => {
    const all = flightStore.planes;
    const starred = new Set(watchlist);
    const lists: Record<Tab, Plane[]> = { view: [], military: [], notable: [], overhead: [], watch: [] };

    for (const hex of mapBus.onScreen?.() ?? []) {
      const plane = flightStore.get(hex);
      if (plane) lists.view.push(plane);
    }
    for (const plane of all) {
      if (plane.lost) continue;
      if (plane.mil) lists.military.push(plane);
      if (starred.has(plane.hex)) lists.watch.push(plane);
    }

    const notable = findNotable(all);
    const overhead: OverheadItem[] = userLocation ? findOverhead(all, userLocation, now / 1000) : [];

    const q = query.trim().toLowerCase();
    let list = lists[tab];
    if (q) {
      list = list.filter(
        (p) =>
          p.callsign.toLowerCase().includes(q) ||
          p.hex.includes(q) ||
          p.type?.toLowerCase().includes(q) ||
          p.reg?.toLowerCase().includes(q)
      );
    }

    const dir = sort.desc ? -1 : 1;
    list = [...list].sort((a, b) => {
      const va = value(a, sort.key);
      const vb = value(b, sort.key);
      // Blanks sink to the bottom whichever way the column is sorted.
      if (va === '' && vb !== '') return 1;
      if (vb === '' && va !== '') return -1;
      return va < vb ? -dir : va > vb ? dir : 0;
    });

    return {
      rows: list,
      notable,
      overhead,
      counts: {
        view: lists.view.length,
        military: lists.military.length,
        notable: notable.reduce((n, group) => n + group.items.length, 0),
        overhead: overhead.length,
        watch: lists.watch.length,
      },
    };
    // Rebuilt on the 2 s tick; the store itself changes far more often.
  }, [now, sort, tab, query, watchlist, userLocation]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  if (isLoading || (isDesktop ? !showList : !mobileList)) return null;

  const nowS = now / 1000;
  const starred = new Set(watchlist);
  const tabs: { key: Tab; label: string; tone?: string }[] = [
    { key: 'view', label: 'In view' },
    { key: 'military', label: 'Military' },
    { key: 'notable', label: 'Notable' },
    { key: 'overhead', label: 'Overhead' },
    { key: 'watch', label: 'Starred' },
  ];

  const card = (
      <div
        className={cn(
          'bg-background text-muted-foreground flex h-full flex-col overflow-hidden',
          isDesktop && 'rounded-md border'
        )}
      >
        <div className="flex items-center gap-1.5 px-4 pt-3">
          <div className="min-w-0 flex-1">
            <div className="text-foreground text-sm leading-none font-semibold">Aircraft</div>
            <div className="mt-1.5 truncate text-xs tabular-nums">
              {counts.view.toLocaleString()} on screen · {flightStore.planes.length.toLocaleString()}{' '}
              worldwide
            </div>
          </div>
          <label className="focus-within:ring-ring/50 flex h-8 w-28 items-center gap-1.5 rounded-md border px-2 focus-within:ring-[3px]">
            <SearchIcon className="size-3.5 shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter list"
              aria-label="Filter this list"
              className="text-foreground placeholder:text-muted-foreground w-full min-w-0 bg-transparent text-xs outline-none"
            />
          </label>
          <button
            type="button"
            aria-pressed={alerts}
            aria-label="Alerts for starred aircraft and emergencies"
            title={
              alerts
                ? 'Alerts are on: starred aircraft taking off or landing, and new emergencies'
                : 'Turn on alerts for starred aircraft and emergencies'
            }
            onClick={toggleAlerts}
            className={cn(
              'focus-visible:ring-ring/50 flex size-8 items-center justify-center rounded-md outline-none focus-visible:ring-[3px]',
              alerts ? 'bg-primary text-primary-foreground' : 'hover:bg-accent hover:text-foreground'
            )}
          >
            {alerts ? <BellRingIcon className="size-4" /> : <BellIcon className="size-4" />}
          </button>
          <button
            type="button"
            aria-label="Close the aircraft list"
            title="Close the aircraft list (A)"
            onClick={() => (isDesktop ? setShowList(false) : setMobileList(false))}
            className="hover:bg-accent hover:text-foreground focus-visible:ring-ring/50 -mr-1.5 flex size-8 items-center justify-center rounded-md outline-none focus-visible:ring-[3px]"
          >
            <XIcon className="size-4" />
          </button>
        </div>

        <div className="px-4 pt-3 pb-3">
          <div className="grid grid-cols-5 rounded-md border p-0.5" role="tablist">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={cn(
                  'focus-visible:ring-ring/50 rounded-sm px-1 py-1 text-xs whitespace-nowrap outline-none focus-visible:ring-[3px]',
                  tab === t.key ? 'bg-accent text-accent-foreground' : 'hover:text-foreground'
                )}
              >
                {t.label}
                {/* The header already counts what is in view. */}
                {t.key !== 'view' && (t.key !== 'overhead' || userLocation) && (
                  <span className={cn('ml-1 tabular-nums', t.tone)}>{counts[t.key].toLocaleString()}</span>
                )}
              </button>
            ))}
          </div>
        </div>

        {tab === 'overhead' ? (
          <div className="min-h-0 flex-1 overflow-y-auto border-t" onMouseLeave={() => setHighlighted(null)}>
            {!userLocation ? (
              <div className="px-6 py-8 text-center text-xs leading-relaxed">
                See what is flying over you right now, and where in the sky to look for it.
                <button
                  type="button"
                  onClick={() => requestLocation(setUserLocation)}
                  className="bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:ring-ring/50 mx-auto mt-4 flex h-9 items-center gap-2 rounded-md px-4 text-sm font-medium outline-none focus-visible:ring-[3px]"
                >
                  <LocateFixedIcon className="size-4" />
                  Use my location
                </button>
              </div>
            ) : overhead.length === 0 ? (
              <div className="px-6 py-8 text-center text-xs leading-relaxed">{EMPTY_TEXT.overhead}</div>
            ) : (
              <>
                <div className="border-b px-4 py-2 text-xs leading-relaxed">
                  Within {OVERHEAD_RANGE_KM} km of you, highest in your sky first. Face the direction
                  shown and look up by the angle.
                </div>
                {overhead.map(({ plane, bearing, elevation, km }) => (
                  <button
                    key={plane.hex}
                    type="button"
                    onClick={() => pick(plane.hex)}
                    onMouseEnter={() => setHighlighted(plane.hex)}
                    className={cn(
                      'hover:bg-accent focus-visible:bg-accent border-border/60 flex h-11 w-full items-center gap-3 border-b px-4 text-left text-xs tabular-nums outline-none',
                      plane.hex === selectedHex && 'bg-accent'
                    )}
                  >
                    <span className="w-[84px] shrink-0">
                      <span className={cn('text-foreground block truncate font-medium', plane.mil && 'text-sky-400')}>
                        {plane.callsign || plane.hex.toUpperCase()}
                      </span>
                      <span className="block truncate">{plane.type || 'Unknown type'}</span>
                    </span>
                    <span className="min-w-0 flex-1 text-right">
                      <span className="text-foreground block truncate">
                        Look {compass(bearing)}, {Math.round(elevation)}° up
                      </span>
                      <span className="block truncate">
                        {fmtAlt(plane.calt, units)} · {km < 10 ? km.toFixed(1) : Math.round(km)} km away
                      </span>
                    </span>
                  </button>
                ))}
              </>
            )}
          </div>
        ) : tab === 'notable' ? (
          <div className="min-h-0 flex-1 overflow-y-auto border-t" onMouseLeave={() => setHighlighted(null)}>
            {notable.length === 0 ? (
              <div className="px-6 py-8 text-center text-xs leading-relaxed">{EMPTY_TEXT.notable}</div>
            ) : (
              notable.map((group) => (
                <div key={group.key} className="border-b py-2 last:border-none">
                  <div className="px-4 pb-1 text-xs">{group.title}</div>
                  {group.items.map(({ plane, note }) => (
                    <button
                      key={plane.hex}
                      type="button"
                      onClick={() => pick(plane.hex)}
                      onMouseEnter={() => setHighlighted(plane.hex)}
                      className={cn(
                        'hover:bg-accent focus-visible:bg-accent flex h-8 w-full items-center gap-3 px-4 text-left text-xs outline-none',
                        plane.hex === selectedHex && 'bg-accent'
                      )}
                    >
                      <span
                        className={cn(
                          'text-foreground w-[84px] shrink-0 truncate font-medium',
                          plane.mil && 'text-sky-400',
                          group.key === 'emergency' && 'text-red-500'
                        )}
                      >
                        {plane.callsign || plane.hex.toUpperCase()}
                      </span>
                      <span className="w-12 shrink-0 truncate">{plane.type}</span>
                      <span className="min-w-0 flex-1 truncate text-right">{note}</span>
                    </button>
                  ))}
                </div>
              ))
            )}
          </div>
        ) : (
          <>
        <div className="flex items-center border-y px-4 text-xs">
          {columns.map((col, i) => (
            <button
              key={col.key}
              type="button"
              onClick={() =>
                setSort((prev) =>
                  prev.key === col.key
                    ? { key: col.key, desc: !prev.desc }
                    : { key: col.key, desc: Boolean(col.numeric) }
                )
              }
              className={cn(
                'hover:text-foreground shrink-0 py-2 whitespace-nowrap outline-none focus-visible:underline',
                col.className,
                !col.className.includes('text-right') && 'text-left',
                sort.key === col.key && 'text-foreground font-medium',
                i === 0 && 'ml-6',
                col.key === 'type' && 'flex-1'
              )}
            >
              {col.label}
              {sort.key === col.key && <span className="ml-0.5">{sort.desc ? '▼' : '▲'}</span>}
            </button>
          ))}
        </div>

        <div
          ref={scroller}
          className="min-h-0 flex-1 overflow-y-auto"
          onMouseLeave={() => setHighlighted(null)}
        >
          {rows.length === 0 ? (
            <div className="px-6 py-8 text-center text-xs leading-relaxed">
              {query ? `Nothing in this list matches "${query}".` : EMPTY_TEXT[tab]}
            </div>
          ) : (
            <div className="relative" style={{ height: virtualizer.getTotalSize() }}>
              {virtualizer.getVirtualItems().map((item) => {
                const p = rows[item.index];
                const active = p.hex === selectedHex;
                const trend = p.ground ? '' : p.vrate > 2.5 ? '▲' : p.vrate < -2.5 ? '▼' : '';
                return (
                  <button
                    key={p.hex}
                    type="button"
                    onClick={() => pick(p.hex)}
                    onMouseEnter={() => setHighlighted(p.hex)}
                    className={cn(
                      'hover:bg-accent focus-visible:bg-accent absolute top-0 left-0 flex w-full items-center border-b border-border/60 px-4 text-left text-xs tabular-nums outline-none',
                      active ? 'bg-accent text-foreground' : 'text-foreground/90'
                    )}
                    style={{ height: ROW_HEIGHT, transform: `translateY(${item.start}px)` }}
                  >
                    <span
                      className={cn(
                        'absolute inset-y-0 left-0 w-[3px]',
                        p.estimated ? 'bg-zinc-700' : freshness(nowS - p.t)
                      )}
                    />
                    <span className="w-6 shrink-0">{flagEmoji(p.country)}</span>
                    <span
                      className={cn(
                        'flex w-[92px] shrink-0 items-center gap-1 truncate',
                        active && 'font-medium',
                        p.mil && 'text-sky-400'
                      )}
                    >
                      <span className="truncate">{p.callsign || '—'}</span>
                      {starred.has(p.hex) && (
                        <StarIcon className="size-2.5 shrink-0 fill-amber-400 text-amber-400" />
                      )}
                    </span>
                    <span className="min-w-[44px] flex-1 truncate">{p.type}</span>
                    <span className="w-[68px] shrink-0 text-right">
                      {p.ground ? (
                        'ground'
                      ) : (
                        <>
                          <span className="text-muted-foreground mr-0.5 text-[9px]">{trend}</span>
                          {altValue(p.calt, units)}
                        </>
                      )}
                    </span>
                    <span className="w-[66px] shrink-0 text-right">{speedValue(p.gs, units)}</span>
                    <span className="w-[44px] shrink-0 text-right max-sm:hidden">{Math.round(p.track)}°</span>
                    <span
                      className={cn('w-[44px] shrink-0 text-right', p.emergency && 'text-red-500')}
                    >
                      {p.squawk}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

          </>
        )}

        <div className="flex items-center gap-3 border-t px-4 py-2.5 text-xs whitespace-nowrap">
          {(
            [
              ['bg-emerald-500', 'Under 15 s ago'],
              ['bg-amber-400', 'Under 2 min'],
              ['bg-zinc-500', 'Older'],
              ['bg-zinc-700', 'Estimated'],
            ] as const
          ).map(([tone, label]) => (
            <span key={label} className="flex items-center gap-1.5">
              <span className={cn('size-2 rounded-full', tone)} />
              {label}
            </span>
          ))}
        </div>
      </div>
  );

  if (isDesktop) {
    return (
      <div className="absolute top-20 right-4 bottom-20 w-[430px] min-[1360px]:top-4">{card}</div>
    );
  }

  return (
    <Drawer open={mobileList} onOpenChange={setMobileList}>
      <DrawerContent>
        <DrawerHeader className="hidden">
          <DrawerTitle>Aircraft</DrawerTitle>
        </DrawerHeader>
        <div className="h-[72vh]">{card}</div>
      </DrawerContent>
    </Drawer>
  );
}
