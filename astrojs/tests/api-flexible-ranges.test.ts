/**
 * API-level contract tests for flexible ranges. Google transport is mocked:
 * these tests verify validation ordering, inclusive/exclusive date conversion,
 * filter construction, and transparent 14-day rollup chunking without network.
 */
import type { APIContext, APIRoute } from 'astro';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  ghDailyRollUp: vi.fn(),
  ghListAll: vi.fn(),
  ghList: vi.fn(),
}));
const { ghDailyRollUp, ghListAll, ghList } = mocks;

vi.mock('@lib/gh-client', () => ({
  ghDailyRollUp: mocks.ghDailyRollUp,
  ghListAll: mocks.ghListAll,
  ghList: mocks.ghList,
  ghReconcile: vi.fn(),
  GhError: class GhError extends Error {
    status: number;
    constructor(message: string, status = 500) {
      super(message);
      this.status = status;
    }
  },
}));

import { GET as historyGET } from '../src/pages/api/history';
import { GET as samplesGET } from '../src/pages/api/samples';
import { GET as listGET } from '../src/pages/api/list';

const req = (path: string) => new Request(`http://localhost${path}`);
// Astro APIRoute contexts contain many server-only properties irrelevant here.
const call = async (handler: APIRoute, path: string) =>
  handler({ request: req(path) } as APIContext);

beforeEach(() => {
  ghDailyRollUp.mockReset().mockResolvedValue({ rollupDataPoints: [] });
  ghListAll.mockReset().mockResolvedValue([]);
  ghList.mockReset().mockResolvedValue({ dataPoints: [] });
});

describe('flexible range API validation', () => {
  it('rejects oversized history ranges before touching Google', async () => {
    const res = await call(historyGET, '/api/history?type=steps&days=181');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'date range must be at most 180 days' });
    expect(ghDailyRollUp).not.toHaveBeenCalled();
    expect(ghListAll).not.toHaveBeenCalled();
  });

  it('rejects reversed and impossible ranges before touching Google', async () => {
    for (const path of [
      '/api/history?type=steps&startDate=2026-07-20&endDate=2026-07-01',
      '/api/samples?type=weight&startDate=2026-02-30&endDate=2026-03-01',
      '/api/list?type=sleep&days=abc',
    ]) {
      const handler = path.includes('samples') ? samplesGET : path.includes('list') ? listGET : historyGET;
      const res = await call(handler, path);
      expect(res.status).toBe(400);
    }
    expect(ghDailyRollUp).not.toHaveBeenCalled();
    expect(ghListAll).not.toHaveBeenCalled();
    expect(ghList).not.toHaveBeenCalled();
  });
});

