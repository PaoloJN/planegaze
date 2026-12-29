import { NextResponse, type NextRequest } from 'next/server';
import { FRAME_INTERVAL_S, frameAt, frameTimes } from '@/lib/history';
import { limit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

/** Without `t`: the recorded frame times. With `t`: that frame, in the /api/flights shape. */
export async function GET(request: NextRequest) {
  // An hour of replay is 120 frames, each the whole world; this allows scrubbing through it twice a minute.
  const refused = limit(request, 'history', 240);
  if (refused) return refused;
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
