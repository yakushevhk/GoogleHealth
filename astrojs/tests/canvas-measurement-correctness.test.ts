import { describe, expect, it } from 'vitest';
import {
  awakeMinutesCoverage,
  exerciseDurationAggregate,
  normalizeCivilSeries,
  normalizeSleepDurationSeries,
  parseExerciseDurationSeconds,
  strictPointValue,
} from '../src/lib/canvas/measurement-correctness';
import { parseQualifiedInstant } from '../src/lib/canvas/core';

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

  it('guards malformed stage shapes while preserving valid zero and partial neighbors', () => {
    const coverage = awakeMinutesCoverage({
      stages: [
        null,
        {},
        { stage: 'AWAKE', minutes: 0 },
        { stage: 'OUT_OF_BED', minutes: 7 },
        { stage: 'AWAKE', minutes: null },
      ],
    });

    expect(coverage.minutes).toBe(7);
    expect(coverage.presentCount).toBe(2);
    expect(coverage.missingCount).toBe(1);
    expect(coverage.partial).toBe(true);
    expect(coverage.measuredZero).toBe(false);
  });

  it('rejects malformed outer stage containers instead of treating them as zero', () => {
    const coverage = awakeMinutesCoverage({ stages: { 0: { stage: 'AWAKE', minutes: 3 } } });
    expect(coverage.minutes).toBeNull();
    expect(coverage.invalidCount).toBe(1);
    expect(coverage.measuredZero).toBe(false);
  });
});