describe('flexible range API behavior', () => {
  it('history weeks=N becomes an inclusive trailing N*7-day range', async () => {
    const res = await call(historyGET, '/api/history?type=steps&weeks=2&date=2026-07-22');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ startDate: '2026-07-09', endDate: '2026-07-22', days: 14 });
    expect(ghDailyRollUp).toHaveBeenCalledWith('steps', {
      startDate: '2026-07-09',
      endDate: '2026-07-23',
      windowSizeDays: 1,
    });
  });

  it('heart-rate ranges over 14 days are transparently chunked', async () => {
    const res = await call(historyGET, '/api/history?type=heart-rate&startDate=2026-07-01&endDate=2026-07-20');
    expect(res.status).toBe(200);
    expect(ghDailyRollUp).toHaveBeenCalledTimes(2);
    expect(ghDailyRollUp).toHaveBeenNthCalledWith(1, 'heart-rate', {
      startDate: '2026-07-01', endDate: '2026-07-15', windowSizeDays: 1,
    });
    expect(ghDailyRollUp).toHaveBeenNthCalledWith(2, 'heart-rate', {
      startDate: '2026-07-15', endDate: '2026-07-21', windowSizeDays: 1,
    });
  });


  it('preserves exact provenance and revision fields in rollup history responses', async () => {
    ghDailyRollUp.mockResolvedValue({
      rollupDataPoints: [{
        civilStartTime: '2026-07-21T00:00:00Z',
        startTime: '2026-07-21T00:00:00Z',
        endTime: '2026-07-22T00:00:00Z',
        steps: { countSum: '700' },
        name: 'users/me/dataTypes/steps/dataPoints/steps-a',
        dataSource: { name: 'watch-a', displayName: 'Watch A' },
        createTime: '2026-07-21T08:00:00Z',
        updateTime: '2026-07-21T09:00:00Z',
      }],
    });
    const res = await call(historyGET, '/api/history?type=steps&days=2&date=2026-07-21');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.points[0]).toMatchObject({
      sum: 700,
      recordName: 'users/me/dataTypes/steps/dataPoints/steps-a',
      dataSource: { name: 'watch-a', displayName: 'Watch A' },
      createTime: '2026-07-21T08:00:00Z',
      updateTime: '2026-07-21T09:00:00Z',
      start: '2026-07-21T00:00:00Z',
      end: '2026-07-22T00:00:00Z',
    });
  });

  it('preserves exact provenance and revision fields in session history responses', async () => {
    ghListAll.mockResolvedValue([{
      name: 'users/me/dataTypes/sleep/dataPoints/sleep-a',
      dataSource: { name: 'watch-a', displayName: 'Watch A' },
      createTime: '2026-07-21T08:00:00Z',
      updateTime: '2026-07-21T09:00:00Z',
      sleep: {
        interval: {
          startTime: '2026-07-20T23:00:00Z',
          endTime: '2026-07-21T07:00:00Z',
          startUtcOffset: '0s',
          endUtcOffset: '0s',
        },
        summary: { minutesAsleep: '420' },
      },
    }]);
    const res = await call(historyGET, '/api/history?type=sleep&days=2&date=2026-07-21');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.sessions[0]).toMatchObject({
      date: '2026-07-21',
      asleepMinutes: 420,
      recordName: 'users/me/dataTypes/sleep/dataPoints/sleep-a',
      dataSource: { name: 'watch-a', displayName: 'Watch A' },
      createTime: '2026-07-21T08:00:00Z',
      updateTime: '2026-07-21T09:00:00Z',
    });
  });

  it('ordinary rollup types are chunked at the upstream 90-day limit', async () => {
    const res = await call(historyGET, '/api/history?type=steps&weeks=14&date=2026-07-22');
    expect(res.status).toBe(200);
    expect(ghDailyRollUp).toHaveBeenCalledTimes(2);
    expect(ghDailyRollUp).toHaveBeenNthCalledWith(1, 'steps', expect.objectContaining({
      startDate: '2026-04-16', endDate: '2026-07-15',
    }));
    expect(ghDailyRollUp).toHaveBeenNthCalledWith(2, 'steps', expect.objectContaining({
      startDate: '2026-07-15', endDate: '2026-07-23',
    }));
  });

  it('physical sample types accept multi-day ranges', async () => {
    const res = await call(samplesGET, '/api/samples?type=weight&startDate=2026-07-01&endDate=2026-07-07');
    expect(res.status).toBe(200);
    expect(ghListAll).toHaveBeenCalledWith(
      'weight',
      'weight.sample_time.physical_time >= "2026-07-01T00:00:00Z" AND weight.sample_time.physical_time < "2026-07-08T00:00:00Z"',
      1000,
    );
  });

  it('list accepts explicit ranges and returns range metadata', async () => {
    const res = await call(listGET, '/api/list?type=sleep&startDate=2026-07-01&endDate=2026-07-07');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ startDate: '2026-07-01', endDate: '2026-07-07', days: 7 });
    expect(ghList).toHaveBeenCalledWith('sleep', expect.objectContaining({
      filter: 'sleep.interval.civil_end_time >= "2026-07-01" AND sleep.interval.civil_end_time < "2026-07-08"',
    }));
  });
});
