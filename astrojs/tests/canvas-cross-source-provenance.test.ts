import { describe, expect, it } from 'vitest';
import {
  dedupeProvenanceRecords,
  exerciseDurationAggregate,
  normalizeCivilSeries,
  normalizeSleepDurationSeries,
} from '../src/lib/canvas/measurement-correctness';

const source = (name: string) => ({ name, displayName: name });

describe('cross-source record dedupe', () => {
  it('collapses exact duplicate submissions but not same-window records with different stage payloads', () => {
    const base = {
      date: '2026-01-02',
      start: '2026-01-01T23:00:00Z',
      end: '2026-01-02T07:00:00Z',
      asleepMinutes: 420,
      stages: [{ type: 'LIGHT', minutes: '420' }],
      recordName: 'users/me/dataTypes/sleep/dataPoints/sleep-a',
      dataSource: source('watch-a'),
      updateTime: '2026-01-02T08:00:00Z',
    };

    const exact = dedupeProvenanceRecords([base, { ...base }]);
    expect(exact.records).toHaveLength(1);
    expect(exact.duplicateRecords).toBe(1);

    const differentStages = dedupeProvenanceRecords([base, { ...base, stages: [{ type: 'DEEP', minutes: '420' }] }]);
    expect(differentStages.records).toHaveLength(2);
    expect(differentStages.duplicateRecords).toBe(0);
  });
});