describe('inclusive civil series normalization', () => {
  it('creates sorted inclusive rows and reports duplicates, invalid rows and outside coverage', () => {
    const coverage = normalizeCivilSeries([
      { date: '2026-01-03', avg: -1 },
      { date: '2026-01-02', avg: 6 },
      { date: '2026-01-01', avg: null },
      { date: '2026-01-02', avg: 6 },
      { date: 'not-a-date', avg: 1 },
      { date: '2026-01-04', avg: 8 },
    ], 3, '2026-01-03');

    expect(coverage.rows).toEqual([
      { date: '2026-01-01', value: null },
      { date: '2026-01-02', value: 6 },
      { date: '2026-01-03', value: null, unavailableReason: 'invalid' },
    ]);
    expect(coverage.measuredDays).toBe(1);
    expect(coverage.missingDays).toBe(1);
    expect(coverage.duplicateRows).toBe(1);
    expect(coverage.invalidRows).toBe(2);
    expect(coverage.outsideRows).toBe(1);
    expect(coverage.totalDays).toBe(3);
  });

  it('counts every malformed duplicate row without hiding a valid neighbor', () => {
    const coverage = normalizeCivilSeries([
      { date: '2026-01-01', avg: -1 },
      { date: '2026-01-01', avg: 'bad' },
      { date: '2026-01-01', avg: 70 },
    ], 1, '2026-01-01');

    expect(coverage.rows).toEqual([{ date: '2026-01-01', value: 70, partial: true }]);
    expect(coverage.measuredDays).toBe(1);
    expect(coverage.invalidRows).toBe(2);
    expect(coverage.duplicateRows).toBe(0);
    expect(coverage.conflictRows).toBe(0);
  });

  it('marks conflicting valid duplicate readings unavailable independent of input order', () => {
    const forward = normalizeCivilSeries([
      { date: '2026-01-01', avg: 70 },
      { date: '2026-01-01', avg: 90 },
    ], 1, '2026-01-01');
    const reversed = normalizeCivilSeries([
      { date: '2026-01-01', avg: 90 },
      { date: '2026-01-01', avg: 70 },
    ], 1, '2026-01-01');

    for (const coverage of [forward, reversed]) {
      expect(coverage.rows).toEqual([{ date: '2026-01-01', value: null, conflict: true }]);
      expect(coverage.measuredDays).toBe(0);
      expect(coverage.missingDays).toBe(0);
      expect(coverage.duplicateRows).toBe(0);
      expect(coverage.conflictRows).toBe(2);
      expect(coverage.conflictDays).toBe(1);
    }
    expect(forward.rows).toEqual(reversed.rows);
  });

  it('selects metric-aware aggregates for totals and vitals without treating min/max as a total', () => {
    const point = { date: '2026-01-02', avg: 100, sum: 700, min: 10, max: 900 };
    expect(strictPointValue(point, 'total')).toBe(700);
    expect(strictPointValue(point, 'average')).toBe(100);

    const totalCoverage = normalizeCivilSeries([point], 2, '2026-01-02', 'total');
    expect(totalCoverage.rows).toEqual([
      { date: '2026-01-01', value: null },
      { date: '2026-01-02', value: 700 },
    ]);
    expect(totalCoverage.measuredDays).toBe(1);

    const averageCoverage = normalizeCivilSeries([point], 2, '2026-01-02', 'average');
    expect(averageCoverage.rows[1]).toEqual({ date: '2026-01-02', value: 100 });

    const boundsOnly = normalizeCivilSeries([
      { date: '2026-01-02', min: 10, max: 900 },
    ], 1, '2026-01-02', 'total');
    expect(boundsOnly.rows).toEqual([{ date: '2026-01-02', value: null, unavailableReason: 'invalid' }]);
    expect(boundsOnly.measuredDays).toBe(0);
    expect(boundsOnly.invalidRows).toBe(1);
  });

  it('preserves total zero, sparse rows, duplicate agreement and conflicting sums deterministically', () => {
    const sparse = normalizeCivilSeries([
      { date: '2026-01-03', avg: 50, sum: 0 },
      { date: '2026-01-01', avg: 100, sum: 700 },
      { date: '2026-01-01', avg: 100, sum: 700 },
    ], 3, '2026-01-03', 'total');
    expect(sparse.rows).toEqual([
      { date: '2026-01-01', value: 700 },
      { date: '2026-01-02', value: null },
      { date: '2026-01-03', value: 0 },
    ]);
    expect(sparse.measuredDays).toBe(2);
    expect(sparse.missingDays).toBe(1);
    expect(sparse.duplicateRows).toBe(1);

    const forward = normalizeCivilSeries([
      { date: '2026-01-01', avg: 100, sum: 700 },
      { date: '2026-01-01', avg: 100, sum: 900 },
    ], 1, '2026-01-01', 'total');
    const reversed = normalizeCivilSeries([
      { date: '2026-01-01', avg: 100, sum: 900 },
      { date: '2026-01-01', avg: 100, sum: 700 },
    ], 1, '2026-01-01', 'total');
    expect(forward.rows).toEqual([{ date: '2026-01-01', value: null, conflict: true }]);
    expect(reversed.rows).toEqual(forward.rows);
    expect(forward.conflictRows).toBe(2);
  });

  it('guards malformed row shapes while preserving valid measured zero neighbors', () => {
    const coverage = normalizeCivilSeries([
      null,
      {},
      { date: '2026-01-01', avg: 0 },
    ], 1, '2026-01-01');

    expect(coverage.rows).toEqual([{ date: '2026-01-01', value: 0 }]);
    expect(coverage.measuredDays).toBe(1);
    expect(coverage.invalidRows).toBe(2);
  });

  it('rejects malformed outer point containers without fabricating measurements', () => {
    const coverage = normalizeCivilSeries({ 0: { date: '2026-01-01', avg: 70 } }, 2, '2026-01-02');
    expect(coverage.rows).toEqual([
      { date: '2026-01-01', value: null },
      { date: '2026-01-02', value: null },
    ]);
    expect(coverage.measuredDays).toBe(0);
    expect(coverage.missingDays).toBe(2);
    expect(coverage.invalidRows).toBe(1);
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

describe('qualified timestamp parsing', () => {
  it('rejects date-only and timezone-less timestamps instead of using runtime timezone semantics', () => {
    expect(parseQualifiedInstant('2026-01-01')).toBeNull();
    expect(parseQualifiedInstant('2026-01-01T08:00:00')).toBeNull();
    expect(parseQualifiedInstant('2026-01-01 08:00:00Z')).toBeNull();
    expect(parseQualifiedInstant('2026-02-30T08:00:00Z')).toBeNull();
    expect(parseQualifiedInstant('2026-01-01T24:00:00Z')).toBeNull();
    expect(parseQualifiedInstant('2026-01-01T08:00:00+24:00')).toBeNull();
    expect(parseQualifiedInstant('2026-01-01T08:00:00+02:60')).toBeNull();
  });

  it('uses explicit source offsets deterministically across UTC, Los Angeles DST and Berlin DST cases', () => {
    expect(parseQualifiedInstant('2026-03-08T16:30:00Z')).toBe(Date.parse('2026-03-08T16:30:00Z'));
    expect(parseQualifiedInstant('2026-03-08T09:30:00-07:00')).toBe(Date.parse('2026-03-08T16:30:00Z'));
    expect(parseQualifiedInstant('2026-03-29T03:30:00+02:00')).toBe(Date.parse('2026-03-29T01:30:00Z'));
    expect(parseQualifiedInstant('2026-03-29T01:30:00+00:00')).toBe(Date.parse('2026-03-29T01:30:00Z'));
  });

  it('returns the same qualified instants when the runtime timezone is UTC, Los Angeles or Berlin', () => {
    const originalZone = process.env.TZ;
    try {
      for (const zone of ['UTC', 'America/Los_Angeles', 'Europe/Berlin']) {
        process.env.TZ = zone;
        expect(parseQualifiedInstant('2026-03-08T09:30:00-07:00')).toBe(Date.parse('2026-03-08T16:30:00Z'));
        expect(parseQualifiedInstant('2026-03-29T03:30:00+02:00')).toBe(Date.parse('2026-03-29T01:30:00Z'));
      }
    } finally {
      if (originalZone === undefined) delete process.env.TZ;
      else process.env.TZ = originalZone;
    }
  });
});

describe('exercise duration correctness', () => {
  it('keeps valid zero durations distinct from missing and invalid durations', () => {
    expect(parseExerciseDurationSeconds('0s')).toBe(0);
    expect(parseExerciseDurationSeconds('PT32M')).toBe(1920);
    expect(parseExerciseDurationSeconds('P')).toBeNull();
    expect(parseExerciseDurationSeconds('junk')).toBeNull();
    expect(exerciseDurationAggregate([{ activeDuration: 'PT20M', start: null, end: null }]).minutes).toBe(20);
  });

  it('guards malformed entry shapes while preserving valid neighbors and zeroes', () => {
    const aggregate = exerciseDurationAggregate([
      null,
      {},
      { duration: '0s', start: null, end: null },
      { duration: 'PT30M', start: null, end: null },
      { duration: {}, start: null, end: null },
      { start: 5, end: '2026-01-01T08:30:00Z', duration: null },
    ]);

    expect(aggregate.minutes).toBe(30);
    expect(aggregate.measuredCount).toBe(2);
    expect(aggregate.missingCount).toBe(1);
    expect(aggregate.invalidCount).toBe(3);
    expect(aggregate.totalCount).toBe(6);
  });

  it('rejects malformed outer exercise containers and timezone-less boundary timestamps', () => {
    const malformedContainer = exerciseDurationAggregate({ 0: { duration: 'PT30M' } });
    expect(malformedContainer.minutes).toBeNull();
    expect(malformedContainer.invalidCount).toBe(1);
    expect(malformedContainer.totalCount).toBe(1);

    const timezoneLess = exerciseDurationAggregate([
      { start: '2026-01-01T08:00:00', end: '2026-01-01T08:30:00', duration: null },
      { start: '2026-01-01', end: '2026-01-01T08:30:00Z', duration: null },
      { start: '2026-01-01T09:00:00+02:00', end: '2026-01-01T10:00:00+02:00', duration: null },
    ]);
    expect(timezoneLess.minutes).toBe(60);
    expect(timezoneLess.measuredCount).toBe(1);
    expect(timezoneLess.invalidCount).toBe(2);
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

describe('inclusive sleep duration series normalization', () => {
  it('keeps every civil day visible without compressing missing gaps', () => {
    const coverage = normalizeSleepDurationSeries([
      { date: '2026-01-03', asleepMinutes: 390 },
      { date: '2026-01-01', asleepMinutes: 420 },
    ], 3, '2026-01-03');

    expect(coverage.rows).toEqual([
      { date: '2026-01-01', value: 420 },
      { date: '2026-01-02', value: null },
      { date: '2026-01-03', value: 390 },
    ]);
    expect(coverage.measuredDays).toBe(2);
    expect(coverage.missingDays).toBe(1);
  });

  it('aggregates multiple valid sessions on one civil date without zeroing missing or invalid portions', () => {
    const coverage = normalizeSleepDurationSeries([
      { date: '2026-01-01', asleepMinutes: 300 },
      { date: '2026-01-01', summary: { minutesAsleep: '45' } },
      { date: '2026-01-01', asleepMinutes: null },
      { date: '2026-01-01', asleepMinutes: -1 },
    ], 1, '2026-01-01');

    expect(coverage.rows).toEqual([{ date: '2026-01-01', value: 345, partial: true }]);
    expect(coverage.measuredDays).toBe(1);
    expect(coverage.multiSessionDays).toBe(1);
    expect(coverage.partialDays).toBe(1);
    expect(coverage.missingDurationSessions).toBe(1);
    expect(coverage.invalidSessions).toBe(1);
  });

  it('distinguishes measured zero, missing duration, invalid duration, malformed shapes and outside range', () => {
    const coverage = normalizeSleepDurationSeries([
      null,
      {},
      { date: '2026-01-01', asleepMinutes: 0 },
      { date: '2026-01-02' },
      { date: '2026-01-03', asleepMinutes: 'bad' },
      { date: '2026-01-04', asleepMinutes: 500 },
    ], 3, '2026-01-03');

    expect(coverage.rows).toEqual([
      { date: '2026-01-01', value: 0 },
      { date: '2026-01-02', value: null, unavailableReason: 'missing-duration' },
      { date: '2026-01-03', value: null, unavailableReason: 'invalid' },
    ]);
    expect(coverage.measuredDays).toBe(1);
    expect(coverage.missingDurationSessions).toBe(1);
    expect(coverage.invalidSessions).toBe(3);
    expect(coverage.outsideSessions).toBe(1);
  });

  it('rejects malformed outer sleep containers without treating absent data as zero', () => {
    const coverage = normalizeSleepDurationSeries({ 0: { date: '2026-01-01', asleepMinutes: 420 } }, 1, '2026-01-01');
    expect(coverage.rows).toEqual([{ date: '2026-01-01', value: null }]);
    expect(coverage.measuredDays).toBe(0);
    expect(coverage.invalidSessions).toBe(1);
    expect(coverage.totalSessions).toBe(1);
  });
});
