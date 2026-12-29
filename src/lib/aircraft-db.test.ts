import { describe, expect, test } from 'bun:test';
import { countryOfHex, lookupAircraft } from '@/lib/aircraft-db';

describe('aircraft registry', () => {
  test('finds an aircraft by its address', () => {
    const entry = lookupAircraft('3c6444');
    expect(entry?.reg).toBe('D-AIBD');
    expect(entry?.type).toBe('A319');
    expect(entry?.mil).toBe(false);
  });

  test('carries the military flag', () => {
    expect(lookupAircraft('ae01ce')?.mil).toBe(true);
  });

  test('the first and last lines are reachable, and misses return null', () => {
    expect(lookupAircraft('004002')?.reg).toBe('Z-WPA');
    expect(lookupAircraft('000000')).toBeNull();
    expect(lookupAircraft('ffffff')).toBeNull();
    expect(lookupAircraft('nope')).toBeNull();
  });
});

describe('countryOfHex', () => {
  test.each([
    ['a99077', 'United States'],
    ['3c6444', 'Germany'],
    ['43c6f4', 'United Kingdom'],
    ['7c6b2d', 'Australia'],
    ['c01234', 'Canada'],
    ['e48abc', 'Brazil'],
  ])('%s is registered in %s', (hex, country) => {
    expect(countryOfHex(hex)).toBe(country);
  });

  test('blocks we do not list give no country', () => {
    expect(countryOfHex('f00000')).toBe('');
    expect(countryOfHex('zz')).toBe('');
  });
});