describe('cross-source civil-series provenance', () => {
  it('uses the newest revision of one record instead of conflicting or double-counting it', () => {
    const coverage = normalizeCivilSeries([
      { date: '2026-01-02', sum: 700, recordName: 'users/me/dataTypes/steps/dataPoints/rec-a', dataSource: source('watch-a'), updateTime: '2026-01-02T08:00:00Z' },
      { date: '2026-01-02', sum: 900, recordName: 'users/me/dataTypes/steps/dataPoints/rec-a', dataSource: source('watch-a'), updateTime: '2026-01-02T09:00:00Z' },
    ], 1, '2026-01-02', 'total');

    expect(coverage.rows[0]?.value).toBe(900);
    expect((coverage.rows[0] as unknown as Record<string, unknown>)?.sources).toEqual(['watch-a']);
    expect(coverage.conflictDays).toBe(0);
    expect(coverage.duplicateRows).toBe(1);
  });

  it('marks overlapping same-day totals from two devices explicit instead of summing them', () => {
    const coverage = normalizeCivilSeries([
      { date: '2026-01-02', sum: 700, recordName: 'steps-a', dataSource: source('watch-a'), updateTime: '2026-01-02T09:00:00Z' },
      { date: '2026-01-02', sum: 900, recordName: 'steps-b', dataSource: source('watch-b'), updateTime: '2026-01-02T09:00:00Z' },
    ], 1, '2026-01-02', 'total');

    expect(coverage.rows[0]?.value).toBeNull();
    expect(coverage.rows[0]?.conflict).toBe(true);
    expect((coverage.rows[0] as unknown as Record<string, unknown>)?.sources).toEqual(['watch-a', 'watch-b']);
    expect(coverage.duplicateRows).toBe(0);
  });

  it('does not double equal totals reported by two sources and keeps missing distinct from explicit zero', () => {
    const coverage = normalizeCivilSeries([
      { date: '2026-01-01', sum: 700, recordName: 'steps-a', dataSource: source('watch-a') },
      { date: '2026-01-01', sum: 700, recordName: 'steps-b', dataSource: source('watch-b') },
      { date: '2026-01-02', sum: 0, recordName: 'steps-zero', dataSource: source('watch-a') },
    ], 3, '2026-01-03', 'total');

    expect(coverage.rows.map((row) => row.value)).toEqual([700, 0, null]);
    expect((coverage.rows[0] as unknown as Record<string, unknown>)?.sources).toEqual(['watch-a', 'watch-b']);
    expect(coverage.measuredDays).toBe(2);
    expect(coverage.missingDays).toBe(1);
  });

  it('aggregates only non-overlapping timed step coverage and marks overlapping timed coverage explicit', () => {
    const coverage = normalizeCivilSeries([
      { date: '2026-01-02', sum: 300, start: '2026-01-02T08:00:00Z', end: '2026-01-02T09:00:00Z', recordName: 'steps-morning', dataSource: source('watch-a') },
      { date: '2026-01-02', sum: 200, start: '2026-01-02T10:00:00Z', end: '2026-01-02T11:00:00Z', recordName: 'steps-late', dataSource: source('watch-b') },
    ], 1, '2026-01-02', 'total');
    expect(coverage.rows[0]?.value).toBe(500);
    expect(coverage.rows[0]?.partial).toBe(true);
    expect(coverage.rows[0]?.conflict).not.toBe(true);

    const overlapping = normalizeCivilSeries([
      { date: '2026-01-02', sum: 300, start: '2026-01-02T08:00:00Z', end: '2026-01-02T10:00:00Z', recordName: 'steps-a', dataSource: source('watch-a') },
      { date: '2026-01-02', sum: 200, start: '2026-01-02T09:00:00Z', end: '2026-01-02T11:00:00Z', recordName: 'steps-b', dataSource: source('watch-b') },
    ], 1, '2026-01-02', 'total');
    expect(overlapping.rows[0]?.value).toBeNull();
    expect(overlapping.rows[0]?.conflict).toBe(true);
  });

  it('collapses exact duplicate timed coverage before evaluating neighboring disjoint intervals', () => {
    const coverage = normalizeCivilSeries([
      { date: '2026-01-02', sum: 300, start: '2026-01-02T08:00:00Z', end: '2026-01-02T09:00:00Z', recordName: 'steps-a', dataSource: source('watch-a') },
      { date: '2026-01-02', sum: 300, start: '2026-01-02T08:00:00Z', end: '2026-01-02T09:00:00Z', recordName: 'steps-a-copy', dataSource: source('watch-b') },
      { date: '2026-01-02', sum: 200, start: '2026-01-02T10:00:00Z', end: '2026-01-02T11:00:00Z', recordName: 'steps-late', dataSource: source('watch-a') },
    ], 1, '2026-01-02', 'total');

    expect(coverage.rows[0]?.value).toBe(500);
    expect(coverage.rows[0]?.partial).toBe(true);
    expect(coverage.rows[0]?.conflict).not.toBe(true);
    expect(coverage.duplicateRows).toBe(1);
  });

  it('does not add overlapping pulse intervals and uses duration weighting only for non-overlapping intervals', () => {
    const overlapping = normalizeCivilSeries([
      { date: '2026-01-02', avg: 60, start: '2026-01-02T08:00:00Z', end: '2026-01-02T09:00:00Z', recordName: 'pulse-a', dataSource: source('watch-a') },
      { date: '2026-01-02', avg: 90, start: '2026-01-02T08:30:00Z', end: '2026-01-02T09:30:00Z', recordName: 'pulse-b', dataSource: source('watch-b') },
    ], 1, '2026-01-02', 'average');
    expect(overlapping.rows[0]?.value).toBeNull();
    expect(overlapping.rows[0]?.conflict).toBe(true);

    const nonOverlapping = normalizeCivilSeries([
      { date: '2026-01-02', avg: 60, start: '2026-01-02T08:00:00Z', end: '2026-01-02T08:30:00Z', recordName: 'pulse-a', dataSource: source('watch-a') },
      { date: '2026-01-02', avg: 90, start: '2026-01-02T09:00:00Z', end: '2026-01-02T09:10:00Z', recordName: 'pulse-b', dataSource: source('watch-b') },
    ], 1, '2026-01-02', 'average');
    expect(nonOverlapping.rows[0]?.value).toBeCloseTo(67.5);
    expect(nonOverlapping.rows[0]?.conflict).not.toBe(true);
  });

  it('treats malformed interval bounds as invalid instead of untimed duplicate coverage', () => {
    const coverage = normalizeCivilSeries([
      { date: '2026-01-02', sum: 300, start: 'not-a-time', end: '2026-01-02T09:00:00Z', recordName: 'steps-a', dataSource: source('watch-a') },
    ], 1, '2026-01-02', 'total');

    expect(coverage.rows[0]?.value).toBeNull();
    expect(coverage.rows[0]?.unavailableReason).toBe('invalid');
    expect(coverage.measuredDays).toBe(0);
  });

  it('does not prefer a timed revision over another same-record submission whose revision time is absent', () => {
    const points = [
      { date: '2026-01-02', sum: 700,
        recordName: 'users/me/dataTypes/steps/dataPoints/steps-partial-revision',
        dataSource: source('watch-a'),
      },
      { date: '2026-01-02', sum: 900,
        recordName: 'users/me/dataTypes/steps/dataPoints/steps-partial-revision',
        dataSource: source('watch-a'),
        updateTime: '2026-01-02T10:00:00Z',
      },
    ];
    const coverage = normalizeCivilSeries(points, 1, '2026-01-02', 'total');

    expect(coverage.rows[0]?.value).toBeNull();
    expect(coverage.rows[0]?.unavailableReason).toBe('invalid-provenance');
  });

  it('does not sum unresolved tied revisions of one step record even when intervals do not overlap', () => {
    const coverage = normalizeCivilSeries([
      { date: '2026-01-02', sum: 300, start: '2026-01-02T08:00:00Z', end: '2026-01-02T09:00:00Z', recordName: 'steps-a', dataSource: source('watch-a') },
      { date: '2026-01-02', sum: 200, start: '2026-01-02T10:00:00Z', end: '2026-01-02T11:00:00Z', recordName: 'steps-a', dataSource: source('watch-a') },
    ], 1, '2026-01-02', 'total');

    expect(coverage.rows[0]?.value).toBeNull();
    expect((coverage.rows[0] as unknown as Record<string, unknown>)?.unavailableReason).toBe('invalid-provenance');
  });

  it('preserves a valid neighbor while marking malformed same-day provenance as partial coverage', () => {
    const coverage = normalizeCivilSeries([
      { date: '2026-01-01', avg: 70, recordName: 'pulse-valid', dataSource: source('watch-a') },
      { date: '2026-01-01', avg: 72, recordName: 'pulse-bad', dataSource: 42 },
    ], 1, '2026-01-01', 'average');

    expect(coverage.rows[0]?.value).toBe(70);
    expect(coverage.rows[0]?.partial).toBe(true);
    expect(coverage.rows[0]?.conflict).not.toBe(true);
  });

  it('does not treat malformed explicit provenance as a valid unattributed measurement', () => {
    const coverage = normalizeCivilSeries([
      { date: '2026-01-01', avg: 70, recordName: 'pulse-a', dataSource: 42 },
    ], 1, '2026-01-01', 'average');

    expect(coverage.rows[0]?.value).toBeNull();
    expect((coverage.rows[0] as unknown as Record<string, unknown>)?.unavailableReason).toBe('invalid-provenance');
    expect(coverage.measuredDays).toBe(0);
  });

  it('does not use malformed revision metadata to choose or double-count revised records', () => {
    const coverage = normalizeCivilSeries([
      { date: '2026-01-02', sum: 700, recordName: 'steps-rev', dataSource: source('watch-a'), updateTime: 'not-a-time' },
      { date: '2026-01-02', sum: 900, recordName: 'steps-rev', dataSource: source('watch-a'), updateTime: 'also-not-a-time' },
    ], 1, '2026-01-02', 'total');

    expect(coverage.rows[0]?.value).toBeNull();
    expect((coverage.rows[0] as unknown as Record<string, unknown>)?.unavailableReason).toBe('invalid-provenance');
  });
});

