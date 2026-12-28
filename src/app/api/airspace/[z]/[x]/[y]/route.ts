import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const KEY = process.env.OPENAIP_API_KEY;

/**
 * Airspace overlay tiles from OpenAIP, fetched here so the API key never reaches the
 * browser. Tiles change rarely, so they are cached hard downstream.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ z: string; x: string; y: string }> }
) {
  const { z, x, y } = await params;
  if (!KEY) return NextResponse.json({ error: 'Airspace is not configured' }, { status: 503 });
  if (![z, x, y].every((n) => /^\d{1,7}$/.test(n)) || Number(z) > 14) {
    return NextResponse.json({ error: 'Invalid tile' }, { status: 400 });
  }

  try {
    const res = await fetch(`https://api.tiles.openaip.net/api/data/openaip/${z}/${x}/${y}.png`, {
      headers: { 'x-openaip-api-key': KEY },
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    // OpenAIP answers 404 for tiles with nothing in them; pass that on as "no image".
    if (res.status === 404 || res.status === 204) return new NextResponse(null, { status: 204 });
    if (!res.ok) throw new Error(`OpenAIP ${res.status}`);
    return new NextResponse(res.body, {
      headers: {
        'Content-Type': res.headers.get('content-type') ?? 'image/png',
        'Cache-Control': 'public, max-age=86400, s-maxage=604800',
      },
    });
  } catch (error) {
    console.error('airspace:', error);
    return NextResponse.json({ error: 'Airspace unavailable' }, { status: 502 });
  }
}
