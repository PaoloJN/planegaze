import { NextResponse, type NextRequest } from 'next/server';
import { FRAME_INTERVAL_S, frameAt, frameTimes } from '@/lib/history';

export const dynamic = 'force-dynamic';

/** Without `t`: the recorded frame times. With `t`: that frame, in the /api/flights shape. */
export async function GET(request: NextRequest) {
  const t = request.nextUrl.searchParams.get('t');
  if (!t) {
    return NextResponse.json(
      { interval: FRAME_INTERVAL_S, frames: frameTimes() },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }
  const frame = frameAt(Number(t));
  if (!frame) return NextResponse.json({ error: 'No such frame' }, { status: 404 });
  return new NextResponse(new Uint8Array(frame), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Encoding': 'gzip',
      // A recorded frame never changes.
      'Cache-Control': 'public, max-age=3600, immutable',
    },
  });
}
