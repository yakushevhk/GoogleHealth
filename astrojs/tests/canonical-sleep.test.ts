import { describe, expect, it } from 'vitest';
import { canonicalSleepSeries, flattenSleepPoint } from '../src/lib/canonical-sleep';

const envelope = ({
  start = '2026-01-01T23:00:00Z',
  end = '2026-01-02T05:00:00Z',
  minutes = 300,
  name = 'sleep-a',
  source = 'watch-a',
  updateTime = '2026-01-02T08:00:00Z',
}: {
  start?: string;
  end?: string;
  minutes?: number | null;
  name?: string;
  source?: string;
  updateTime?: string;
}) => ({
  name,
  dataSource: { name: source, displayName: source },
  updateTime,
  sleep: {
    interval: {
      startTime: start,
      endTime: end,
      startUtcOffset: 'PT0S',
      endUtcOffset: 'PT0S',
    },
    summary: { minutesAsleep: minutes },
  },
});

describe('canonicalSleepSeries server input contract', () => {
  it('flattens the upstream envelope without inventing provenance', () => {
    const flat = flattenSleepPoint(envelope({}));
    expect(flat).toEqual(expect.objectContaining({
      start: '2026-01-01T23:00:00Z',
      end: '2026-01-02T05:00:00Z',
      asleepMinutes: 300,
      recordName: 'sleep-a',
    }));
    expect(flat.dataSource).toEqual({ name: 'watch-a', displayName: 'watch-a' });
  });

  it('counts exact identical timed duplicate coverage once in derived sleep totals', () => {
    const result = canonicalSleepSeries([
      envelope({ name: 'sleep-a', source: 'watch-a' }),
      envelope({ name: 'sleep-copy', source: 'watch-b' }),
    ], 1, '2026-01-02');

    expect(result.rows[0]).toEqual(expect.objectContaining({
      date: '2026-01-02',
      asleepMinutes: 300,
      sessions: 1,
      conflict: false,
    }));
  });

  it('uses only the newest revision and does not double-count the replaced record', () => {
    const result = canonicalSleepSeries([
      envelope({ minutes: 300, updateTime: '2026-01-02T08:00:00Z' }),
      envelope({ minutes: 420, updateTime: '2026-01-02T09:00:00Z' }),
    ], 1, '2026-01-02');

    expect(result.rows[0]?.asleepMinutes).toBe(420);
    expect(result.rows[0]?.sessions).toBe(1);
  });

  it('keeps differing overlapping coverage explicit instead of averaging or summing it', () => {
    const result = canonicalSleepSeries([
      envelope({ minutes: 300, name: 'sleep-a', source: 'watch-a' }),
      envelope({ minutes: 240, end: '2026-01-02T04:30:00Z', name: 'sleep-b', source: 'watch-b' }),
    ], 1, '2026-01-02');

    expect(result.rows[0]).toEqual(expect.objectContaining({
      asleepMinutes: null,
      sessions: 0,
      conflict: true,
    }));
    expect(result.bedHours).toEqual([]);
  });

  it('preserves local bedtime hours for non-conflicting canonical sessions', () => {
    const point = envelope({ start: '2026-01-01T21:30:00Z' });
    const sleep = point.sleep.interval;
    sleep.startUtcOffset = 'PT2H';
    const result = canonicalSleepSeries([point], 1, '2026-01-02');

    expect(result.rows[0]?.asleepMinutes).toBe(300);
    expect(result.bedHours).toEqual([23.5]);
  });
});
