import { NextResponse } from 'next/server';
import { adsbfi } from '@/lib/adsbfi';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ hex: string }> }) {
  const hex = (await params).hex.toLowerCase();
  if (!/^[0-9a-f]{6}$/.test(hex)) {
    return NextResponse.json({ error: 'Invalid ICAO hex' }, { status: 400 });
  }

  try {
    const data = await adsbfi(`/v2/hex/${hex}`, 5_000, { backup: true });
    return NextResponse.json(data, {
      headers: { 'Cache-Control': 'public, s-maxage=4, stale-while-revalidate=10' },
    });
  } catch (error) {
    console.error('aircraft:', error);
    return NextResponse.json({ error: 'Aircraft feed unavailable' }, { status: 502 });
  }
}
