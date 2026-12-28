'use client';

import { useAtomValue } from 'jotai';
import { PlanegazeLogo } from '@/components/planegaze-logo';
import SiteAbout from '@/components/site-about';
import { Button } from '@/components/ui/button';
import { useTick } from '@/hooks/use-tick';
import { flightStore } from '@/lib/flight-store';
import { mapBus } from '@/lib/map-bus';
import { isLoadingAtom, storeVersionAtom } from '@/state/atoms';

/** Top-left: who we are and how much is in view. */
export default function BrandPill() {
  const isLoading = useAtomValue(isLoadingAtom);
  useAtomValue(storeVersionAtom);
  useTick(1000);

  const onMap = mapBus.onScreen?.().length ?? 0;
  const worldwide = flightStore.planes.length;

  return (
    <div className="absolute top-4 left-4">
      <div className="bg-background text-muted-foreground rounded-md border p-2">
        <div className="flex items-center gap-2">
          <Button variant="outline" className="pointer-events-none">
            <PlanegazeLogo className="h-4 w-4" />
            Planegaze
          </Button>
          <div className="hidden items-center gap-2 px-1 text-xs tabular-nums sm:flex">
            <span className={`size-1.5 rounded-full ${isLoading ? 'bg-amber-400' : 'bg-emerald-500'}`} />
            {isLoading ? (
              'Connecting'
            ) : (
              <span>
                <span className="text-foreground">{onMap.toLocaleString()}</span> on map
                <span className="mx-1.5">/</span>
                <span className="text-foreground">{worldwide.toLocaleString()}</span> worldwide
              </span>
            )}
          </div>
          <SiteAbout />
        </div>
      </div>
    </div>
  );
}
