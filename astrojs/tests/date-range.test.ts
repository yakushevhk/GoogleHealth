import { describe, expect, it } from 'vitest';
import { inclusiveDays, isRealDate, parseFlexibleRange } from '@lib/date-range';
import { buildListRangeFilter, buildSamplePhysicalRangeFilter } from '@lib/filters';

const TODAY = '2026-07-22';
const parse = (query: string, maxDays = 180) =>
  parseFlexibleRange(new URLSearchParams(query), { today: TODAY, maxDays });

describe('isRealDate / inclusiveDays', () => {
  it('accepts leap dates and rejects impossible calendar dates', () => {
    expect(isRealDate('2028-02-29')).toBe(true);
    expect(isRealDate('2026-02-29')).toBe(false);
    expect(isRealDate('2026-7-2')).toBe(false);
  });
  it('counts inclusive ranges', () => {
    expect(inclusiveDays('2026-07-01', '2026-07-01')).toBe(1);
    expect(inclusiveDays('2026-07-01', '2026-07-07')).toBe(7);
  });
});

describe('parseFlexibleRange', () => {
  it('keeps backwards-compatible trailing days semantics', () => {
    const r = parse('days=7&date=2026-07-22').range!;
    expect(r).toMatchObject({ startDate: '2026-07-16', endDate: '2026-07-22', endExclusive: '2026-07-23', days: 7, source: 'days' });
  });
  it('uses endDate as the anchor for trailing dashboard ranges', () => {
    const r = parse('days=7&endDate=2026-07-22').range!;
    expect(r).toMatchObject({ startDate: '2026-07-16', endDate: '2026-07-22', days: 7, source: 'days' });
  });
  it('preserves endDate-only single-day compatibility', () => {
    expect(parse('endDate=2026-07-22').range!).toMatchObject({ startDate: '2026-07-22', endDate: '2026-07-22', days: 1, source: 'explicit' });
  });
  it('supports weeks as seven-day trailing ranges', () => {
    const r = parse('weeks=2&date=2026-07-22').range!;
    expect(r).toMatchObject({ startDate: '2026-07-09', endDate: '2026-07-22', days: 14, source: 'weeks' });
  });
  it('supports explicit inclusive start/end ranges', () => {
    const r = parse('startDate=2026-06-01&endDate=2026-06-21').range!;
    expect(r).toMatchObject({ startDate: '2026-06-01', endDate: '2026-06-21', endExclusive: '2026-06-22', days: 21, source: 'explicit' });
  });
  it('supports calendar week and month presets', () => {
    // 2026-07-22 is Wednesday.
    expect(parse('preset=this-week').range!).toMatchObject({ startDate: '2026-07-20', endDate: TODAY });
    expect(parse('preset=last-week').range!).toMatchObject({ startDate: '2026-07-13', endDate: '2026-07-19', days: 7 });
    expect(parse('preset=this-month').range!).toMatchObject({ startDate: '2026-07-01', endDate: TODAY });
    expect(parse('preset=last-month').range!).toMatchObject({ startDate: '2026-06-01', endDate: '2026-06-30', days: 30 });
  });
  it('rejects reversed, malformed, non-integer, and oversized ranges', () => {
    expect(parse('startDate=2026-07-22&endDate=2026-07-01').error).toMatch(/on or before/);
    expect(parse('startDate=2026-02-30&endDate=2026-07-01').error).toMatch(/startDate/);
    expect(parse('days=abc').error).toMatch(/days/);
    expect(parse('days=181').error).toMatch(/at most 180/);
    expect(parse('preset=year').error).toMatch(/preset/);
  });
});

describe('range filter builders', () => {
  it('builds physical sample ranges with RFC3339 boundaries', () => {
    expect(buildSamplePhysicalRangeFilter('weight', '2026-07-01', '2026-07-08')).toBe(
      'weight.sample_time.physical_time >= "2026-07-01T00:00:00Z" AND weight.sample_time.physical_time < "2026-07-08T00:00:00Z"',
    );
  });
  it('builds generalized list ranges for interval, sample, daily, and session types', () => {
    expect(buildListRangeFilter('steps', '2026-07-01', '2026-07-08')).toContain('steps.interval.start_time');
    expect(buildListRangeFilter('heart-rate-variability', '2026-07-01', '2026-07-08')).toContain('sample_time.physical_time');
    expect(buildListRangeFilter('daily-vo2-max', '2026-07-01', '2026-07-08')).toBe(
      'daily_vo2_max.date >= "2026-07-01" AND daily_vo2_max.date < "2026-07-08"',
    );
    expect(buildListRangeFilter('sleep', '2026-07-01', '2026-07-08')).toContain('civil_end_time');
  });
  it('keeps catalog null and ECG lower-bound-only behavior', () => {
    expect(buildListRangeFilter('food', '2026-07-01', '2026-07-08')).toBeNull();
    expect(buildListRangeFilter('electrocardiogram', '2026-07-01', '2026-07-08')).toBe(
      'electrocardiogram.interval.start_time >= "2026-07-01T00:00:00Z"',
    );
  });
});
