import { describe, expect, it } from 'vitest';
import {
  awakeMinutesCoverage,
  exerciseDurationAggregate,
  normalizeCivilSeries,
  parseExerciseDurationSeconds,
} from '../src/lib/canvas/measurement-correctness';

describe('sleep awake duration coverage', () => {
  it('preserves explicit true zero without converting it to missing data', () => {
    const coverage = awakeMinutesCoverage({ awakeMinutes: 0 });
    expect(coverage.minutes).toBe(0);
    expect(coverage.measuredZero).toBe(true);
    expect(coverage.source).toBe('explicit');
  });

  it('does not treat missing AWAKE stage durations as zero', () => {
    const coverage = awakeMinutesCoverage({
      stages: [
        { stage: 'AWAKE', minutes: null },
        { stage: 'AWAKE', minutes: 10 },
      ],
    });
    expect(coverage.minutes).toBe(10);
    expect(coverage.presentCount).toBe(1);
    expect(coverage.missingCount).toBe(1);
    expect(coverage.partial).toBe(true);
  });

  it('keeps all-missing stages absent and malformed explicit durations invalid', () => {
    expect(awakeMinutesCoverage({ stages: [{ stage: 'AWAKE' }] }).minutes).toBeNull();
    const invalid = awakeMinutesCoverage({ awakeMinutes: -1 });
    expect(invalid.minutes).toBeNull();
    expect(invalid.invalidCount).toBe(1);
    expect(awakeMinutesCoverage({ awakeMinutes: Number.POSITIVE_INFINITY }).invalidCount).toBe(1);
  });
});

describe('inclusive civil series normalization', () => {
  it('creates sorted inclusive rows and reports duplicates, invalid rows and outside coverage', () => {
    const coverage = normalizeCivilSeries([
      { date: '2026-01-03', avg: -1 },
      { date: '2026-01-02', avg: 6 },
      { date: '2026-01-01', avg: null },
      { date: '2026-01-02', avg: 5 },
      { date: 'not-a-date', avg: 1 },
      { date: '2026-01-04', avg: 8 },
    ], 3, '2026-01-03');

    expect(coverage.rows).toEqual([
      { date: '2026-01-01', value: null },
      { date: '2026-01-02', value: 6 },
      { date: '2026-01-03', value: null },
    ]);
    expect(coverage.measuredDays).toBe(1);
    expect(coverage.missingDays).toBe(2);
    expect(coverage.duplicateRows).toBe(1);
    expect(coverage.invalidRows).toBe(2);
    expect(coverage.outsideRows).toBe(1);
    expect(coverage.totalDays).toBe(3);
  });

  it('keeps valid measured zeroes and rejects impossible civil dates', () => {
    const coverage = normalizeCivilSeries([
      { date: '2026-01-01', avg: 0 },
      { date: '2026-02-30', avg: 10 },
    ], 1, '2026-01-01');
    expect(coverage.rows).toEqual([{ date: '2026-01-01', value: 0 }]);
    expect(coverage.measuredDays).toBe(1);
    expect(coverage.invalidRows).toBe(1);
    expect(normalizeCivilSeries([{ date: '2026-01-01', avg: Number.NaN }], 1, '2026-01-01').invalidRows).toBe(1);
  });
});

describe('exercise duration correctness', () => {
  it('keeps valid zero durations distinct from missing and invalid durations', () => {
    expect(parseExerciseDurationSeconds('0s')).toBe(0);
    expect(parseExerciseDurationSeconds('PT32M')).toBe(1920);
    expect(parseExerciseDurationSeconds('P')).toBeNull();
    expect(parseExerciseDurationSeconds('junk')).toBeNull();
  });

  it('counts missing, malformed and negative timestamp intervals without fake zeroes', () => {
    const aggregate = exerciseDurationAggregate([
      { duration: '0s', start: null, end: null },
      { start: '2026-01-01T08:00:00Z', end: '2026-01-01T08:30:00Z', duration: null },
      { start: '2026-01-01T09:00:00Z', end: null, duration: null },
      { start: '2026-01-01T10:00:00Z', end: 'not a date', duration: null },
      { start: '2026-01-01T11:00:00Z', end: '2026-01-01T10:00:00Z', duration: null },
    ]);
    expect(aggregate.minutes).toBe(30);
    expect(aggregate.measuredCount).toBe(2);
    expect(aggregate.missingCount).toBe(1);
    expect(aggregate.invalidCount).toBe(2);
    expect(aggregate.totalCount).toBe(5);
  });
});
