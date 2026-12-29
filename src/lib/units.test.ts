import { describe, expect, test } from 'bun:test';
import { flagEmoji, isoFlag } from '@/lib/flags';
import { altValue, fmtVrate, speedValue } from '@/lib/units';

describe('units', () => {
  test('altitude rounds the way altimeters report it', () => {
    expect(altValue(10668, 'aviation')).toBe(35000);
    expect(altValue(10668, 'metric')).toBe(10670);
  });

  test('speed', () => {
    expect(speedValue(250, 'aviation')).toBe(486);
    expect(speedValue(250, 'metric')).toBe(900);
  });

  test('climb rate', () => {
    expect(fmtVrate(10, 'metric')).toBe('10.0 m/s');
    expect(fmtVrate(10, 'aviation')).toMatch(/^1,950|^2,000/);
  });
});

describe('flags', () => {
  test('ISO code to flag', () => {
    expect(isoFlag('US')).toBe('🇺🇸');
    expect(isoFlag('usa')).toBe('');
    expect(isoFlag(undefined)).toBe('');
  });

  test('country names as the feeds spell them', () => {
    expect(flagEmoji('United Kingdom')).toBe('🇬🇧');
    expect(flagEmoji('Atlantis')).toBe('');
  });
});
