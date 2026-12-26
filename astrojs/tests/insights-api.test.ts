import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiCache } from '@lib/cache';
import { GhError } from '@lib/gh-client';

const mocks = vi.hoisted(() => ({
  rollup: vi.fn(),
  listAll: vi.fn(),
}));

vi.mock('@lib/rollup', () => ({
  ghDailyRollUpRange: mocks.rollup,
}));

vi.mock('@lib/gh-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@lib/gh-client')>();
  return {
    ...actual,
    ghListAll: mocks.listAll,
  };
});

import { GET as insightsGET } from '../src/pages/api/insights';

function civil(date: string): { year: number; month: number; day: number } {
  const [year, month, day] = date.split('-').map(Number);
  return { year, month, day };
}

async function callInsights(query = 'startDate=2026-03-02&endDate=2026-03-31'): Promise<{ status: number; body: any }> {
  const response = await insightsGET({
    request: new Request(`http://localhost/api/insights?${query}`),
  } as Parameters<typeof insightsGET>[0]);
  return { status: response.status, body: await response.json() };
}

const dailyPoint = (type: 'hrv' | 'rhr', date: string, value: number, extra: Record<string, unknown> = {}): Record<string, unknown> => {
  if (type === 'hrv') {
    return {
      dailyHeartRateVariability: { date, averageHeartRateVariabilityMilliseconds: value },
      ...extra,
    };
  }
  return {
    dailyRestingHeartRate: { date, beatsPerMinute: value },
    ...extra,
  };
};

const rollupPoint = (date: string, field: string, value: unknown): Record<string, unknown> => ({
  civilStartTime: { date: civil(date) },
  [field]: value,
});

describe('/api/insights canonical correctness', () => {
  beforeEach(() => {
    apiCache.clear();
    vi.clearAllMocks();
    mocks.rollup.mockResolvedValue([]);
    mocks.listAll.mockResolvedValue([]);
  });

  it('reads documented typed-envelope dates, sorts shuffled input, and honors newest revisions', async () => {
    mocks.listAll.mockImplementation(async (type: string) => {
      if (type === 'daily-heart-rate-variability') {
        return [
          dailyPoint('hrv', '2026-03-31', 90, { recordName: 'hrv-rev', updateTime: '2026-03-31T08:00:00Z' }),
          dailyPoint('hrv', '2026-03-29', 60),
          dailyPoint('hrv', '2026-03-31', 30, { recordName: 'hrv-rev', updateTime: '2026-03-31T09:00:00Z' }),
          dailyPoint('hrv', '2026-03-30', 60),
        ];
      }
      if (type === 'daily-resting-heart-rate') return [];
      return [];
    });

    const { status, body } = await callInsights('startDate=2026-03-29&endDate=2026-03-31');

    expect(status).toBe(200);
    expect(body.coverage.hrv).toMatchObject({ expectedDays: 3, measuredDays: 3, state: 'measured', revisedRows: 1 });
    expect(body.insights.map((insight: any) => insight.key)).toContain('hrv_low');
    const hrvInsight = body.insights.find((insight: any) => insight.key === 'hrv_low');
    expect(hrvInsight.meta.last).toBe(30);
  });

  it('uses calendar-sorted first/last weight measurements rather than response order', async () => {
    mocks.rollup.mockImplementation(async (type: string) => {
      if (type !== 'weight') return [];
      return [
        rollupPoint('2026-03-31', 'weight', { weightGramsAvg: 78000 }),
        rollupPoint('2026-03-29', 'weight', { weightGramsAvg: 80000 }),
      ];
    });

    const { body } = await callInsights('startDate=2026-03-29&endDate=2026-03-31');
    const weight = body.insights.find((insight: any) => insight.key.startsWith('weight_'));

    expect(weight.key).toBe('weight_down');
    expect(weight.meta.diff).toBeCloseTo(-2, 5);
    expect(body.coverage.weight).toMatchObject({ measuredDays: 2, missingDays: 1, state: 'partial' });
  });

  it('exposes sparse successful coverage and preserves measured zero sleep without inventing bedtime', async () => {
    mocks.listAll.mockImplementation(async (type: string) => {
      if (type !== 'sleep') return [];
      return [
        {
          sleep: {
            interval: {
              startTime: '2026-03-30T23:00:00Z',
              endTime: '2026-03-31T23:00:00Z',
              startUtcOffset: 'PT0S',
              endUtcOffset: 'PT0S',
            },
            summary: { minutesAsleep: 0 },
          },
        },
      ];
    });

    const { body } = await callInsights('startDate=2026-03-29&endDate=2026-03-31');

    expect(body.coverage.sleep).toMatchObject({ expectedDays: 3, measuredDays: 1, missingDays: 2, state: 'partial' });
    expect(body.coverage.sleep.bedtimeNights).toBe(0);
    expect(body.insights.some((insight: any) => insight.key === 'bedtime_stable')).toBe(false);
  });

  it('does not cache a partial failed-source payload as success after recovery', async () => {
    let hrvFails = true;
    mocks.listAll.mockImplementation(async (type: string) => {
      if (type === 'daily-heart-rate-variability') {
        if (hrvFails) throw new GhError('synthetic hrv outage', 503);
        return [dailyPoint('hrv', '2026-03-31', 55)];
      }
      return [];
    });

    const first = await callInsights('startDate=2026-03-31&endDate=2026-03-31');
    expect(first.status).toBe(200);
    expect(first.body.coverage.hrv.state).toBe('error');

    hrvFails = false;
    const second = await callInsights('startDate=2026-03-31&endDate=2026-03-31');
    expect(second.status).toBe(200);
    expect(second.body.coverage.hrv.state).toBe('measured');
    expect(mocks.listAll.mock.calls.filter(([type]) => type === 'daily-heart-rate-variability')).toHaveLength(2);
  });

  it('returns 502 only when every source fails', async () => {
    mocks.listAll.mockRejectedValue(new GhError('synthetic total outage', 503));
    mocks.rollup.mockRejectedValue(new GhError('synthetic total outage', 503));
    const { status } = await callInsights('startDate=2026-03-31&endDate=2026-03-31');
    expect(status).toBe(502);
  });
});
