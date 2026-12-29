import { NextResponse } from 'next/server';
import { adsbfi } from '@/lib/adsbfi';
import { limit } from '@/lib/rate-limit';
import { ingest } from '@/lib/sweep';

export const dynamic = 'force-dynamic';

/** Live aircraft within 250 NM of a point, snapped to a 1° grid so nearby viewers share a cache entry. */
export async function GET(request: Request) {
  const refused = limit(request, 'nearby', 40);
  if (refused) return refused;
  const params = new URL(request.url).searchParams;
  const lat = Number(params.get('lat'));
  const lon = Number(params.get('lon'));

  if (
    params.get('lat') === null ||
    params.get('lon') === null ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180
  ) {
    return NextResponse.json({ error: 'Invalid lat/lon' }, { status: 400 });
  }

  try {
    const data = await adsbfi(`/v3/lat/${Math.round(lat)}/lon/${Math.round(lon)}/dist/250`, 5_000, {
      backup: true,
    });
    ingest(data);
    return NextResponse.json(data, {
      headers: { 'Cache-Control': 'public, s-maxage=4, stale-while-revalidate=10' },
    });
  } catch (error) {
    console.error('nearby:', error);
    return NextResponse.json({ error: 'Live feed unavailable' }, { status: 502 });
  }
}
