/**
 * GET /api/list?type=sleep&date=YYYY-MM-DD&pageSize=100
 * Raw data points for one day or a flexible range (days/weeks/startDate/endDate/preset).
 */
import type { APIRoute } from 'astro';
import { json, jsonError } from '@lib/api-utils';
import { apiCache, CACHE_PREFIXES } from '@lib/cache';
import { parseFlexibleRange } from '@lib/date-range';
import { buildListRangeFilter } from '@lib/filters';
import { ghList } from '@lib/gh-client';
import { LISTABLE_TYPES, dataSourceFamilyError } from '@lib/gh-types';

/** API page size limit for session types. */
const SESSION_LIMIT: Record<string, number> = { exercise: 25, sleep: 25 };

export const GET: APIRoute = async ({ request }) => {
  const url = new URL(request.url);
  const type = url.searchParams.get('type') ?? '';
  const parsed = parseFlexibleRange(url.searchParams, { defaultDays: 1, maxDays: 180 });
  if (!parsed.range) return json({ error: parsed.error }, 400);
  const range = parsed.range;

  if (!LISTABLE_TYPES.includes(type)) {
    return json(
      { error: `Type ${type} does not support list (use rollUp)` },
      400,
    );
  }

  const requested = Number(url.searchParams.get('pageSize') ?? '100');
  const cap = SESSION_LIMIT[type] ?? 10000;
  const pageSize = Math.min(Math.max(requested || 100, 1), cap);
  const pageToken = url.searchParams.get('pageToken') ?? undefined;
  const dataSourceFamily = url.searchParams.get('dataSourceFamily') ?? undefined;
  if (dataSourceFamily) {
    const familyError = dataSourceFamilyError(dataSourceFamily, type, 'list');
    if (familyError) return json({ error: familyError }, 400);
  }

  try {
    const cacheKey = pageToken
      ? `${CACHE_PREFIXES.list}${type}:${range.startDate}:${range.endExclusive}:${pageSize}:${pageToken}:${dataSourceFamily ?? ''}`
      : `${CACHE_PREFIXES.list}${type}:${range.startDate}:${range.endExclusive}:${pageSize}:${dataSourceFamily ?? ''}`;
    const filter = buildListRangeFilter(type, range.startDate, range.endExclusive);
    const data = await apiCache.orFetch(
      cacheKey,
      () => ghList(type, { filter, pageSize, pageToken, dataSourceFamily }),
    );
    return json({ ...data, startDate: range.startDate, endDate: range.endDate, days: range.days });
  } catch (e) {
    return jsonError(e);
  }
};
