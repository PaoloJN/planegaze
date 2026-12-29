import { describe, expect, test } from 'bun:test';
import { classify, FILTER_GROUPS, GROUP_OF, setTypeLayouts } from '@/lib/aircraft';

describe('classify', () => {
  test.each([
    ['A388', 'heavy'],
    ['B744', 'heavy'],
    ['B77W', 'wide'],
    ['A359', 'wide'],
    ['B738', 'narrow'],
    ['A20N', 'narrow'],
    ['B38M', 'narrow'],
    ['CRJ9', 'regional'],
    ['E75L', 'regional'],
    ['GLF6', 'bizjet'],
    ['AT76', 'turboprop'],
    ['DH8D', 'turboprop'],
    ['EC35', 'heli'],
    ['F16', 'fighter'],
  ] as const)('%s is %s', (type, cls) => {
    expect(classify(type, undefined)).toBe(cls);
  });

  test('the type code wins over the emitter category', () => {
    expect(classify('A388', 'A1')).toBe('heavy');
  });

  test('falls back to the emitter category, then to unknown', () => {
    expect(classify(undefined, 'A7')).toBe('heli');
    expect(classify(undefined, undefined)).toBe('unknown');
    // A type code nothing recognises is most often something small.
    expect(classify('ZZZZ', undefined)).toBe('light');
  });

  test('types the rules do not name are classed from ICAO layout codes', () => {
    setTypeLayouts({
      XJ4H: ['Example four-jet', 'L4J', 'H'],
      XJ2H: ['Example big twin', 'L2J', 'H'],
      XJ2M: ['Example airliner', 'L2J', 'M'],
      XJ2L: ['Example small jet', 'L2J', 'L'],
      XT2M: ['Example turboprop', 'L2T', 'M'],
      XH1T: ['Example helicopter', 'H1T', 'L'],
      XP1L: ['Example piston single', 'L1P', 'L'],
    });
    expect(classify('XJ4H', undefined)).toBe('heavy');
    expect(classify('XJ2H', undefined)).toBe('wide');
    expect(classify('XJ2M', undefined)).toBe('narrow');
    expect(classify('XJ2L', undefined)).toBe('bizjet');
    expect(classify('XT2M', undefined)).toBe('turboprop');
    expect(classify('XH1T', undefined)).toBe('heli');
    expect(classify('XP1L', undefined)).toBe('light');
    // The hand-written rules still win.
    expect(classify('B738', undefined)).toBe('narrow');
    setTypeLayouts(null);
  });

  test('every filter group class maps back to its group', () => {
    for (const [group, { classes }] of Object.entries(FILTER_GROUPS)) {
      for (const cls of classes) expect(GROUP_OF[cls]).toBe(group as keyof typeof FILTER_GROUPS);
    }
  });
});
