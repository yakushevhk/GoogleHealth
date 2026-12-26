import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiCache } from '@lib/cache';
import { GhError } from '@lib/gh-client';

const mocks = vi.hoisted(() => ({
  rollup: vi.fn(),
  list: vi.fn(),
  listAll: vi.fn(),
}));

vi.mock('@lib/rollup', () => ({
  ghDailyRollUpRange: mocks.rollup,
}));

vi.mock('@lib/gh-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@lib/gh-client')>();
  return {
    ...actual,
    ghList: mocks.list,
    ghListAll: mocks.listAll,
  };
});

import { GET as analyticsGET } from '../src/pages/api/analytics';

function civil(date: string): { year: number; month: number; day: number } {
  const [year, month, day] = date.split('-').map(Number);
  return { year, month, day };
}

function addDays(date: string, delta: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function dateSeries(end: string, days: number): string[] {
  return Array.from({ length: days }, (_, index) => addDays(end, index - days + 1));
}

function rollupDay(date: string, field: string, value: unknown, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    civilStartTime: { date: civil(date) },
    [field]: value,
    ...extra,
  };
}


function sleepPoint(date: string, minutes: number, suffix = ''): Record<string, unknown> {
  const startMs = Date.parse(`${date}T00:00:00Z`) - (24 - minutes / 60) * 3_600_000;
  const start = new Date(startMs).toISOString();
  const end = new Date(startMs + minutes * 60_000).toISOString();
  return {
    name: `users/me/dataTypes/sleep/dataPoints/sleep-${date}${suffix}`,
    dataSource: { name: 'watch-a' },
    sleep: {
      interval: { startTime: start, endTime: end, startUtcOffset: 'PT0S', endUtcOffset: 'PT0S' },
      summary: { minutesAsleep: minutes },
      stages: [],
    },
  };
}

async function callAnalytics(query: string): Promise<{ status: number; body: any }> {
  const response = await analyticsGET({
    request: new Request(`http://localhost/api/analytics?${query}`),
  } as Parameters<typeof analyticsGET>[0]);
  return { status: response.status, body: await response.json() };
}

function mockCompareDefaults(): void {
  mocks.rollup.mockImplementation(async () => []);
  mocks.listAll.mockResolvedValue([]);
  mocks.list.mockResolvedValue({ dataPoints: [] });
}

