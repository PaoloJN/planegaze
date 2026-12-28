import { NextResponse } from 'next/server';
import { getSnapshot } from '@/lib/opensky';
import { compose, sweepStatus, touchSweep } from '@/lib/sweep';
import { currentPatterns, record } from '@/lib/history';
import type { FlightsPayload } from '@/types';

export const dynamic = 'force-dynamic';

export async function GET() {
  // Either source can be down; the feed only fails when both have nothing.
  let snapshot: FlightsPayload | null = null;
  try {
    snapshot = await getSnapshot();
  } catch (error) {
    console.error('flights: OpenSky unavailable:', error);
  }

  touchSweep(snapshot);
  const merged = compose(snapshot);

  if (merged.ac.length === 0) {
    return NextResponse.json({ error: 'Flight data unavailable' }, { status: 502 });
  }
  record(merged);
  return NextResponse.json(
    { ...merged, sweep: sweepStatus(), patterns: currentPatterns() },
    { headers: { 'Cache-Control': 'public, s-maxage=10, stale-while-revalidate=20' } }
  );
}
