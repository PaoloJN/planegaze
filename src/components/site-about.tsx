'use client';

import { useState } from 'react';
import { useAtomValue } from 'jotai';
import { isLoadingAtom } from '@/state/atoms';
import { useMediaQuery } from '@/hooks/use-media-query';

import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
  DialogHeader,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Drawer,
  DrawerTrigger,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
  DrawerFooter,
  DrawerClose,
} from '@/components/ui/drawer';
import { Button } from '@/components/ui/button';
import { InfoIcon } from 'lucide-react';

export default function SiteAbout() {
  const isLoading = useAtomValue(isLoadingAtom);
  const [open, setOpen] = useState(false);
  const isDesktop = useMediaQuery('(min-width: 768px)');

  const trigger = (
    <Button variant="outline" size="icon" title="About" disabled={isLoading}>
      <InfoIcon className="size-4" />
    </Button>
  );

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>{trigger}</DialogTrigger>
        <DialogContent className="flex flex-col gap-0 p-0 sm:max-h-[min(640px,80vh)] sm:max-w-lg [&>button:last-child]:top-3.5">
          <DialogHeader className="contents space-y-0 text-left">
            <DialogTitle className="border-b px-6 py-4 text-base">
              About Planegaze
            </DialogTitle>
            <DialogDescription className="sr-only">
              About Planegaze, a live 3D flight tracker.
            </DialogDescription>
          </DialogHeader>
          <div className="overflow-y-auto px-6 py-4">
            <AboutBody />
          </div>
          <DialogFooter className="border-t px-6 py-4 sm:items-center">
            <DialogClose asChild>
              <Button type="button">Close</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger asChild>{trigger}</DrawerTrigger>
      <DrawerContent>
        <DrawerHeader className="text-left">
          <DrawerTitle>About Planegaze</DrawerTitle>
          <DrawerDescription className="sr-only">
            About Planegaze, a live 3D flight tracker.
          </DrawerDescription>
        </DrawerHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-2">
          <AboutBody />
        </div>
        <DrawerFooter className="pt-2">
          <DrawerClose asChild>
            <Button variant="outline">Close</Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}

function AboutBody() {
  return (
    <div className="text-muted-foreground [&_strong]:text-foreground space-y-4 text-sm [&_strong]:font-semibold">
      <div className="space-y-1">
        <p><strong>What it is</strong></p>
        <p>
          Every aircraft currently broadcasting its position, about ten
          thousand at any moment, on a map or a globe. Click any one to see
          what it is, how high and fast it is flying, and where it has been.
          Military aircraft and emergency squawks are shown, not filtered out.
        </p>
      </div>

      <div className="space-y-1">
        <p><strong>What you can do</strong></p>
        <ul className="list-disc space-y-1 pl-6">
          <li>Ride along in the cockpit of any flight, or watch it from outside, over real terrain.</li>
          <li>See what is flying over you, and where in the sky to look.</li>
          <li>Replay the last hour of traffic.</li>
          <li>Open any airport for its weather, runways, and a live arrivals and departures board.</li>
          <li>Spot emergencies, rare aircraft, formations, holding patterns and go-arounds.</li>
          <li>Star an aircraft to be told when it takes off or lands.</li>
        </ul>
      </div>

      <div className="space-y-1">
        <p><strong>How it works</strong></p>
        <p>
          Aircraft broadcast their position over ADS-B, and volunteers around
          the world pick those signals up with cheap radio receivers. We merge
          two of those networks. Between updates each aircraft is carried
          forward in your browser along its last known heading, speed and
          climb rate.
        </p>
        <p>
          Coverage depends on where volunteers have receivers, so oceans and
          parts of Africa and Asia are thin. Aircraft that fly out of range at
          cruise are drawn dimmed at an estimated position. Airport boards and
          arrival times are worked out from live positions, not airline
          schedules.
        </p>
      </div>

      <div className="space-y-1">
        <p><strong>Stack</strong></p>
        <p>Next.js, React 19, MapLibre, Three.js, Jotai, Tailwind, shadcn/ui</p>
      </div>

      <div className="space-y-1">
        <p><strong>Sources</strong></p>
        <ul className="list-disc pl-6">
          <li>
            Global positions and flown tracks:{' '}
            <a href="https://opensky-network.org" className="text-primary hover:underline">
              The OpenSky Network
            </a>
          </li>
          <li>
            Live regional data, military flags and aircraft details:{' '}
            <a href="https://adsb.fi" className="text-primary hover:underline">
              adsb.fi
            </a>
          </li>
          <li>
            Aircraft registry, airline and type names:{' '}
            <a href="https://github.com/Mictronics/aircraft-database" className="text-primary hover:underline">
              Mictronics aircraft database
            </a>{' '}
            (ODC Attribution License)
          </li>
          <li>
            3D aircraft models:{' '}
            <a href="https://github.com/FGMEMBERS" className="text-primary hover:underline">
              FlightGear community aircraft
            </a>{' '}
            (GNU GPL), via FlightAirMap
          </li>
          <li>
            Backup for live lookups:{' '}
            <a href="https://www.adsb.lol" className="text-primary hover:underline">
              adsb.lol
            </a>{' '}
            (ODbL)
          </li>
          <li>
            Maps and elevation:{' '}
            <a href="https://openfreemap.org" className="text-primary hover:underline">
              OpenFreeMap
            </a>
            , Esri World Imagery, Mapzen terrain tiles
          </li>
          <li>
            Weather:{' '}
            <a href="https://open-meteo.com" className="text-primary hover:underline">
              Open-Meteo
            </a>{' '}
            winds and place search,{' '}
            <a href="https://www.rainviewer.com" className="text-primary hover:underline">
              RainViewer
            </a>{' '}
            radar, aviationweather.gov airport reports and forecasts
          </li>
          <li>
            Airspace:{' '}
            <a href="https://www.openaip.net" className="text-primary hover:underline">
              openAIP
            </a>
          </li>
          <li>
            Airports:{' '}
            <a href="https://ourairports.com" className="text-primary hover:underline">
              OurAirports
            </a>
            , photos from Wikipedia
          </li>
          <li>
            Routes:{' '}
            <a href="https://www.adsbdb.com" className="text-primary hover:underline">
              adsbdb
            </a>
          </li>
          <li>
            Air traffic control audio:{' '}
            <a href="https://www.liveatc.net" className="text-primary hover:underline">
              LiveATC.net
            </a>
            , with their permission
          </li>
          <li>
            Aircraft photos:{' '}
            <a href="https://www.planespotters.net" className="text-primary hover:underline">
              Planespotters.net
            </a>
          </li>
        </ul>
      </div>

      <div className="space-y-1">
        <p><strong>Made by</strong></p>
        <p>
          <a href="https://x.com/PaoloJNN" className="text-primary hover:underline">
            Paolo Nessim
          </a>
          . A sibling of{' '}
          <a href="https://satgaze.com" className="text-primary hover:underline">
            Satgaze
          </a>
          , which does the same for satellites.
        </p>
      </div>
    </div>
  );
}
