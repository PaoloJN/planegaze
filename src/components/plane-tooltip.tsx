'use client';

import { hoveredPlaneAtom, selectedPlaneAtom, unitsAtom } from '@/state/atoms';
import { useAtomValue } from 'jotai';
import useMousePosition from '@/hooks/use-mouse-position';
import { flightStore } from '@/lib/flight-store';
import { CLASS_LABEL } from '@/lib/aircraft';
import { airlineOf, typeName } from '@/lib/registry';
import { fmtAlt, fmtSpeed } from '@/lib/units';

/** Card that follows the cursor over an aircraft. */
export default function PlaneTooltip() {
  const { x, y } = useMousePosition();
  const hovered = useAtomValue(hoveredPlaneAtom);
  const selected = useAtomValue(selectedPlaneAtom);
  const units = useAtomValue(unitsAtom);
  const plane = flightStore.get(hovered);

  // The selected aircraft already has the whole left panel.
  if (!plane || plane.hex === selected || x === null || y === null) return null;

  const airline = airlineOf(plane.callsign);
  const flipX = typeof window !== 'undefined' && x > window.innerWidth - 260;
  const flipY = typeof window !== 'undefined' && y > window.innerHeight - 190;

  return (
    <div
      className="pointer-events-none absolute z-[1000] w-56"
      style={{
        left: flipX ? x - 240 : x + 16,
        top: flipY ? y - 170 : y + 16,
      }}
    >
      <div className="bg-background text-muted-foreground rounded-md border p-3 text-xs shadow-lg">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-foreground truncate text-sm leading-tight font-semibold">
            {plane.callsign || plane.hex.toUpperCase()}
          </span>
          <span className="font-mono">{plane.hex.toUpperCase()}</span>
        </div>
        {(airline || plane.operator) && (
          <div className="mt-0.5 truncate">{airline?.name ?? plane.operator}</div>
        )}
        <div className="mt-0.5 truncate">
          {[plane.reg, plane.type, plane.desc ?? typeName(plane.type)].filter(Boolean).join(' · ') ||
            CLASS_LABEL[plane.cls]}
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
          <div className="rounded-md border px-2 py-1.5">
            <div className="text-xs">Altitude</div>
            <div className="text-foreground text-sm tabular-nums">
              {plane.ground ? 'Ground' : fmtAlt(plane.calt, units)}
            </div>
          </div>
          <div className="rounded-md border px-2 py-1.5">
            <div className="text-xs">Speed</div>
            <div className="text-foreground text-sm tabular-nums">
              {fmtSpeed(plane.gs, units)}
            </div>
          </div>
        </div>

        <div className="mt-2 flex justify-between">
          <span>
            {plane.estimated
              ? 'Estimated position'
              : plane.mil
                ? 'Military'
                : plane.country || CLASS_LABEL[plane.cls]}
          </span>
          <span className="tabular-nums">{Math.round(plane.track)}°</span>
        </div>
      </div>
    </div>
  );
}
