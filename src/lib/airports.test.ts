import { describe, expect, test } from 'bun:test';
import { runwayWind, type Runway } from '@/lib/airports';

const runway: Runway = {
  low: '09',
  high: '27',
  lengthFt: 10000,
  lowEnd: [0, 0],
  highEnd: [0, 0.03],
  heading: 90,
};

describe('runwayWind', () => {
  test('wind straight down the runway is all headwind for the end facing it', () => {
    const wind = runwayWind(runway, 90, 20);
    expect(wind.end).toBe('09');
    expect(wind.headwindKt).toBeCloseTo(20);
    expect(wind.crosswindKt).toBeCloseTo(0);
  });

  test('wind from behind favours the other end', () => {
    expect(runwayWind(runway, 270, 12).end).toBe('27');
  });

  test('wind across the runway is all crosswind', () => {
    const wind = runwayWind(runway, 180, 15);
    expect(wind.headwindKt).toBeCloseTo(0);
    expect(wind.crosswindKt).toBeCloseTo(15);
  });

  test('a quartering wind splits evenly', () => {
    const wind = runwayWind(runway, 45, 10);
    expect(wind.headwindKt).toBeCloseTo(7.07, 1);
    expect(wind.crosswindKt).toBeCloseTo(7.07, 1);
  });
});
