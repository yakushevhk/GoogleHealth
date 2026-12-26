import { describe, expect, it, vi } from 'vitest';
import { GhError, ghBase, assertResourceName, assertSegment, ghBaseForType, ghListAll } from '@lib/gh-client';

describe('GhError', () => {
  it('has status and message properties', () => {
    const err = new GhError('quota exceeded', 429);
    expect(err.message).toBe('quota exceeded');
    expect(err.status).toBe(429);
  });

  it('is an instance of Error', () => {
    const err = new GhError('fail', 500);
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(GhError);
  });

  it('has name "GhError"', () => {
    const err = new GhError('test');
    expect(err.name).toBe('GhError');
  });

  it('defaults status to 502', () => {
    const err = new GhError('upstream problem');
    expect(err.status).toBe(502);
  });

  it('preserves stack trace', () => {
    const err = new GhError('with stack', 500);
    expect(err.stack).toBeDefined();
    expect(err.stack).toContain('with stack');
  });
});

describe('ghBase', () => {
  it('points to Google Health v4 API', () => {
    expect(ghBase()).toBe('https://health.googleapis.com/v4/users/me');
  });
});

describe('ghBaseForType', () => {
  it('routes stable types to v4 and beta-only types to v4beta', () => {
    expect(ghBaseForType('steps')).toBe('https://health.googleapis.com/v4/users/me');
    expect(ghBaseForType('speed')).toBe('https://health.googleapis.com/v4beta/users/me');
    expect(ghBaseForType('mindfulness-session')).toBe('https://health.googleapis.com/v4beta/users/me');
  });
});

describe('path safety — assertSegment / assertResourceName', () => {
  // dataType/dataPointId are interpolated into the Google API URL path: without
  // these checks, %2F and dot-segments can redirect requests to adjacent paths (../profile).
  it('assertSegment accepts safe IDs', () => {
    expect(() => assertSegment('12345', 'id')).not.toThrow();
    expect(() => assertSegment('abc-DEF_9', 'id')).not.toThrow();
  });

  it('assertSegment rejects traversal and slashes (GhError 400)', () => {
    for (const bad of ['..', '../profile', 'a/b', 'a%2Fb', '', 'a b', 'x:y']) {
      try {
        assertSegment(bad, 'id');
        expect.unreachable();
      } catch (e) {
        expect(e).toBeInstanceOf(GhError);
        expect((e as GhError).status).toBe(400);
      }
    }
  });

  it('assertResourceName accepts the "me" alias and a real numeric user id', () => {
    // Regression: Google's list responses return users/<numeric-id>/...,
    // not users/me/... — the regex must accept both forms, otherwise bulk-delete
    // with names from /api/list fails with 400.
    expect(() =>
      assertResourceName('users/me/dataTypes/weight/dataPoints/123'),
    ).not.toThrow();
    expect(() =>
      assertResourceName('users/123456789/dataTypes/weight/dataPoints/12345'),
    ).not.toThrow();
  });

  it('assertResourceName rejects path forgery (GhError 400)', () => {
    const bad = [
      'users/me/dataTypes/weight/dataPoints/../../../profile',
      'users/me/dataTypes/weight/dataPoints:batchDelete',
      'users/../dataTypes/weight/dataPoints/1',
      'users/abc/dataTypes/weight/dataPoints/1', // user — me or numeric only
      'users/me/dataTypes/../profile/dataPoints/1',
      'users/me/dataTypes/weight/dataPoints/',
      'not-a-name',
    ];
    for (const name of bad) {
      try {
        assertResourceName(name);
        expect.unreachable();
      } catch (e) {
        expect(e).toBeInstanceOf(GhError);
        expect((e as GhError).status).toBe(400);
      }
    }
  });
});


