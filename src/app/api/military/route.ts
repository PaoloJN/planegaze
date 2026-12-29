import { NextResponse } from 'next/server';
import { adsbfi } from '@/lib/adsbfi';
import { ingest } from '@/lib/sweep';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const data = await adsbfi('/v2/mil', 60_000, { backup: true });
    ingest({ ...data, ac: data.ac.map((a) => ({ ...a, dbFlags: (a.dbFlags ?? 0) | 1 })) });
    return NextResponse.json(data, {
      headers: { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60' },
    });
  } catch (error) {
    console.error('military:', error);
    return NextResponse.json({ error: 'Military feed unavailable' }, { status: 502 });
  }
}
