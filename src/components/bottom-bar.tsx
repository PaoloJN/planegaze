'use client';

import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import {
  CompassIcon,
  FilterIcon,
  HistoryIcon,
  HomeIcon,
  OrbitIcon,
  LayersIcon,
  ListIcon,
  LocateFixedIcon,
  MapIcon,
  MinusIcon,
  PlusIcon,
  Share2Icon,
  ShuffleIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FILTER_GROUPS, type FilterGroup } from '@/lib/aircraft';
import { MAP_STYLES, type MapStyleKey } from '@/lib/constants';
import { mapBus } from '@/lib/map-bus';
import { requestLocation } from '@/lib/locate';
import { share } from '@/lib/share';
import { useMediaQuery } from '@/hooks/use-media-query';
import type { Units } from '@/lib/units';
import { cn } from '@/lib/utils';
import {
  altitudeBandAtom,
  callsignFilterAtom,
  cockpitAtom,
  colorByAltitudeAtom,
  englishNamesAtom,
  type AltitudeBand,
  hiddenGroupsAtom,
  isLoadingAtom,
  mapStyleAtom,
  mobileListAtom,
  selectedAirportAtom,
  playbackAtom,
  showTerrainAtom,
  militaryOnlyAtom,
  projectionAtom,
  orbitAtom,
  selectedPlaneAtom,
  selectRandomPlaneAtom,
  showDayNightAtom,
  showAirspaceAtom,
  showEstimatedAtom,
  showHeatmapAtom,
  showWindsAtom,
  showGroundAtom,
  showLabelsAtom,
  showListAtom,
  showTrailsAtom,
  showWeatherAtom,
  unitsAtom,
  userLocationAtom,
} from '@/state/atoms';
import type { Projection } from '@/types';

const ON = 'bg-primary text-primary-foreground border-primary hover:bg-primary/90 hover:text-primary-foreground';