describe('bounded pagination completeness', () => {
  it('ghListAll fails explicitly instead of silently dropping rows after the page cap', async () => {
    process.env.GOOGLE_CLIENT_ID = 'test-id';
    process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
    process.env.GOOGLE_REFRESH_TOKEN = 'test-refresh';
    let listRequests = 0;
    const fetchMock = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.startsWith('https://oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'test-token', expires_in: 3600 }), { status: 200 });
      }
      listRequests += 1;
      return new Response(JSON.stringify({ dataPoints: [], nextPageToken: `page-${listRequests}` }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(ghListAll('steps', null, 1000)).rejects.toMatchObject({
        name: 'GhError',
        status: 413,
      });
      expect(listRequests).toBe(100);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('ghRollUpAll', () => {
  it('iterates all rollUp pages via nextPageToken and passes pageSize', async () => {
    process.env.GOOGLE_CLIENT_ID = 'test-id';
    process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
    process.env.GOOGLE_REFRESH_TOKEN = 'test-refresh';

    const rollupBodies: Record<string, unknown>[] = [];
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.startsWith('https://oauth2.googleapis.com/token')) {
        return new Response(
          JSON.stringify({ access_token: 'test-token', expires_in: 3600 }),
          { status: 200 },
        );
      }
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      rollupBodies.push(body);
      if (body.pageToken === 'page-2') {
        return new Response(
          JSON.stringify({
            rollupDataPoints: [{ startTime: '2026-07-28T00:01:00Z', heartRate: { beatsPerMinuteAvg: 70 } }],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          rollupDataPoints: [{ startTime: '2026-07-28T00:00:00Z', heartRate: { beatsPerMinuteAvg: 80 } }],
          nextPageToken: 'page-2',
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      const { ghRollUpAll } = await import('@lib/gh-client');
      const pts = await ghRollUpAll('heart-rate', {
        startTime: '2026-07-28T00:00:00Z',
        endTime: '2026-07-29T00:00:00Z',
        windowSize: '60s',
      });

      // both pages collected, order preserved
      expect(pts).toHaveLength(2);
      expect(pts[0].startTime).toBe('2026-07-28T00:00:00Z');
      expect(pts[1].startTime).toBe('2026-07-28T00:01:00Z');

      // pageSize=1000 in both requests, pageToken in the second
      expect(rollupBodies).toHaveLength(2);
      expect(rollupBodies[0].pageSize).toBe(1000);
      expect(rollupBodies[0].pageToken).toBeUndefined();
      expect(rollupBodies[1].pageToken).toBe('page-2');
      expect(rollupBodies[1].windowSize).toBe('60s');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('mutation retry policy', () => {
  it('retries idempotent patch/delete operations but never blind-retries create', async () => {
    process.env.GOOGLE_CLIENT_ID = 'test-id';
    process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
    process.env.GOOGLE_REFRESH_TOKEN = 'test-refresh';

    const patchUrls: string[] = [];
    const createUrls: string[] = [];
    let patchAttempts = 0;
    const fetchMock = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.startsWith('https://oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'retry-token', expires_in: 3600 }), { status: 200 });
      }
      if (u.includes('/dataPoints/point-1') && u.includes('/dataTypes/weight/')) {
        patchUrls.push(u);
        patchAttempts += 1;
        return new Response(JSON.stringify(patchAttempts === 1 ? { error: { message: 'temporary' } } : { ok: true }), {
          status: patchAttempts === 1 ? 500 : 200,
        });
      }
      if (u.endsWith('/dataTypes/weight/dataPoints')) {
        createUrls.push(u);
        return new Response(JSON.stringify({ error: { message: 'temporary' } }), { status: 500 });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      const { ghPatch, ghCreate } = await import('@lib/gh-client');
      await expect(ghPatch('weight', 'point-1', { weight: {} })).resolves.toEqual({ ok: true });
      expect(patchUrls).toHaveLength(2);

      await expect(ghCreate('weight', { weight: {} })).rejects.toThrow('temporary');
      expect(createUrls).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
