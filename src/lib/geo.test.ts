import { describe, expect, test } from 'bun:test';
import { arcBehind, bearingDeg, compass, destination, distanceKm, smoothPath } from '@/lib/geo';

describe('geo', () => {
  test('distance between JFK and Heathrow is about 5,540 km', () => {
    expect(distanceKm(40.6413, -73.7781, 51.47, -0.4543)).toBeCloseTo(5540, -2);
  });

  test('bearing is measured clockwise from north', () => {
    expect(bearingDeg(0, 0, 1, 0)).toBeCloseTo(0);
    expect(bearingDeg(0, 0, 0, 1)).toBeCloseTo(90);
    expect(bearingDeg(0, 0, -1, 0)).toBeCloseTo(180);
    expect(bearingDeg(0, 0, 0, -1)).toBeCloseTo(270);
  });

  test('destination travels the distance asked for', () => {
    const end = destination(48, 11, 63, 250_000);
    expect(distanceKm(48, 11, end.lat, end.lon)).toBeCloseTo(250, 0);
    expect(bearingDeg(48, 11, end.lat, end.lon)).toBeCloseTo(63, 0);
  });

  test('destination wraps across the antimeridian', () => {
    const end = destination(0, 179.5, 90, 111_195);
    expect(end.lon).toBeCloseTo(-179.5, 1);
  });

  test('a great circle turns as it goes: heading on arrival differs from the start', () => {
    const end = destination(50, 0, 90, 3_000_000);
    expect(end.heading).toBeGreaterThan(100);
    expect(destination(50, 0, 90, 0).heading).toBe(90);
  });

  test('compass points', () => {
    expect(compass(0)).toBe('N');
    expect(compass(44)).toBe('NE');
    expect(compass(359)).toBe('N');
    expect(compass(-90)).toBe('W');
  });
});

describe('arcBehind', () => {
  test('flying straight north leaves a straight trail to the south', () => {
    const trail = arcBehind(50, 10, 0, 200, 0, 60, 3);
    expect(trail).toHaveLength(4);
    expect(trail[0]).toEqual([10, 50]);
    for (const [lon] of trail) expect(lon).toBeCloseTo(10, 6);
    expect(distanceKm(50, 10, trail[3][1], trail[3][0])).toBeCloseTo(12, 0);
  });

  test('a right turn means it came from the right-hand side behind', () => {
    // Heading north now, turning right: a minute ago it was heading west of north,
    // so the trail curves away to the south-east.
    const trail = arcBehind(0, 0, 0, 200, 1.5, 60, 6);
    const tail = trail[trail.length - 1];
    expect(tail[0]).toBeGreaterThan(0);
    expect(tail[1]).toBeLessThan(0);
  });
});

describe('smoothPath', () => {
  const path: [number, number][] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [3, 1],
  ];

  test('keeps every waypoint and returns one piece per segment', () => {
    const pieces = smoothPath(path, 5);
    expect(pieces).toHaveLength(3);
    pieces.forEach((piece, i) => {
      expect(piece).toHaveLength(6);
      expect(piece[0]).toEqual(path[i]);
      expect(piece[piece.length - 1]).toEqual(path[i + 1]);
    });
  });

  test('a straight path stays straight', () => {
    const pieces = smoothPath(
      [
        [0, 0],
        [1, 1],
        [5, 5],
      ],
      4
    );
    for (const piece of pieces) for (const [x, y] of piece) expect(x).toBeCloseTo(y, 9);
  });

  test('never strays far from the corners it rounds', () => {
    for (const piece of smoothPath(path, 8)) {
      for (const [x, y] of piece) {
        expect(x).toBeGreaterThan(-0.3);
        expect(x).toBeLessThan(3.3);
        expect(y).toBeGreaterThan(-0.3);
        expect(y).toBeLessThan(1.3);
      }
    }
  });

  test('short inputs', () => {
    expect(smoothPath([[0, 0]])).toEqual([]);
    expect(smoothPath([
      [0, 0],
      [1, 1],
    ])).toHaveLength(1);
  });
});
