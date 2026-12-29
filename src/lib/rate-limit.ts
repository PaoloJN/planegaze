import { NextResponse } from 'next/server';

/**
 * Per-visitor request limits for the routes that spend someone else's quota: OpenSky
 * credits, the one-request-a-second adsb.fi queue, the OpenAIP key. Without them one
 * script could use up what every viewer shares.
 *
 * Counts are kept in memory per route and address, in fixed windows. That is enough for
 * one server process, which is how this app runs. The limits sit well above what the
 * interface itself asks for, so a real visitor never meets them.
 */

type Bucket = { start: number; count: number };

const g = globalThis as unknown as { __rateLimits?: Map<string, Bucket> };
const buckets: Map<string, Bucket> = (g.__rateLimits ??= new Map());
const MAX_BUCKETS = 20_000;

/**
 * The visitor's address. Behind Caddy that is X-Forwarded-For, which Caddy sets itself
 * and does not take from the visitor. Run directly (development), everyone shares one.
 */
export function clientAddress(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  return forwarded?.split(',')[0]?.trim() || 'direct';
}

/** True while `key` is within `max` requests per `windowMs`. Counts the request. */
export function allow(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  let bucket = buckets.get(key);
  if (!bucket || now - bucket.start >= windowMs) {
    if (buckets.size >= MAX_BUCKETS) {
      for (const [k, b] of buckets) if (now - b.start >= windowMs) buckets.delete(k);
      // Still full of live entries: someone is cycling addresses. Start over.
      if (buckets.size >= MAX_BUCKETS) buckets.clear();
    }
    bucket = { start: now, count: 0 };
    buckets.set(key, bucket);
  }
  bucket.count++;
  return bucket.count <= max;
}

/**
 * Call first in a route. Returns a 429 response when this visitor has asked `name` more
 * than `perMinute` times in the last minute, or when everyone together has passed
 * `everyonePerHour`; otherwise null.
 */
export function limit(
  request: Request,
  name: string,
  perMinute: number,
  everyonePerHour?: number
): NextResponse | null {
  const ok =
    allow(`${name}:${clientAddress(request)}`, perMinute, 60_000) &&
    (everyonePerHour === undefined || allow(`${name}:*`, everyonePerHour, 3_600_000));
  if (ok) return null;
  return NextResponse.json(
    { error: 'Too many requests. Try again in a minute.' },
    { status: 429, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' } }
  );
}
