import { describe, expect, test } from 'bun:test';
import { channelsFor, streamUrl } from '@/lib/atc';

describe('channelsFor', () => {
  test('offers a channel for each kind of frequency the airport has, in listening order', () => {
    const channels = channelsFor('KJFK', [
      ['APP', 'NEW YORK APP', 125.7],
      ['GND', '', 121.9],
      ['TWR', 'KENNEDY TWR', 119.1],
      ['TWR', 'TWR ALT', 123.9],
      ['UNIC', 'UNICOM', 122.95],
    ]);
    expect(channels.map((c) => c.mount)).toEqual(['kjfk_twr', 'kjfk_gnd', 'kjfk_app']);
    expect(channels[0]).toEqual({ mount: 'kjfk_twr', label: 'Tower', mhz: '119.100' });
  });

  test('with no frequency data, tries the three a towered airport always has', () => {
    expect(channelsFor('EGLL', undefined).map((c) => c.label)).toEqual(['Tower', 'Ground', 'Approach']);
    expect(channelsFor('EGLL', [])[0].mhz).toBeUndefined();
  });

  test('an airport with frequencies but none we can name offers nothing', () => {
    expect(channelsFor('KXYZ', [['CTAF', 'CTAF', 122.9]])).toEqual([]);
  });

  test('only a real ICAO code can become part of an address', () => {
    expect(channelsFor('../x', undefined)).toEqual([]);
    expect(channelsFor('JFK', undefined)).toEqual([]);
  });

  test('stream address', () => {
    expect(streamUrl('kjfk_twr')).toBe('https://d.liveatc.net/kjfk_twr');
  });
});