describe('cross-source sleep aggregate provenance', () => {
  const sleep = (overrides: Record<string, unknown>) => ({
    date: '2026-01-02',
    start: '2026-01-01T23:00:00Z',
    end: '2026-01-02T07:00:00Z',
    startUtcOffset: '0s',
    endUtcOffset: '0s',
    asleepMinutes: 420,
    ...overrides,
  });

  it('marks overlapping sessions from two devices explicit instead of summing duplicate coverage', () => {
    const coverage = normalizeSleepDurationSeries([
      sleep({ asleepMinutes: 420, recordName: 'sleep-a', dataSource: source('watch-a') }),
      sleep({ asleepMinutes: 390, start: '2026-01-01T23:30:00Z', end: '2026-01-02T06:45:00Z', recordName: 'sleep-b', dataSource: source('watch-b') }),
    ], 1, '2026-01-02');

    expect(coverage.rows[0]?.value).toBeNull();
    expect(coverage.rows[0]?.conflict).toBe(true);
    expect((coverage.rows[0] as unknown as Record<string, unknown>)?.sources).toEqual(['watch-a', 'watch-b']);
    expect((coverage as unknown as Record<string, number>).conflictSessions).toBe(2);
  });

  it('collapses exact duplicate timed sleep coverage before evaluating neighboring non-overlapping sessions', () => {
    const coverage = normalizeSleepDurationSeries([
      { date: '2026-01-02', start: '2026-01-01T23:00:00Z', end: '2026-01-02T05:00:00Z', startUtcOffset: 'PT0S', endUtcOffset: 'PT0S', asleepMinutes: 300, recordName: 'sleep-a', dataSource: source('watch-a') },
      { date: '2026-01-02', start: '2026-01-01T23:00:00Z', end: '2026-01-02T05:00:00Z', startUtcOffset: 'PT0S', endUtcOffset: 'PT0S', asleepMinutes: 300, recordName: 'sleep-a-copy', dataSource: source('watch-b') },
      { date: '2026-01-02', start: '2026-01-02T12:00:00Z', end: '2026-01-02T13:00:00Z', startUtcOffset: 'PT0S', endUtcOffset: 'PT0S', asleepMinutes: 60, recordName: 'sleep-nap', dataSource: source('watch-a') },
    ], 1, '2026-01-02');

    expect(coverage.rows[0]?.value).toBe(360);
    expect(coverage.rows[0]?.conflict).not.toBe(true);
    expect(coverage.duplicateSessions).toBe(1);
  });

  it('uses only the newest revision of a duplicate sleep record while aggregating non-overlapping sessions', () => {
    const coverage = normalizeSleepDurationSeries([
      sleep({ asleepMinutes: 400, recordName: 'sleep-a', dataSource: source('watch-a'), updateTime: '2026-01-02T08:00:00Z' }),
      sleep({ asleepMinutes: 420, recordName: 'sleep-a', dataSource: source('watch-a'), updateTime: '2026-01-02T09:00:00Z' }),
      sleep({ asleepMinutes: 30, start: '2026-01-02T12:00:00Z', end: '2026-01-02T12:30:00Z', recordName: 'nap-a', dataSource: source('watch-a') }),
    ], 1, '2026-01-02');

    expect(coverage.rows[0]?.value).toBe(450);
    expect(coverage.rows[0]?.conflict).not.toBe(true);
    expect((coverage as unknown as Record<string, number>).revisedSessions).toBe(1);
  });

  it('does not sum unresolved tied revisions of one sleep record even when intervals do not overlap', () => {
    const coverage = normalizeSleepDurationSeries([
      sleep({ asleepMinutes: 400, recordName: 'sleep-a', dataSource: source('watch-a') }),
      sleep({ asleepMinutes: 30, start: '2026-01-02T12:00:00Z', end: '2026-01-02T12:30:00Z', recordName: 'sleep-a', dataSource: source('watch-a') }),
    ], 1, '2026-01-02');

    expect(coverage.rows[0]?.value).toBeNull();
    expect((coverage.rows[0] as unknown as Record<string, unknown>)?.unavailableReason).toBe('invalid-provenance');
  });

  it('preserves non-overlapping valid sleep coverage when another source has unknown timezone', () => {
    const coverage = normalizeSleepDurationSeries([
      sleep({ asleepMinutes: 400, recordName: 'sleep-valid', dataSource: source('watch-a') }),
      sleep({ asleepMinutes: 30, start: '2026-01-02T12:00:00Z', end: '2026-01-02T12:30:00Z', endUtcOffset: 'bad', recordName: 'sleep-unknown-tz', dataSource: source('watch-b') }),
    ], 1, '2026-01-02');

    expect(coverage.rows[0]?.value).toBe(400);
    expect(coverage.rows[0]?.partial).toBe(true);
    expect(coverage.rows[0]?.conflict).not.toBe(true);
    expect((coverage as unknown as Record<string, number>).unknownTimezoneSessions).toBe(1);
  });

  it('does not use physically overlapping sleep coverage merely because one source timezone is unknown', () => {
    const coverage = normalizeSleepDurationSeries([
      sleep({ asleepMinutes: 400, recordName: 'sleep-valid', dataSource: source('watch-a') }),
      sleep({ asleepMinutes: 390, start: '2026-01-01T23:30:00Z', end: '2026-01-02T06:45:00Z', endUtcOffset: 'bad', recordName: 'sleep-unknown-tz', dataSource: source('watch-b') }),
    ], 1, '2026-01-02');

    expect(coverage.rows[0]?.value).toBeNull();
    expect(coverage.rows[0]?.conflict).toBe(true);
  });

  it('uses explicit source UTC offsets for civil-day boundaries instead of trusting a stale date field', () => {
    const coverage = normalizeSleepDurationSeries([
      sleep({
        date: '2026-03-28',
        start: '2026-03-28T22:30:00Z',
        end: '2026-03-29T06:30:00Z',
        startUtcOffset: '3600s',
        endUtcOffset: '7200s',
        asleepMinutes: 420,
        recordName: 'sleep-boundary',
        dataSource: source('watch-a'),
      }),
    ], 2, '2026-03-29');

    expect(coverage.rows).toEqual([
      expect.objectContaining({ date: '2026-03-28', value: null }),
      expect.objectContaining({ date: '2026-03-29', value: 420 }),
    ]);
  });

  it('treats malformed or missing source offsets as explicit unknown timezone rather than silently using UTC', () => {
    const coverage = normalizeSleepDurationSeries([
      sleep({ endUtcOffset: 'bad', recordName: 'sleep-tz-bad', dataSource: source('watch-a') }),
      sleep({ endUtcOffset: null, startUtcOffset: null, recordName: 'sleep-tz-missing', dataSource: source('watch-a') }),
    ], 1, '2026-01-02');

    expect(coverage.rows[0]?.value).toBeNull();
    expect((coverage.rows[0] as unknown as Record<string, unknown>)?.unavailableReason).toBe('unknown-timezone');
    expect((coverage as unknown as Record<string, number>).unknownTimezoneSessions).toBe(2);
  });
});