/** Icon-only button with a tooltip that opens upward and names the action and its key. */
function IconAction({
  label,
  keys,
  active,
  className,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { label: string; keys?: string; active?: boolean }) {
  return (
    <span className={cn('group relative flex', className)}>
      <Button
        variant="outline"
        size="icon"
        aria-label={label}
        aria-pressed={active}
        aria-keyshortcuts={keys}
        className={cn(active && ON)}
        {...props}
      >
        {children}
      </Button>
      <span
        role="tooltip"
        className="bg-background text-foreground pointer-events-none absolute bottom-full left-1/2 z-50 mb-3 flex -translate-x-1/2 items-center gap-2 rounded-md border px-2 py-1 text-xs whitespace-nowrap opacity-0 shadow-lg group-focus-within:opacity-100 group-hover:opacity-100"
      >
        {label}
        {keys && (
          <kbd className="text-muted-foreground/70 inline-flex h-5 items-center rounded border px-1 font-mono text-[0.625rem] font-medium">
            {keys}
          </kbd>
        )}
      </span>
    </span>
  );
}

const Divider = () => <div className="bg-border mx-0.5 hidden h-5 w-px sm:block" />;

/**
 * The one toolbar, bottom centre, left to right: what is listed and drawn (list,
 * layers, filters), how the map is projected, then actions on aircraft. Camera
 * controls sit apart in the bottom-right corner, where maps usually keep them.
 */
export default function BottomBar() {
  const isLoading = useAtomValue(isLoadingAtom);
  const selectedPlane = useAtomValue(selectedPlaneAtom);
  const [showList, setShowList] = useAtom(showListAtom);
  const [orbit, setOrbit] = useAtom(orbitAtom);
  const [showLabels, setShowLabels] = useAtom(showLabelsAtom);
  const [showTrails, setShowTrails] = useAtom(showTrailsAtom);
  const [showWeather, setShowWeather] = useAtom(showWeatherAtom);
  const [showDayNight, setShowDayNight] = useAtom(showDayNightAtom);
  const [colorByAltitude, setColorByAltitude] = useAtom(colorByAltitudeAtom);
  const [showGround, setShowGround] = useAtom(showGroundAtom);
  const [militaryOnly, setMilitaryOnly] = useAtom(militaryOnlyAtom);
  const [hiddenGroups, setHiddenGroups] = useAtom(hiddenGroupsAtom);
  const [projection, setProjection] = useAtom(projectionAtom);
  const [units, setUnits] = useAtom(unitsAtom);
  const [mapStyle, setMapStyle] = useAtom(mapStyleAtom);
  const [englishNames, setEnglishNames] = useAtom(englishNamesAtom);
  const [showEstimated, setShowEstimated] = useAtom(showEstimatedAtom);
  const [showHeatmap, setShowHeatmap] = useAtom(showHeatmapAtom);
  const [showAirspace, setShowAirspace] = useAtom(showAirspaceAtom);
  const [altitudeBand, setAltitudeBand] = useAtom(altitudeBandAtom);
  const [callsignFilter, setCallsignFilter] = useAtom(callsignFilterAtom);
  const [showTerrain, setShowTerrain] = useAtom(showTerrainAtom);
  const [showWinds, setShowWinds] = useAtom(showWindsAtom);
  const [playback, setPlayback] = useAtom(playbackAtom);
  const [cockpit, setCockpit] = useAtom(cockpitAtom);
  const selectedAirport = useAtomValue(selectedAirportAtom);
  const [mobileList, setMobileList] = useAtom(mobileListAtom);
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const listOpen = isDesktop ? showList : mobileList;
  const inCockpit = cockpit && Boolean(selectedPlane);
  const selectRandom = useSetAtom(selectRandomPlaneAtom);
  const setUserLocation = useSetAtom(userLocationAtom);

  const filtersOn =
    Object.values(hiddenGroups).filter(Boolean).length +
    (showGround ? 0 : 1) +
    (militaryOnly ? 1 : 0) +
    (altitudeBand === 'any' ? 0 : 1) +
    (callsignFilter.trim() ? 1 : 0);

  const layers = [
    ['Callsign labels', 'L', showLabels, setShowLabels],
    ['Trails', 'T', showTrails, setShowTrails],
    ['Color by altitude', 'C', colorByAltitude, setColorByAltitude],
    ['Weather radar', 'W', showWeather, setShowWeather],
    ['Winds at cruise height', '', showWinds, setShowWinds],
    ['Day and night', 'N', showDayNight, setShowDayNight],
    ['Traffic heatmap', 'H', showHeatmap, setShowHeatmap],
    ['Airspace', '', showAirspace, setShowAirspace],
    ['Terrain and 3D buildings', '', showTerrain, setShowTerrain],
    ['Estimated positions', '', showEstimated, setShowEstimated],
  ] as const;

  const locate = () => requestLocation(setUserLocation);

  return (
    <>
      <div className="pointer-events-none absolute inset-x-4 bottom-4 flex justify-center">
        {/* On a phone the bar is wider than the screen and scrolls sideways. */}
        <div className="bg-background text-muted-foreground pointer-events-auto max-w-full rounded-md border p-2 [scrollbar-width:none] max-sm:overflow-x-auto">
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              aria-pressed={listOpen}
              title="Show or hide the aircraft list (A)"
              onClick={() => (isDesktop ? setShowList(!showList) : setMobileList(!mobileList))}
              className={cn(listOpen && ON)}
            >
              <ListIcon />
              <span className="hidden sm:inline">List</span>
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" disabled={isLoading}>
                  <LayersIcon />
                  <span className="hidden sm:inline">Layers</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="top"
                align="start"
                sideOffset={12}
                className="w-60"
              >
                <DropdownMenuLabel>Show on the map</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {layers.map(([label, key, checked, onChange]) => (
                  <DropdownMenuCheckboxItem
                    key={label}
                    checked={checked}
                    onCheckedChange={onChange}
                    onSelect={(e) => e.preventDefault()}
                  >
                    {label}
                    {key && <DropdownMenuShortcut>{key}</DropdownMenuShortcut>}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" disabled={isLoading}>
                  <FilterIcon />
                  <span className="hidden sm:inline">Filters</span>
                  {filtersOn > 0 && (
                    <span className="bg-primary text-primary-foreground rounded-full px-1.5 text-[0.625rem] leading-4 font-semibold">
                      {filtersOn}
                    </span>
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="top"
                align="start"
                sideOffset={12}
                className="max-h-[80vh] w-60 overflow-y-auto"
              >
                <DropdownMenuLabel>Aircraft shown</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {(Object.keys(FILTER_GROUPS) as FilterGroup[]).map((group) => (
                  <DropdownMenuCheckboxItem
                    key={group}
                    checked={!hiddenGroups[group]}
                    onCheckedChange={(on) => setHiddenGroups((prev) => ({ ...prev, [group]: !on }))}
                    onSelect={(e) => e.preventDefault()}
                  >
                    {FILTER_GROUPS[group].label}
                  </DropdownMenuCheckboxItem>
                ))}
                <DropdownMenuCheckboxItem
                  checked={showGround}
                  onCheckedChange={setShowGround}
                  onSelect={(e) => e.preventDefault()}
                >
                  Aircraft on the ground
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={militaryOnly}
                  onCheckedChange={setMilitaryOnly}
                  onSelect={(e) => e.preventDefault()}
                >
                  Military only
                </DropdownMenuCheckboxItem>

                <DropdownMenuLabel className="mt-1">Height</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuRadioGroup
                  value={altitudeBand}
                  onValueChange={(v) => setAltitudeBand(v as AltitudeBand)}
                >
                  {(
                    [
                      ['any', 'Any height'],
                      ['low', 'Below 10,000 ft'],
                      ['mid', '10,000 to 30,000 ft'],
                      ['high', 'Above 30,000 ft'],
                    ] as const
                  ).map(([value, label]) => (
                    <DropdownMenuRadioItem key={value} value={value} onSelect={(e) => e.preventDefault()}>
                      {label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>

                <DropdownMenuLabel className="mt-1">Airline or callsign</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <div className="px-2 pb-1.5">
                  <input
                    value={callsignFilter}
                    onChange={(e) => setCallsignFilter(e.target.value)}
                    // Letters would otherwise jump to matching menu items.
                    onKeyDown={(e) => e.stopPropagation()}
                    placeholder="Starts with, e.g. DAL or BAW"
                    aria-label="Only show callsigns starting with"
                    className="text-foreground placeholder:text-muted-foreground focus:ring-ring/50 h-8 w-full rounded-md border bg-transparent px-2 text-xs uppercase outline-none placeholder:normal-case focus:ring-[3px]"
                  />
                </div>
              </DropdownMenuContent>
            </DropdownMenu>

            <Divider />

            <div className="flex rounded-md border p-0.5" role="group" aria-label="View">
              {(
                [
                  ['2d', 'Map', 'Flat map (G switches)'],
                  ['3d', 'Globe', 'Globe (G switches)'],
                ] as [Projection, string, string][]
              ).map(([mode, label, title]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={!inCockpit && projection === mode}
                  title={title}
                  onClick={() => {
                    setCockpit(false);
                    setProjection(mode);
                  }}
                  className={cn(
                    'focus-visible:ring-ring/50 h-[30px] rounded-sm px-2.5 text-sm font-medium outline-none focus-visible:ring-[3px]',
                    !inCockpit && projection === mode
                      ? 'bg-primary text-primary-foreground'
                      : 'hover:text-foreground'
                  )}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={inCockpit}
                title={
                  selectedPlane
                    ? 'Ride along with the selected aircraft (V)'
                    : 'Ride along with a random aircraft (V). Select one first to choose.'
                }
                disabled={isLoading}
                onClick={() => {
                  if (inCockpit) return setCockpit(false);
                  if (!selectedPlane) selectRandom();
                  setCockpit(true);
                }}
                className={cn(
                  'focus-visible:ring-ring/50 h-[30px] rounded-sm px-2.5 text-sm font-medium outline-none focus-visible:ring-[3px]',
                  inCockpit ? 'bg-primary text-primary-foreground' : 'hover:text-foreground'
                )}
              >
                Cockpit
              </button>
            </div>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" disabled={isLoading}>
                  <MapIcon />
                  <span className="hidden sm:inline">Style</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" sideOffset={12} className="w-60">
                <DropdownMenuLabel>Map style</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuRadioGroup
                  value={mapStyle}
                  onValueChange={(v) => setMapStyle(v as MapStyleKey)}
                >
                  {(Object.keys(MAP_STYLES) as MapStyleKey[]).map((key) => (
                    <DropdownMenuRadioItem key={key} value={key} onSelect={(e) => e.preventDefault()}>
                      {MAP_STYLES[key].label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={englishNames}
                  onCheckedChange={setEnglishNames}
                  onSelect={(e) => e.preventDefault()}
                >
                  English place names
                </DropdownMenuCheckboxItem>
                <DropdownMenuLabel className="mt-1">Units</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuRadioGroup value={units} onValueChange={(v) => setUnits(v as Units)}>
                  <DropdownMenuRadioItem value="aviation" onSelect={(e) => e.preventDefault()}>
                    Feet and knots
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="metric" onSelect={(e) => e.preventDefault()}>
                    Metres and km/h
                    <DropdownMenuShortcut>U</DropdownMenuShortcut>
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button
              variant="outline"
              aria-pressed={playback}
              title={playback ? 'Back to live traffic (P)' : 'Replay the last hour (P)'}
              onClick={() => setPlayback(!playback)}
              disabled={isLoading}
              className={cn(playback && ON)}
            >
              <HistoryIcon />
              <span className="hidden xl:inline">Replay</span>
            </Button>

            <Divider />

            <IconAction label="Go to my location" onClick={locate} disabled={isLoading}>
              <LocateFixedIcon />
            </IconAction>
            <IconAction label="Random aircraft" keys="R" onClick={selectRandom} disabled={isLoading}>
              <ShuffleIcon />
            </IconAction>
            <IconAction
              label="Share this view"
              onClick={() =>
                share({
                  hex: selectedPlane,
                  airport: selectedAirport,
                  cockpit: inCockpit,
                  mapStyle,
                  projection,
                })
              }
              disabled={isLoading}
            >
              <Share2Icon />
            </IconAction>
          </div>
        </div>
      </div>

      {/* Camera: bottom-right, the usual place for map zoom. */}
      <div className="absolute right-4 bottom-4 hidden md:block">
        <div className="bg-background text-muted-foreground rounded-md border p-2">
          <div className="flex items-center gap-2">
            <IconAction label="Whole world" onClick={() => mapBus.goHome?.()}>
              <HomeIcon />
            </IconAction>
            <IconAction
              label={orbit ? 'Stop circling' : 'Circle slowly around this spot'}
              keys="O"
              active={orbit}
              onClick={() => setOrbit(!orbit)}
            >
              <OrbitIcon />
            </IconAction>
            <IconAction label="North up, no tilt" onClick={() => mapBus.resetNorth?.()}>
              <CompassIcon />
            </IconAction>
            <IconAction label="Zoom out" keys="-" onClick={() => mapBus.zoomOut?.()}>
              <MinusIcon />
            </IconAction>
            <IconAction label="Zoom in" keys="+" onClick={() => mapBus.zoomIn?.()}>
              <PlusIcon />
            </IconAction>
          </div>
        </div>
      </div>
    </>
  );
}
