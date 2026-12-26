/**
 * GET /api/insights?days=30 (or weeks/startDate/endDate/preset)
 *
 * Runs the pure `insights` rules over canonical dashboard coverage. Source
 * failure, successful empty input, sparse coverage, invalid rows, conflicts and
 * explicit zero remain distinct in typed coverage metadata; partial failed
 * sources are not cached as recovered data.
 */
import type { APIRoute } from 'astro';
import { json, jsonError } from '@lib/http';
import { makeRequestMeta } from '@lib/request-meta';
import { apiCache, CACHE_PREFIXES } from '@lib/cache';
import { parseFlexibleRange } from '@lib/date-range';
import { buildRangeFilter, nextDay } from '@lib/filters';
import { ghListAll, GhError } from '@lib/gh-client';
import { ghDailyRollUpRange } from '@lib/rollup';
import { collectInsights, type Insight } from '@lib/insights';
import { canonicalSleepSeries } from '@lib/canonical-sleep';
import {
  failedSeries,
  finiteNonNegative,
  normalizeDatedRecords,
  normalizeRollupAggregate,
  strictCivilDate,
  type DerivedCoverage,
  type NormalizedDerivedSeries,
} from '@lib/derived-correctness';
import { provenanceFields } from '@lib/provenance';

interface Series {
  date: string;
  avg?: number;
  sum?: number;
}
interface SleepRow {
  date: string;
  asleepMinutes: number | null;
  /** bedtime in fractional hours (0–24) for consistency analysis. */
  bedHours: number | null;
}
interface SeriesResult {
  rows: Series[];
  coverage: DerivedCoverage;
  measuredCount: number;
}
interface SleepResult {
  rows: SleepRow[];
  bedHours: number[];
  coverage: DerivedCoverage & { bedtimeNights: number };
}
interface InsightsPayload {
  days: number;
  startDate: string;
  endDate: string;
  insights: Insight[];
  coverage: Record<string, DerivedCoverage | (DerivedCoverage & { bedtimeNights: number })>;
  unavailableSources: string[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : null;
}

function seriesResult(summary: NormalizedDerivedSeries, key: 'avg' | 'sum', transform: (value: number) => number = (value) => value): SeriesResult {
  return {
    rows: summary.rows.map((row) => ({
      date: row.date,
      ...(row.value === null ? {} : { [key]: transform(row.value) }),
    })),
    coverage: summary.coverage,
    measuredCount: summary.measuredCount,
  };
}

function orFailedSeries(result: SeriesResult | null, days: number): SeriesResult {
  if (result !== null) return result;
  const failed = failedSeries(days);
  return {
    rows: failed.rows.map((row) => ({ date: row.date })),
    coverage: failed.coverage,
    measuredCount: 0,
  };
}

function orFailedSleep(result: SleepResult | null, days: number): SleepResult {
  if (result !== null) return result;
  return {
    rows: [],
    bedHours: [],
    coverage: { ...failedSeries(days).coverage, bedtimeNights: 0 },
  };
}

export const GET: APIRoute = async ({ request }) => {
  const meta = makeRequestMeta();
  const url = new URL(request.url);
  const parsed = parseFlexibleRange(url.searchParams, { defaultDays: 30, maxDays: 180 });
  if (!parsed.range) return json({ error: parsed.error }, 400);
  const range = parsed.range;
  const days = range.days;
  const endDate = range.endDate;
  const startDate = range.startDate;

  try {
    const payload = await apiCache.orFetch(
      `${CACHE_PREFIXES.analytics}insights:${startDate}:${endDate}`,
      async (): Promise<InsightsPayload> => {
        const endEx = nextDay(endDate);

        // Daily typed series (daily-*) via bounded pagination. The documented
        // date is the typed envelope date; the outer point date is only a
        // compatibility fallback. Both forms are strict real calendar dates.
        const dailySeries = async (type: string): Promise<SeriesResult> => {
          const rows = await ghListAll(type, buildRangeFilter(type, startDate, endEx), 1000);
          const field = type.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          const flattened = rows.map((p) => {
            const record = asRecord(p) ?? {};
            const envelope = asRecord(record[field]) ?? {};
            const date = strictCivilDate(envelope.date) ?? strictCivilDate(record.date) ?? '';
            const rawValue = envelope.beatsPerMinute ?? envelope.averageHeartRateVariabilityMilliseconds;
            return {
              date,
              avg: finiteNonNegative(rawValue) ?? Number.NaN,
              ...provenanceFields(record),
            };
          });
          return seriesResult(normalizeDatedRecords(flattened, 'average', days, endDate), 'avg');
        };

        // Steps + weight via dailyRollUp (1-day windows) — dates in civilStartTime.
        const rollupSeries = async (
          type: string,
          path: readonly string[],
          key: 'avg' | 'sum',
          transform: (value: number) => number = (value) => value,
        ): Promise<SeriesResult> => {
          const rollupPoints = await ghDailyRollUpRange(type, startDate, endEx);
          return seriesResult(
            normalizeRollupAggregate(rollupPoints, path, key === 'sum' ? 'total' : 'average', days, endDate),
            key,
            transform,
          );
        };

        const sleepRows = async (): Promise<SleepResult> => {
          const points = await ghListAll(
            'sleep',
            buildRangeFilter('sleep', startDate, endEx),
            25,
          );
          const canonical = canonicalSleepSeries(points, days, endDate);
          const hasIssues = canonical.coverage.missingDays > 0 || canonical.coverage.conflictDays > 0 || canonical.coverage.invalidSessions > 0 || canonical.coverage.partialDays > 0 || canonical.coverage.unknownTimezoneSessions > 0;
          const partial = canonical.coverage.measuredDays > 0 && hasIssues;
          return {
            rows: canonical.rows.map((row) => ({
              date: row.date,
              asleepMinutes: row.asleepMinutes,
              bedHours: row.bedHour,
            })),
            bedHours: canonical.bedHours,
            coverage: {
              state: partial
                ? 'partial'
                : canonical.coverage.measuredDays > 0
                  ? 'measured'
                  : canonical.coverage.conflictDays > 0
                    ? 'conflict'
                    : canonical.coverage.invalidSessions > 0
                      ? 'invalid'
                      : 'empty',
              sourceAvailable: true,
              ...(canonical.coverage.sources.length ? { sources: canonical.coverage.sources } : {}),
              expectedDays: canonical.coverage.expectedDays,
              measuredDays: canonical.coverage.measuredDays,
              missingDays: canonical.coverage.missingDays,
              conflictDays: canonical.coverage.conflictDays,
              invalidRows: canonical.coverage.invalidSessions,
              duplicateRows: canonical.coverage.duplicateSessions,
              revisedRows: canonical.coverage.revisedSessions,
              outsideRows: 0,
              partial,
              bedtimeNights: canonical.coverage.bedtimeNights,
            },
          };
        };

        // Per-series failures stay explicit. TOTAL upstream failure (dead token /
        // network) surfaces as a 502 instead of being masked as empty 200.
        const errors: unknown[] = [];
        const sink = (e: unknown): null => {
          errors.push(e);
          return null;
        };
        const FETCH_COUNT = 5; // hrv, rhr, steps, sleep, weight
        const [hrvRaw, rhrRaw, stepsRaw, sleepRaw, weightRaw] = await Promise.all([
          dailySeries('daily-heart-rate-variability').catch(sink),
          dailySeries('daily-resting-heart-rate').catch(sink),
          rollupSeries('steps', ['steps', 'countSum'], 'sum').catch(sink),
          sleepRows().catch(sink),
          rollupSeries('weight', ['weight', 'weightGramsAvg'], 'avg', (grams) => grams / 1000).catch(sink),
        ]);

        if (errors.length >= FETCH_COUNT) {
          const gh = errors.find((e) => e instanceof GhError);
          throw gh ?? new GhError('insights: all requests failed', 502);
        }

        const hrvResult = orFailedSeries(hrvRaw, days);
        const rhrResult = orFailedSeries(rhrRaw, days);
        const stepsResult = orFailedSeries(stepsRaw, days);
        const weightResult = orFailedSeries(weightRaw, days);
        const sleepData = orFailedSleep(sleepRaw, days);
        const hrv = hrvResult.rows;
        const rhr = rhrResult.rows;
        const steps = stepsResult.rows;
        const weight = weightResult.rows;
        const unavailableSources = [
          hrvRaw === null ? 'hrv' : null,
          rhrRaw === null ? 'restingHr' : null,
          stepsRaw === null ? 'steps' : null,
          sleepRaw === null ? 'sleep' : null,
          weightRaw === null ? 'weight' : null,
        ].filter((name): name is string => name !== null);

        const nums = (arr: Series[], key: 'avg' | 'sum'): number[] =>
          arr.map((s) => s[key]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        const lastN = (arr: Series[], key: 'avg' | 'sum', n?: number): number | null => {
          const slice = n ? arr.slice(-n) : arr;
          const vals = nums(slice, key);
          return vals.length ? vals[vals.length - 1] : null;
        };
        const firstValue = (arr: Series[], key: 'avg' | 'sum'): number | null => {
          const vals = nums(arr, key);
          return vals.length ? vals[0] : null;
        };
        const meanOf = (arr: Series[], key: 'avg' | 'sum', n?: number): number | null => {
          const vals = nums(n ? arr.slice(-n) : arr, key);
          return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
        };
        const sdOf = (arr: Series[], key: 'avg' | 'sum'): number | null => {
          const vals = nums(arr, key);
          if (vals.length < 2) return null;
          const m = vals.reduce((a, b) => a + b, 0) / vals.length;
          return Math.sqrt(vals.reduce((a, v) => a + (v - m) * (v - m), 0) / vals.length);
        };

        const nights = sleepData.rows.filter((s) => s.asleepMinutes !== null);
        const avgSleepMin = nights.length
          ? nights.reduce((a, s) => a + (s.asleepMinutes as number), 0) / nights.length
          : null;
        // bedHour is fractional hours (0–24), one entry per canonical measured
        // civil night; unknown/partial nights never receive invented bedtimes.
        const bedVals = sleepData.bedHours
          .filter((h): h is number => Number.isFinite(h))
          .map((h) => (h < 12 ? h + 24 : h) * 60);

        const insights = collectInsights({
          sleep: {
            lastAsleepMin: nights.length ? nights[nights.length - 1].asleepMinutes : null,
            avgAsleepMin: avgSleepMin,
            nights: nights.length,
          },
          hrv: { lastHrv: lastN(hrv, 'avg'), avgHrv: meanOf(hrv, 'avg'), sdHrv: sdOf(hrv, 'avg') },
          rhr: { lastRhr: lastN(rhr, 'avg'), avgRhr: meanOf(rhr, 'avg') },
          steps: { avg7: meanOf(steps, 'sum', 7), baseline: meanOf(steps, 'sum'), target: 10000 },
          bedtime: { bedMin: bedVals, nights: bedVals.length },
          recovery: {
            hrvAvg: meanOf(hrv, 'avg') ?? 0,
            rhrAvg: meanOf(rhr, 'avg') ?? 0,
            hasData: hrvResult.measuredCount > 0 || rhrResult.measuredCount > 0,
          },
          weight: {
            firstKg: firstValue(weight, 'avg'),
            lastKg: lastN(weight, 'avg'),
          },
        });

        return {
          days,
          startDate,
          endDate,
          insights,
          coverage: {
            hrv: hrvResult.coverage,
            restingHr: rhrResult.coverage,
            steps: stepsResult.coverage,
            sleep: sleepData.coverage,
            weight: weightResult.coverage,
          },
          unavailableSources,
        };
      },
      { cacheResult: (value) => value.unavailableSources.length === 0 },
    );

    return json(payload, 200, {
      'x-request-id': meta.id,
      'x-request-duration-ms': String(meta.elapsedMs()),
    });
  } catch (e) {
    return jsonError(e, { meta });
  }
};
