import { describe, expect, it } from 'vitest';
import { deepNumber, freshness, parseNumber, sourceName, trendScale } from '../src/lib/canvas/core';

describe('Health Canvas numeric extraction', () => {
  it('accepts direct scalar values without treating missing data as zero', () => {
    expect(deepNumber(10000)).toBe(10000);
    expect(deepNumber('643')).toBe(643);
    expect(deepNumber(null)).toBeNull();
    expect(deepNumber(0)).toBe(0);
  });

  it('prefers explicit metric keys inside upstream-shaped nested objects', () => {
    expect(deepNumber({ energy: { kcal: 643 }, other: 2 }, ['kcal'])).toBe(643);
    expect(deepNumber({ beatsPerMinuteAvg: 67, max: 140 }, ['beatsPerMinuteAvg'])).toBe(67);
  });

  it('parseNumber remains strict about malformed values', () => {
    expect(parseNumber('12.5')).toBe(12.5);
    expect(parseNumber('not numeric')).toBeNull();
    expect(parseNumber(Number.NaN)).toBeNull();
  });


  it('keeps nonnegative measurements on a zero baseline without hiding zero values', () => {
    expect(trendScale([0, 0, 0])).toEqual({ min: 0, max: 2 });
    expect(trendScale([10_000, 11_200]).min).toBeGreaterThanOrEqual(0);
  });

  it('uses concise device display names and exact older sync timestamps', () => {
    expect(sourceName({ displayName: 'Synthetic Watch', manufacturer: 'ExampleCo', model: 'Synthetic One' })).toBe('Synthetic Watch');
    expect(freshness({ lastSyncTime: '2026-01-02T06:45:00Z' })).toContain('synced');
    expect(freshness({})).toBe('sync time unavailable');
  });
});
