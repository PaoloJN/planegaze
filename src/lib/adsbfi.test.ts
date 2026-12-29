import { describe, expect, test } from 'bun:test';
import { backupPath } from '@/lib/adsbfi';

describe('backupPath', () => {
  test('a radius query is spelled differently on adsb.lol', () => {
    expect(backupPath('/v3/lat/40/lon/-74/dist/250')).toBe('/v2/point/40/-74/250');
    expect(backupPath('/v3/lat/-33.50/lon/151.25/dist/100')).toBe('/v2/point/-33.50/151.25/100');
  });

  test('aircraft and military lookups are the same on both', () => {
    expect(backupPath('/v2/hex/a1b2c3')).toBe('/v2/hex/a1b2c3');
    expect(backupPath('/v2/mil')).toBe('/v2/mil');
  });

  test('anything else has no backup', () => {
    expect(backupPath('/v2/snapshot')).toBeNull();
    expect(backupPath('/v2/hex/../../etc')).toBeNull();
  });
});
