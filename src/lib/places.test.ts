import { describe, expect, test } from 'bun:test';
import { isPlaceMatch, looksLikePlace, zoomFor } from '@/lib/places';

describe('looksLikePlace', () => {
  test('place names are looked up', () => {
    for (const q of ['paris', 'new york', "coeur d'alene", 'são paulo', 'st. louis']) {
      expect(looksLikePlace(q)).toBe(true);
    }
  });

  test('callsigns, registrations, hex codes and short text are not sent anywhere', () => {
    for (const q of ['dal177', 'n853nw', 'a1b2c3', 'b738', 'pa', '']) {
      expect(looksLikePlace(q)).toBe(false);
    }
  });
});

describe('zoomFor', () => {
  test('bigger things get a wider view', () => {
    expect(zoomFor('PCLI', 60_000_000)).toBeLessThan(zoomFor('ADM1', 10_000_000));
    expect(zoomFor('ADM1', 10_000_000)).toBeLessThan(zoomFor('PPLC', 8_000_000));
    expect(zoomFor('PPLC', 8_000_000)).toBeLessThan(zoomFor('PPL', 3_000));
    expect(zoomFor(undefined, undefined)).toBe(10.5);
  });
});

describe('isPlaceMatch', () => {
  test('keeps places whose name contains what was typed, accents or not', () => {
    expect(isPlaceMatch('chicago', 'Chicago', 'PPLA2')).toBe(true);
    expect(isPlaceMatch('sao paulo', 'São Paulo', 'PPLA')).toBe(true);
    expect(isPlaceMatch('fred', 'Frederick', 'PPLA2')).toBe(true);
  });

  test('drops matches on a code or nickname, and airports', () => {
    expect(isPlaceMatch('fdk', 'Frederick', 'PPLA2')).toBe(false);
    expect(isPlaceMatch('chicago', 'Willard', 'PPL')).toBe(false);
    expect(isPlaceMatch('frederick', 'Frederick Municipal Airport', 'AIRP')).toBe(false);
  });
});
