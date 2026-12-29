import { NextResponse } from 'next/server';
import { adsbfi } from '@/lib/adsbfi';
import { limit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ hex: string }> }) {
  // The page asks every 6 s for the selected aircraft; this leaves room for clicking around.
  const refused = limit(request, 'aircraft', 40);
  if (refused) return refused;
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
