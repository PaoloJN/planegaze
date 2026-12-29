import { describe, expect, test } from 'bun:test';
import { allow, clientAddress, limit } from '@/lib/rate-limit';

describe('rate limit', () => {
  test('allows up to the maximum in a window, then refuses', () => {
    const key = `t1:${Math.random()}`;
    for (let i = 0; i < 5; i++) expect(allow(key, 5, 60_000, 1_000)).toBe(true);
    expect(allow(key, 5, 60_000, 1_500)).toBe(false);
  });

  test('a new window starts the count again', () => {
    const key = `t2:${Math.random()}`;
    for (let i = 0; i < 3; i++) allow(key, 2, 60_000, 0);
    expect(allow(key, 2, 60_000, 59_999)).toBe(false);
    expect(allow(key, 2, 60_000, 60_000)).toBe(true);
  });

  test('each visitor is counted separately', () => {
    const name = `t3-${Math.random()}`;
    const from = (ip: string) => new Request('http://x/', { headers: { 'x-forwarded-for': ip } });
    expect(limit(from('1.1.1.1'), name, 1)).toBeNull();
    expect(limit(from('1.1.1.1'), name, 1)?.status).toBe(429);
    expect(limit(from('2.2.2.2'), name, 1)).toBeNull();
  });

  test('a ceiling for everyone together applies across visitors', () => {
    const name = `t4-${Math.random()}`;
    const from = (ip: string) => new Request('http://x/', { headers: { 'x-forwarded-for': ip } });
    expect(limit(from('1.1.1.1'), name, 10, 2)).toBeNull();
    expect(limit(from('2.2.2.2'), name, 10, 2)).toBeNull();
    expect(limit(from('3.3.3.3'), name, 10, 2)?.status).toBe(429);
  });

  test('the address is the first forwarded one, or shared when there is none', () => {
    expect(clientAddress(new Request('http://x/', { headers: { 'x-forwarded-for': '9.9.9.9, 10.0.0.1' } }))).toBe('9.9.9.9');
    expect(clientAddress(new Request('http://x/'))).toBe('direct');
  });
});