describe('/api/analytics compare correctness', () => {
  beforeEach(() => {
    apiCache.clear();
    vi.clearAllMocks();
    mockCompareDefaults();
  });

  it('distinguishes a failed steps source from a measured zero comparison period', async () => {
    const zeroDays = dateSeries('2026-03-24', 7).map((date) => rollupDay(date, 'steps', { countSum: '0' }));
    mocks.rollup.mockImplementation(async (type: string, startDate: string) => {
      if (type === 'steps' && startDate === '2026-03-11') throw new GhError('synthetic steps outage', 503);
      if (type === 'steps') return zeroDays;
      return [];
    });

    const { status, body } = await callAnalytics('mode=compare&p1Start=2026-03-11&p1End=2026-03-17&p2Start=2026-03-18&p2End=2026-03-24');

    expect(status).toBe(200);
    expect(body.period1.avg_daily_steps).toBeNull();
    expect(body.period2.avg_daily_steps).toBe(0);
    expect(body.coverage.period1.steps).toMatchObject({ state: 'error', sourceAvailable: false, measuredDays: 0, expectedDays: 7 });
    expect(body.coverage.period2.steps).toMatchObject({ state: 'measured', sourceAvailable: true, measuredDays: 7, expectedDays: 7 });
    expect(body.deltas.avg_daily_steps).toMatchObject({ diff: null, pct: null, state: 'unavailable' });
  });

  it('uses measured-day denominator for sparse coverage instead of treating missing days as zero', async () => {
    const sparse = [
      rollupDay('2026-03-18', 'steps', { countSum: '7000' }),
      rollupDay('2026-03-20', 'steps', { countSum: '7000' }),
    ];
    mocks.rollup.mockImplementation(async (type: string, startDate: string) => {
      if (type === 'steps' && startDate === '2026-03-18') return sparse;
      return [];
    });

    const { body } = await callAnalytics('mode=compare&p1Start=2026-03-11&p1End=2026-03-17&p2Start=2026-03-18&p2End=2026-03-24');

    expect(body.period2.avg_daily_steps).toBe(7000);
    expect(body.coverage.period2.steps).toMatchObject({ state: 'partial', measuredDays: 2, expectedDays: 7, missingDays: 5, partial: true });
  });

  it('does not average differing duplicate rollup coverage as fact and honors newest revisions', async () => {
    mocks.rollup.mockImplementation(async (type: string, startDate: string) => {
      if (type !== 'steps' || startDate !== '2026-03-18') return [];
      return [
        rollupDay('2026-03-18', 'steps', { countSum: '100' }, { recordName: 'conflict-a', dataSource: { name: 'watch-a' } }),
        rollupDay('2026-03-18', 'steps', { countSum: '200' }, { recordName: 'conflict-b', dataSource: { name: 'watch-b' } }),
        rollupDay('2026-03-19', 'steps', { countSum: '300' }, { recordName: 'rev', updateTime: '2026-03-19T08:00:00Z' }),
        rollupDay('2026-03-19', 'steps', { countSum: '500' }, { recordName: 'rev', updateTime: '2026-03-19T09:00:00Z' }),
      ];
    });

    const { body } = await callAnalytics('mode=compare&p1Start=2026-03-11&p1End=2026-03-17&p2Start=2026-03-18&p2End=2026-03-24');

    expect(body.period2.avg_daily_steps).toBe(500);
    expect(body.coverage.period2.steps).toMatchObject({ measuredDays: 1, conflictDays: 1, state: 'partial' });
  });

  it('distinguishes a missing sleep night from an explicitly measured zero night', async () => {
    mocks.listAll.mockImplementation(async (type: string, filter: string) => {
      if (type !== 'sleep') return [];
      if (filter.includes('2026-03-18')) return [sleepPoint('2026-03-24', 0)];
      return [];
    });

    const { body } = await callAnalytics('mode=compare&p1Start=2026-03-11&p1End=2026-03-17&p2Start=2026-03-18&p2End=2026-03-24');

    expect(body.period1.avg_sleep_minutes).toBeNull();
    expect(body.period2.avg_sleep_minutes).toBe(0);
    expect(body.period2.sleep_sessions).toBe(1);
    expect(body.coverage.period1.sleep).toMatchObject({ state: 'empty', measuredDays: 0, missingDays: 7 });
    expect(body.coverage.period2.sleep).toMatchObject({ state: 'partial', measuredDays: 1, missingDays: 6, sources: ['watch-a'] });
  });

  it('keeps sleep session count unavailable when only conflicting sessions exist', async () => {
    mocks.listAll.mockImplementation(async (type: string, filter: string) => {
      if (type !== 'sleep' || !filter.includes('2026-03-18')) return [];
      const first = sleepPoint('2026-03-24', 300, '-a');
      const second = sleepPoint('2026-03-24', 420, '-b');
      return [first, second];
    });

    const { body } = await callAnalytics('mode=compare&p1Start=2026-03-11&p1End=2026-03-17&p2Start=2026-03-18&p2End=2026-03-24');

    expect(body.period2.avg_sleep_minutes).toBeNull();
    expect(body.period2.sleep_sessions).toBeNull();
    expect(body.coverage.period2.sleep).toMatchObject({ state: 'conflict', measuredDays: 0, conflictDays: 1 });
  });

  it('keeps a real zero baseline as zero but suppresses a meaningless percentage', async () => {
    mocks.rollup.mockImplementation(async (type: string, startDate: string) => {
      if (type !== 'steps') return [];
      const end = startDate === '2026-03-11' ? '2026-03-17' : '2026-03-24';
      const value = startDate === '2026-03-11' ? '0' : '700';
      return dateSeries(end, 7).map((date) => rollupDay(date, 'steps', { countSum: value }));
    });

    const { body } = await callAnalytics('mode=compare&p1Start=2026-03-11&p1End=2026-03-17&p2Start=2026-03-18&p2End=2026-03-24');

    expect(body.period1.avg_daily_steps).toBe(0);
    expect(body.period2.avg_daily_steps).toBe(700);
    expect(body.deltas.avg_daily_steps).toMatchObject({ diff: 700, pct: null, state: 'baseline-zero' });
  });
});