describe('cross-source exercise aggregate provenance', () => {
  it('uses the newest revision of one exercise record instead of double-counting duration', () => {
    const aggregate = exerciseDurationAggregate([
      { start: '2026-01-02T07:00:00Z', end: '2026-01-02T07:30:00Z', duration: null, recordName: 'exercise-a', dataSource: source('watch-a'), updateTime: '2026-01-02T08:00:00Z' },
      { start: '2026-01-02T07:00:00Z', end: '2026-01-02T07:40:00Z', duration: null, recordName: 'exercise-a', dataSource: source('watch-a'), updateTime: '2026-01-02T09:00:00Z' },
    ]);

    expect(aggregate.minutes).toBe(40);
    expect(aggregate.measuredCount).toBe(1);
    expect((aggregate as unknown as Record<string, number>).revisedRecords).toBe(1);
  });

  it('does not sum unresolved tied revisions of the same exercise record', () => {
    const aggregate = exerciseDurationAggregate([
      { start: '2026-01-02T07:00:00Z', end: '2026-01-02T07:30:00Z', duration: null, recordName: 'exercise-a', dataSource: source('watch-a') },
      { start: '2026-01-02T07:00:00Z', end: '2026-01-02T07:40:00Z', duration: null, recordName: 'exercise-a', dataSource: source('watch-a') },
    ]);

    expect(aggregate.minutes).toBeNull();
    expect(aggregate.measuredCount).toBe(0);
    expect(aggregate.invalidCount).toBe(2);
  });

  it('does not sum duplicate exercise revisions whose revision timestamps are malformed', () => {
    const aggregate = exerciseDurationAggregate([
      { start: '2026-01-02T07:00:00Z', end: '2026-01-02T07:30:00Z', duration: null, recordName: 'exercise-a', dataSource: source('watch-a'), updateTime: 'bad-time' },
      { start: '2026-01-02T07:00:00Z', end: '2026-01-02T07:40:00Z', duration: null, recordName: 'exercise-a', dataSource: source('watch-a'), updateTime: 'bad-time-too' },
    ]);

    expect(aggregate.minutes).toBeNull();
    expect(aggregate.measuredCount).toBe(0);
  });
});
