'use client';

import { useAtomValue } from 'jotai';
import { colorByAltitudeAtom, isLoadingAtom, unitsAtom } from '@/state/atoms';
import { ALTITUDE_STEPS_FT, ICON_COLORS } from '@/lib/aircraft';

/** Bottom-left colour key for aircraft icons and the selected aircraft's track. */
export default function AltitudeLegend() {
  const isLoading = useAtomValue(isLoadingAtom);
  const colorByAltitude = useAtomValue(colorByAltitudeAtom);
  const metric = useAtomValue(unitsAtom) === 'metric';
  if (isLoading || !colorByAltitude) return null;

  const stops = ALTITUDE_STEPS_FT.map((_, i) => ICON_COLORS[`a${i}`]).join(', ');

  return (
    <div className="absolute bottom-4 left-4 hidden xl:block">
      <div className="bg-background text-muted-foreground flex w-[308px] items-start gap-2 rounded-md border px-3 py-2">
        <span className="text-foreground w-5 text-xs leading-[10px] font-medium">{metric ? 'KM' : 'FT'}</span>
        <div className="flex-1">
          <div className="h-1.5 rounded-full" style={{ background: `linear-gradient(to right, ${stops})` }} />
          <div className="mt-1 flex justify-between text-[0.6875rem] leading-none tabular-nums">
            {ALTITUDE_STEPS_FT.map((ft, i) => (
              <span key={ft}>
                {ft === 0 ? '0' : metric ? (ft * 0.0003048).toFixed(1) : `${ft / 1000}k`}
                {i === ALTITUDE_STEPS_FT.length - 1 && '+'}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
