import { NextResponse } from 'next/server';
import { getTrack } from '@/lib/opensky';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ hex: string }> }) {
  const hex = (await params).hex.toLowerCase();
  if (!/^[0-9a-f]{6}$/.test(hex)) {
    return NextResponse.json({ error: 'Invalid ICAO hex' }, { status: 400 });
  }

  try {
    const path = await getTrack(hex);
    return NextResponse.json(
      { hex, path },
      { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=120' } }
    );
  } catch (error) {
    console.error('track:', error);
    return NextResponse.json({ error: 'Track unavailable' }, { status: 502 });
  }
}
