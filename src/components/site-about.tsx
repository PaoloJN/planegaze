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
          thousand at any moment, on one 3D globe. Click any one to see what
          it is, how high and fast it is flying, and where it has been.
          Military aircraft and emergency squawks are shown, not filtered out.
        </p>
      </div>

      <div className="space-y-1">
        <p><strong>How it works</strong></p>
        <p>
          Aircraft broadcast their position over ADS-B, and volunteers around
          the world pick those signals up with cheap radio receivers. A global
          snapshot arrives every minute or two; between snapshots each
          aircraft is carried forward in your browser along its last known
          heading, speed and climb rate, every frame.
        </p>
        <p>
          Zoom in and a second, faster feed takes over for the region you are
          looking at, refreshing every few seconds. Altitude is exaggerated
          twentyfold so climbs and descents are visible at globe scale.
        </p>
      </div>

      <div className="space-y-1">
        <p><strong>Stack</strong></p>
        <p>Next.js · React 19 · Three.js · Jotai · Tailwind · shadcn/ui</p>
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
            Airports:{' '}
            <a href="https://ourairports.com" className="text-primary hover:underline">
              OurAirports
            </a>
          </li>
          <li>
            Routes:{' '}
            <a href="https://www.adsbdb.com" className="text-primary hover:underline">
              adsbdb
            </a>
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
