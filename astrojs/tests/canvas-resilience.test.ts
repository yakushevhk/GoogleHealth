import { afterEach, describe, expect, it, vi } from 'vitest';
import { devices, freshness, history, parseQualifiedInstant, summary, timeText } from '../src/lib/canvas/core';
import { fetchJson } from '../src/lib/ui';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('browser fetch resilience', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('rejects malformed JSON visibly and does not cache the failure', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1;
      return new Response('not-json', { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    const url = `/api/test-invalid-json-${Math.random()}`;
    await expect(fetchJson(url)).rejects.toThrow('Invalid JSON response');
    await expect(fetchJson(url)).rejects.toThrow('Invalid JSON response');
    expect(calls).toBe(2);
  });

  it('rejects structurally invalid successful JSON instead of treating it as empty data', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(null)));
    await expect(fetchJson(`/api/test-null-${Math.random()}`)).rejects.toThrow('Invalid structured response');
  });

  it('shares one in-flight request across concurrent callers', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => {
      calls += 1;
      setTimeout(() => resolve(jsonResponse({ ok: true })), 5);
    })));
    const url = `/api/test-concurrent-${Math.random()}`;
    const [a, b] = await Promise.all([fetchJson<{ ok: boolean }>(url), fetchJson<{ ok: boolean }>(url)]);
    expect(a).toEqual({ ok: true });
    expect(b).toEqual({ ok: true });
    expect(calls).toBe(1);
  });

  it('evicts expired cache entries and fetches fresh data after the TTL', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-02T12:00:00Z'));
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1;
      return jsonResponse({ calls });
    }));
    const url = `/api/test-ttl-${Math.random()}`;
    await expect(fetchJson<{ calls: number }>(url)).resolves.toEqual({ calls: 1 });
    await expect(fetchJson<{ calls: number }>(url)).resolves.toEqual({ calls: 1 });
    vi.advanceTimersByTime(6_001);
    await expect(fetchJson<{ calls: number }>(url)).resolves.toEqual({ calls: 2 });
    expect(calls).toBe(2);
  });

  it('bounds the memoized GET cache instead of retaining entries indefinitely', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1;
      return jsonResponse({ ok: calls });
    }));
    const prefix = `/api/test-bound-${Math.random()}`;
    for (let index = 0; index < 101; index += 1) {
      await fetchJson(`${prefix}-${index}`);
    }
    const before = calls;
    await fetchJson(`${prefix}-0`);
    expect(calls).toBe(before + 1);
  });

  it('does not cache malformed history payloads, so a fresh retry can succeed', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1;
      return calls === 1
        ? jsonResponse({})
        : jsonResponse({ type: 'steps', days: 7, startDate: '2025-12-28', endDate: '2026-01-03', points: [{ date: '2026-01-03', sum: 0 }] });
    }));
    await expect(history('steps', 7, '2026-01-03')).rejects.toThrow('Invalid structured history response');
    await expect(history('steps', 7, '2026-01-03')).resolves.toMatchObject({ points: [{ date: '2026-01-03', sum: 0 }] });
    expect(calls).toBe(2);
  });

  it('evicts a previously cached invalid object when a validated wrapper reads it', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1;
      return calls === 1
        ? jsonResponse({})
        : jsonResponse({ type: 'steps', days: 7, startDate: '2025-12-29', endDate: '2026-01-04', points: [{ date: '2026-01-04', sum: 0 }] });
    }));
    const url = '/api/history?type=steps&days=7&date=2026-01-04';
    await expect(fetchJson(url)).resolves.toEqual({});
    await expect(history('steps', 7, '2026-01-04')).resolves.toMatchObject({ points: [{ date: '2026-01-04', sum: 0 }] });
    expect(calls).toBe(2);
  });

  it('rejects a summary whose civil date does not match the selected day', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ date: '2026-01-01', steps: { countSum: '999999' } })));
    await expect(summary('2026-01-02')).rejects.toThrow('does not match selected date');
  });

  it('fails malformed wrapper shapes instead of converting them to successful empty states', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/devices')) return jsonResponse({});
      if (url.includes('/api/history')) return jsonResponse({});
      if (url.includes('/api/summary')) return jsonResponse({});
      return jsonResponse({});
    }));
    await expect(devices()).rejects.toThrow('Invalid structured devices response');
    await expect(history('steps', 7, '2026-01-02')).rejects.toThrow('Invalid structured history response');
    await expect(summary('2026-01-02')).rejects.toThrow('Invalid structured summary response');
  });
});

describe('qualified freshness and time rendering', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('rejects timezone-less sync timestamps explicitly and does not call future syncs just-now', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-02T12:00:00Z'));
    expect(freshness({ lastSyncTime: '2026-01-02T11:00:00Z' })).toBe('synced 1 h ago');
    expect(freshness({ lastSyncTime: '2026-01-02T11:00:00' })).toContain('unknown or missing timezone');
    expect(freshness({ lastSyncTime: '2026-01-02T12:05:00Z' })).toBe('sync time is in the future');
    expect(freshness({ lastSyncTime: '2026-01-02T12:00:10Z' })).toBe('sync time is in the future');
    expect(freshness({ lastSyncTime: '2026-01-01T10:00:00Z' })).toContain('stale');
  });

  it('accepts only valid explicit UTC offsets and rejects malformed calendar instants', () => {
    expect(parseQualifiedInstant('2026-01-02T08:30:00+02:00')).toBe(Date.parse('2026-01-02T06:30:00Z'));
    expect(parseQualifiedInstant('2026-01-02T08:30:00-07:00')).toBe(Date.parse('2026-01-02T15:30:00Z'));
    expect(parseQualifiedInstant('2026-02-30T08:30:00Z')).toBeNull();
    expect(parseQualifiedInstant('2026-01-02T08:30:00+25:00')).toBeNull();
    expect(parseQualifiedInstant('2026-01-02T08:30:00')).toBeNull();
  });

  it('uses qualified instants for exact time labels', () => {
    expect(timeText('2026-01-02T08:30:00Z')).not.toBe('—');
    expect(timeText('2026-01-02T08:30:00')).toContain('unknown or missing timezone');
    expect(timeText('2026-01-02')).toContain('unknown or missing timezone');
  });
});
