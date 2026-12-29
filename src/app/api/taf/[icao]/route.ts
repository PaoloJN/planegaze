import { NextResponse } from 'next/server';
import type { Taf } from '@/types';

import { limit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const TTL_MS = 15 * 60_000;
const cache = new Map<string, { at: number; taf: Taf | null }>();

const num = (v: unknown) => (typeof v === 'number' ? v : null);

/** Airport forecast (TAF) from the US aviation weather service: free, worldwide, no key. */
export async function GET(request: Request, { params }: { params: Promise<{ icao: string }> }) {
  const refused = limit(request, 'taf', 30);
  if (refused) return refused;
  const icao = (await params).icao.toUpperCase();
  if (!/^[A-Z0-9]{4}$/.test(icao)) {
    return NextResponse.json({ error: 'Invalid ICAO code' }, { status: 400 });
  }

  const hit = cache.get(icao);
  if (hit && Date.now() - hit.at < TTL_MS) return NextResponse.json({ taf: hit.taf });

  try {
    const res = await fetch(`https://aviationweather.gov/api/data/taf?ids=${icao}&format=json`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok && res.status !== 204) throw new Error(`aviationweather ${res.status}`);
    const rows = res.status === 204 ? [] : ((await res.json()) as Record<string, unknown>[]);
    const t = rows[0];
    const taf: Taf | null = t
      ? {
          raw: String(t.rawTAF ?? ''),
          issued: Math.round(Date.parse(String(t.issueTime ?? '')) / 1000) || 0,
          periods: (Array.isArray(t.fcsts) ? (t.fcsts as Record<string, unknown>[]) : []).map((f) => ({
            from: Number(f.timeFrom) || 0,
            to: Number(f.timeTo) || 0,
            change: typeof f.fcstChange === 'string' ? f.fcstChange : null,
            probability: num(f.probability),
            // "VRB" when the wind is light and variable.
            windDir: num(f.wdir),
            windKt: num(f.wspd),
            gustKt: num(f.wgst),
            visibility: f.visib === undefined || f.visib === null || f.visib === '' ? null : String(f.visib),
            weather: typeof f.wxString === 'string' ? f.wxString : null,
            clouds: Array.isArray(f.clouds)
              ? (f.clouds as { cover?: string; base?: number }[]).map((c) => ({
                  cover: String(c.cover ?? ''),
                  baseFt: typeof c.base === 'number' ? c.base : null,
                }))
              : [],
          })),
        }
      : null;

    if (cache.size > 500) cache.clear();
    cache.set(icao, { at: Date.now(), taf });
    return NextResponse.json({ taf });
  } catch (error) {
    console.error('taf:', error);
    if (hit) return NextResponse.json({ taf: hit.taf });
    return NextResponse.json({ error: 'Forecast unavailable' }, { status: 502 });
  }
}
