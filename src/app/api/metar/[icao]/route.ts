import { NextResponse } from 'next/server';
import type { Metar } from '@/types';

import { limit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; metar: Metar | null }>();

/** Latest weather report for an airport, from the US aviation weather service (free, worldwide). */
export async function GET(request: Request, { params }: { params: Promise<{ icao: string }> }) {
  const refused = limit(request, 'metar', 30);
  if (refused) return refused;
  const icao = (await params).icao.toUpperCase();
  if (!/^[A-Z0-9]{4}$/.test(icao)) {
    return NextResponse.json({ error: 'Invalid ICAO code' }, { status: 400 });
  }

  const hit = cache.get(icao);
  if (hit && Date.now() - hit.at < TTL_MS) return NextResponse.json({ metar: hit.metar });

  try {
    const res = await fetch(
      `https://aviationweather.gov/api/data/metar?ids=${icao}&format=json`,
      { cache: 'no-store', signal: AbortSignal.timeout(10_000) }
    );
    if (!res.ok && res.status !== 204) throw new Error(`aviationweather ${res.status}`);
    const rows = res.status === 204 ? [] : ((await res.json()) as Record<string, unknown>[]);
    const m = rows[0];
    const metar: Metar | null = m
      ? {
          raw: String(m.rawOb ?? ''),
          observed: Number(m.obsTime) || 0,
          temp: typeof m.temp === 'number' ? m.temp : null,
          dewpoint: typeof m.dewp === 'number' ? m.dewp : null,
          // "VRB" when the wind is light and variable.
          windDir: typeof m.wdir === 'number' ? m.wdir : null,
          windKt: typeof m.wspd === 'number' ? m.wspd : null,
          gustKt: typeof m.wgst === 'number' ? m.wgst : null,
          visibility: m.visib === undefined ? null : String(m.visib),
          pressureHpa: typeof m.altim === 'number' ? m.altim : null,
          weather: typeof m.wxString === 'string' ? m.wxString : null,
          clouds: Array.isArray(m.clouds)
            ? (m.clouds as { cover?: string; base?: number }[]).map((c) => ({
                cover: String(c.cover ?? ''),
                baseFt: typeof c.base === 'number' ? c.base : null,
              }))
            : [],
          category: typeof m.fltCat === 'string' ? m.fltCat : null,
        }
      : null;

    if (cache.size > 500) cache.clear();
    cache.set(icao, { at: Date.now(), metar });
    return NextResponse.json({ metar });
  } catch (error) {
    console.error('metar:', error);
    if (hit) return NextResponse.json({ metar: hit.metar });
    return NextResponse.json({ error: 'Weather unavailable' }, { status: 502 });
  }
}