describe('/api/analytics hrv_trend correctness', () => {
  beforeEach(() => {
    apiCache.clear();
    vi.clearAllMocks();
    mockCompareDefaults();
  });

  const hrvPoint = (date: string, value: unknown, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    dailyHeartRateVariability: { date, averageHeartRateVariabilityMilliseconds: value },
    ...extra,
  });
  const rhrPoint = (date: string, value: unknown, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    dailyRestingHeartRate: { date, beatsPerMinute: value },
    ...extra,
  });

  it('uses the bounded all-pages client and does not silently truncate multi-page daily series', async () => {
    const hrvRows = Array.from({ length: 120 }, (_, index) => hrvPoint(addDays('2026-03-31', -(index % 30)), 40 + (index % 5)));
    mocks.listAll.mockImplementation(async (type: string) => {
      if (type === 'daily-heart-rate-variability') return hrvRows;
      if (type === 'daily-resting-heart-rate') return [rhrPoint('2026-03-31', 60)];
      return [];
    });

    const { status, body } = await callAnalytics('mode=hrv_trend&startDate=2026-03-02&endDate=2026-03-31');

    expect(status).toBe(200);
    expect(mocks.listAll).toHaveBeenCalledWith('daily-heart-rate-variability', expect.any(String), 100);
    expect(mocks.listAll).toHaveBeenCalledWith('daily-resting-heart-rate', expect.any(String), 100);
    expect(body.hrv.count).toBe(30);
    expect(body.coverage.hrv).toMatchObject({ expectedDays: 30, measuredDays: 30, duplicateRows: 90 });
  });

  it('sorts shuffled pages, excludes malformed/non-finite values, and reports exact coverage', async () => {
    mocks.listAll.mockImplementation(async (type: string) => {
      if (type === 'daily-heart-rate-variability') {
        return [
          hrvPoint('2026-03-31', 44),
          hrvPoint('bad-date', 99),
          hrvPoint('2026-03-29', Number.POSITIVE_INFINITY),
          hrvPoint('2026-03-30', 40),
        ];
      }
      if (type === 'daily-resting-heart-rate') return [rhrPoint('2026-03-31', 60)];
      return [];
    });

    const { body } = await callAnalytics('mode=hrv_trend&startDate=2026-03-29&endDate=2026-03-31');

    expect(body.dailyHrv.map((row: any) => row.date)).toEqual(['2026-03-30', '2026-03-31']);
    expect(body.hrv.avg).toBe(42);
    expect(body.coverage.hrv).toMatchObject({ measuredDays: 2, invalidRows: 2, state: 'partial' });
    expect(Number.isFinite(body.hrv.avg)).toBe(true);
  });

  it('keeps one-channel failure explicit, returns no readiness, then recovers without cache poisoning', async () => {
    let hrvFails = true;
    mocks.listAll.mockImplementation(async (type: string) => {
      if (type === 'daily-heart-rate-variability') {
        if (hrvFails) throw new GhError('synthetic hrv outage', 503);
        return [hrvPoint('2026-03-31', 55)];
      }
      if (type === 'daily-resting-heart-rate') return [rhrPoint('2026-03-31', 58)];
      return [];
    });

    const first = await callAnalytics('mode=hrv_trend&startDate=2026-03-31&endDate=2026-03-31');
    expect(first.status).toBe(200);
    expect(first.body.hrv.avg).toBeNull();
    expect(first.body.coverage.hrv.state).toBe('error');
    expect(first.body.readiness).toBeNull();

    hrvFails = false;
    const second = await callAnalytics('mode=hrv_trend&startDate=2026-03-31&endDate=2026-03-31');
    expect(second.status).toBe(200);
    expect(second.body.hrv.avg).toBe(55);
    expect(second.body.coverage.hrv.state).toBe('measured');
    expect(second.body.readiness).not.toBeNull();
  });

  it('returns 502 when every channel fails', async () => {
    mocks.listAll.mockRejectedValue(new GhError('synthetic total outage', 503));
    const { status } = await callAnalytics('mode=hrv_trend&startDate=2026-03-31&endDate=2026-03-31');
    expect(status).toBe(502);
  });
});

describe('/api/analytics temperature correctness', () => {
  beforeEach(() => {
    apiCache.clear();
    vi.clearAllMocks();
    mockCompareDefaults();
  });

  it('uses bounded all-pages reads and exposes one failed channel without false empty success', async () => {
    mocks.listAll.mockImplementation(async (type: string) => {
      if (type === 'core-body-temperature') throw new GhError('synthetic core temperature outage', 503);
      if (type === 'daily-sleep-temperature-derivations') return [{ synthetic: true }];
      return [];
    });

    const { status, body } = await callAnalytics('mode=temperature&startDate=2026-03-01&endDate=2026-03-31');

    expect(status).toBe(200);
    expect(mocks.listAll).toHaveBeenCalledWith('core-body-temperature', expect.any(String), 1000);
    expect(mocks.listAll).toHaveBeenCalledWith('daily-sleep-temperature-derivations', expect.any(String), 100);
    expect(body.coverage.coreBodyTemperature.state).toBe('error');
    expect(body.coverage.sleepTemperature.state).toBe('measured');
  });
});
