'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Check, MapPinIcon, PlaneIcon, SearchIcon, TowerControlIcon } from 'lucide-react';
import { flightStore } from '@/lib/flight-store';
import { mapBus } from '@/lib/map-bus';
import { searchPlaces, type Place } from '@/lib/places';
import { airportsByCode, searchAirports, useAirports, type AirportInfo } from '@/lib/airports';
import type { Plane } from '@/types';
import { useVirtualizer } from '@tanstack/react-virtual';

import {
  isLoadingAtom,
  selectAirportAtom,
  selectedAirportAtom,
  selectedPlaneAtom,
  setSelectedPlaneAtom,
  storeVersionAtom,
} from '@/state/atoms';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';

type Item =
  | { kind: 'airport'; airport: AirportInfo }
  | { kind: 'place'; place: Place }
  | { kind: 'plane'; plane: Plane };

export default function Search() {
  const parentRef = useRef<HTMLDivElement>(null);

  const isLoading = useAtomValue(isLoadingAtom);
  const version = useAtomValue(storeVersionAtom);
  const selectedHex = useAtomValue(selectedPlaneAtom);
  const selectedAirportCode = useAtomValue(selectedAirportAtom);
  const setSelectedPlane = useSetAtom(setSelectedPlaneAtom);
  const selectAirport = useSetAtom(selectAirportAtom);
  const airports = useAirports();
  const selectedPlane = flightStore.get(selectedHex);
  const selectedAirport = selectedAirportCode ? airportsByCode.get(selectedAirportCode) : undefined;

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [places, setPlaces] = useState<{ query: string; found: Place[] }>({ query: '', found: [] });
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [isKeyboardNavActive, setIsKeyboardNavActive] = useState(false);

  // The list is only rebuilt while the popover is open; the store changes every few seconds.
  const listVersion = open ? version : 0;
  const items = useMemo<Item[]>(() => {
    const q = search.trim().toLowerCase();
    const planes = flightStore.planes;
    if (!q) return planes.filter((p) => p.callsign).map((plane) => ({ kind: 'plane', plane }));

    // Airports first: there are at most a handful, and a three-letter code usually means one.
    const out: Item[] = searchAirports(airports, q, 6).map((airport) => ({ kind: 'airport', airport }));
    // Towns and cities, once the lookup for exactly this text has come back. They go
    // after the two best airports, so neither kind pushes the other off the first screen.
    if (places.query === q) {
      out.splice(2, 0, ...places.found.slice(0, 3).map((place): Item => ({ kind: 'place', place })));
    }
    for (const plane of planes) {
      if (
        plane.callsign.toLowerCase().includes(q) ||
        plane.hex.includes(q) ||
        plane.reg?.toLowerCase().includes(q) ||
        plane.type?.toLowerCase().includes(q) ||
        plane.country.toLowerCase().includes(q)
      ) {
        out.push({ kind: 'plane', plane });
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, listVersion, airports, places]);

  // Place names are looked up as you type, after a short pause.
  useEffect(() => {
    const q = search.trim().toLowerCase();
    if (!open || !q) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      searchPlaces(q, abort.signal)
        .then((found) => setPlaces({ query: q, found }))
        .catch(() => undefined);
    }, 300);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [search, open]);

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 48,
    overscan: 5,
  });

  useEffect(() => {
    if (open) {
      virtualizer.scrollToOffset(0);
      virtualizer.measure();
      setFocusedIndex(0);
    }
  }, [open, search, virtualizer]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const choose = (item: Item | undefined) => {
    if (!item) return;
    if (item.kind === 'airport') selectAirport(item.airport.iata);
    else if (item.kind === 'place') {
      // A place is somewhere to look, not something to select.
      setSelectedPlane(undefined);
      selectAirport(null);
      mapBus.flyTo?.(item.place.lat, item.place.lon, item.place.zoom);
    } else setSelectedPlane(item.plane.hex);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!items.length) return;

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setIsKeyboardNavActive(true);
        setFocusedIndex((prev) => {
          const next = Math.min(prev + 1, items.length - 1);
          virtualizer.scrollToIndex(next);
          return next;
        });
        break;
      case 'ArrowUp':
        e.preventDefault();
        setIsKeyboardNavActive(true);
        setFocusedIndex((prev) => {
          const next = Math.max(prev - 1, 0);
          virtualizer.scrollToIndex(next);
          return next;
        });
        break;
      case 'Enter':
        e.preventDefault();
        choose(items[focusedIndex]);
        break;
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="absolute top-[4.5rem] right-4 left-4 md:top-4 md:right-auto md:left-1/2 md:w-[440px] md:-translate-x-1/2">
        <div>
          <div className="bg-background text-muted-foreground rounded-md border p-2">
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                className="w-full justify-start gap-2 truncate"
                onClick={() => setOpen((prev) => !prev)}
                disabled={isLoading}
              >
                <SearchIcon className="size-4 shrink-0 opacity-50" />
                {selectedPlane ? (
                  <span className="truncate">
                    {selectedPlane.callsign || selectedPlane.hex.toUpperCase()}
                    <span className="text-muted-foreground ml-2">
                      ({selectedPlane.type || selectedPlane.country || selectedPlane.hex.toUpperCase()})
                    </span>
                  </span>
                ) : selectedAirport ? (
                  <span className="truncate">
                    {selectedAirport.iata}
                    <span className="text-muted-foreground ml-2">({selectedAirport.city})</span>
                  </span>
                ) : (
                  <span className="text-muted-foreground truncate font-normal">
                    Search flights, airports or places...
                  </span>
                )}
                <kbd className="text-muted-foreground/70 ml-auto hidden h-5 items-center rounded border px-1 font-mono text-[0.625rem] font-medium sm:inline-flex">
                  ⌘K
                </kbd>
              </Button>
            </PopoverTrigger>
          </div>
          <PopoverContent
            disablePortal
            align="start"
            className="mt-1 w-[calc(var(--radix-popover-trigger-width)+18px)] -translate-x-[9px] p-0"
          >
            <Command shouldFilter={false} onKeyDown={handleKeyDown}>
              <div className="relative">
                <CommandInput
                  placeholder="Callsign, registration, type, airport or place"
                  className="h-9"
                  value={search}
                  onValueChange={(value) => {
                    setIsKeyboardNavActive(false);
                    setSearch(value);
                  }}
                />
              </div>

              <CommandList className="overflow-hidden">
                <CommandEmpty>Nothing matches that. Try a callsign, a registration, an airport code or a city.</CommandEmpty>
                <CommandGroup>
                  <div ref={parentRef} className="relative max-h-[300px] overflow-y-auto">
                    <div
                      style={{
                        height: `${virtualizer.getTotalSize()}px`,
                        position: 'relative',
                      }}
                    >
                      {virtualizer.getVirtualItems().map((virtualRow) => {
                        const item = items[virtualRow.index];
                        if (!item) return null;
                        const isAirport = item.kind === 'airport';
                        const key =
                          item.kind === 'airport'
                            ? `apt-${item.airport.iata}`
                            : item.kind === 'place'
                              ? `place-${item.place.id}`
                              : item.plane.hex;
                        const active =
                          item.kind === 'airport'
                            ? selectedAirportCode === item.airport.iata
                            : item.kind === 'plane' && selectedHex === item.plane.hex;

                        return (
                          <CommandItem
                            key={key}
                            value={key}
                            onSelect={() => choose(item)}
                            className={cn(
                              'absolute top-0 left-0 w-full',
                              focusedIndex === virtualRow.index &&
                                'bg-accent text-accent-foreground'
                            )}
                            style={{
                              transform: `translateY(${virtualRow.start}px)`,
                              height: `${virtualRow.size}px`,
                            }}
                            data-index={virtualRow.index}
                            onMouseEnter={() =>
                              !isKeyboardNavActive && setFocusedIndex(virtualRow.index)
                            }
                          >
                            {active ? (
                              <Check className="mr-2 h-4 w-4" />
                            ) : isAirport ? (
                              <TowerControlIcon className="text-muted-foreground mr-2 h-4 w-4" />
                            ) : item.kind === 'place' ? (
                              <MapPinIcon className="text-muted-foreground mr-2 h-4 w-4" />
                            ) : (
                              <PlaneIcon className="text-muted-foreground mr-2 h-4 w-4" />
                            )}
                            {item.kind === 'place' ? (
                              <div className="flex min-w-0 flex-col">
                                <span className="truncate font-medium">{item.place.name}</span>
                                <span className="text-muted-foreground truncate text-xs">
                                  {item.place.region}
                                </span>
                              </div>
                            ) : item.kind === 'airport' ? (
                              <div className="flex min-w-0 flex-col">
                                <span className="truncate font-medium">
                                  {item.airport.iata}
                                  <span className="text-muted-foreground ml-2 font-normal">
                                    {item.airport.city}
                                  </span>
                                </span>
                                <span className="text-muted-foreground truncate text-xs">
                                  {item.airport.name}
                                </span>
                              </div>
                            ) : (
                              <div className="flex min-w-0 flex-col">
                                <span className="font-medium">
                                  {item.plane.callsign || item.plane.hex.toUpperCase()}
                                </span>
                                <span className="text-muted-foreground truncate text-xs">
                                  {[item.plane.hex.toUpperCase(), item.plane.type, item.plane.country]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </span>
                              </div>
                            )}
                          </CommandItem>
                        );
                      })}
                    </div>
                  </div>
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </div>
      </div>
    </Popover>
  );
}
