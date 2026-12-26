import type { APIRoute } from 'astro';
import { json, jsonError } from '@lib/api-utils';
import { apiCache, CACHE_PREFIXES } from '@lib/cache';
import { inclusiveDays, isRealDate, parseFlexibleRange } from '@lib/date-range';
import { addDays, nextDay, todayLocal } from '@lib/filters';
import { GhError, ghListAll } from '@lib/gh-client';
import { ghDailyRollUpRange } from '@lib/rollup';
import { computeReadiness } from '@lib/stats';
import { canonicalSleepSeries } from '@lib/canonical-sleep';
import {
  emptyCoverage,
  failedSeries,
  finiteNonNegative,
  normalizeDatedRecords,
  normalizeRollupAggregate,
  strictCivilDate,
  type DerivedCoverage,
} from '@lib/derived-correctness';
import { provenanceFields } from '@lib/provenance';
import type { ListResponse, RollupResponse } from '@lib/gh-types';

const isValidDate = isRealDate;

/**
 * Error collector for parallel fetches. A partial failure stays explicit in
 * coverage and is not cached as a successful complete payload; if ALL sources
 * fail, the route returns 502 instead of false zeroes.
 */
function makeErrorSink(errors: unknown[]): (e: unknown) => null {
  return (e) => {
    errors.push(e);
    return null;
  };
}

function throwIfAllFailed(errors: unknown[], total: number): void {
  if (errors.length >= total) {
    const gh = errors.find((e) => e instanceof GhError);
    throw gh ?? errors[0] ?? new GhError('analytics: all requests failed', 502);
  }
}

interface HrvDayEntry {
  date: string;
  rmssd_ms: number;
  entropy: number | null;
  deep_sleep_rmssd_ms: number | null;
  non_rem_hr_bpm: number | null;
  sources?: string[];
}

interface RhrDayEntry {
  date: string;
  bpm: number;
  calculation_method: string | null;
  sources?: string[];
}

function rounded(value: number | null, digits = 0): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function sourceCoverageFromSleep(
  res: ListResponse | null,
  rangeDays: number,
  rangeEnd: string,
): {
  totalMinutes: number | null;
  sessions: number | null;
  measuredNights: number;
  averagePerNight: number | null;
  coverage: DerivedCoverage & { partialDays: number; bedtimeNights: number };
} {
  if (res === null) {
    return {
      totalMinutes: null,
      sessions: null,
      measuredNights: 0,
      averagePerNight: null,
      coverage: { ...emptyCoverage(rangeDays, 'error'), partialDays: 0, bedtimeNights: 0 },
    };
  }
  const canonical = canonicalSleepSeries(res.dataPoints || [], rangeDays, rangeEnd);
  const measuredRows = canonical.rows.filter((row) => row.asleepMinutes !== null);
  const totalMinutes = measuredRows.length
    ? measuredRows.reduce((sum, row) => sum + (row.asleepMinutes ?? 0), 0)
    : null;
  const sessionTotal = canonical.rows.reduce((sum, row) => sum + row.sessions, 0);
  const sessions = measuredRows.length === 0 && (
    canonical.coverage.conflictDays > 0 || canonical.coverage.invalidSessions > 0 || canonical.coverage.unknownTimezoneSessions > 0
  )
    ? null
    : sessionTotal;
  const coverageBase = {
    state: 'empty' as DerivedCoverage['state'],
    sourceAvailable: true,
    expectedDays: canonical.coverage.expectedDays,
    measuredDays: canonical.coverage.measuredDays,
    missingDays: canonical.coverage.missingDays,
    conflictDays: canonical.coverage.conflictDays,
    invalidRows: canonical.coverage.invalidSessions,
    duplicateRows: canonical.coverage.duplicateSessions,
    revisedRows: canonical.coverage.revisedSessions,
    outsideRows: 0,
    partial: false,
  };
  const hasIssues = canonical.coverage.missingDays > 0 || canonical.coverage.conflictDays > 0 || canonical.coverage.invalidSessions > 0 || canonical.coverage.partialDays > 0 || canonical.coverage.unknownTimezoneSessions > 0;
  const partial = canonical.coverage.measuredDays > 0 && hasIssues;
  coverageBase.partial = partial;
  coverageBase.state = partial
    ? 'partial'
    : canonical.coverage.measuredDays > 0
      ? 'measured'
      : canonical.coverage.conflictDays > 0
        ? 'conflict'
        : canonical.coverage.invalidSessions > 0
          ? 'invalid'
          : 'empty';
  return {
    totalMinutes,
    sessions,
    measuredNights: measuredRows.length,
    averagePerNight: measuredRows.length && totalMinutes !== null ? totalMinutes / measuredRows.length : null,
    coverage: {
      ...coverageBase,
      ...(canonical.coverage.sources.length ? { sources: canonical.coverage.sources } : {}),
      partialDays: canonical.coverage.partialDays,
      bedtimeNights: canonical.coverage.bedtimeNights,
    },
  };
}

const COMPARE_METRICS = [
  { key: 'avg_daily_steps', coverageKey: 'steps', type: 'steps', path: ['steps', 'countSum'], aggregation: 'total' as const, transform: (v: number) => v, digits: 0 },
  { key: 'avg_daily_active_calories', coverageKey: 'activeCalories', type: 'active-energy-burned', path: ['activeEnergyBurned', 'kcalSum'], aggregation: 'total' as const, transform: (v: number) => v, digits: 1 },
  { key: 'avg_daily_total_calories', coverageKey: 'totalCalories', type: 'total-calories', path: ['totalCalories', 'kcalSum'], aggregation: 'total' as const, transform: (v: number) => v, digits: 1 },
  { key: 'avg_daily_distance_km', coverageKey: 'distance', type: 'distance', path: ['distance', 'millimetersSum'], aggregation: 'total' as const, transform: (v: number) => v / 1_000_000, digits: 2 },
  { key: 'avg_daily_floors', coverageKey: 'floors', type: 'floors', path: ['floors', 'countSum'], aggregation: 'total' as const, transform: (v: number) => v, digits: 0 },
  { key: 'avg_heart_rate', coverageKey: 'heartRate', type: 'heart-rate', path: ['heartRate', 'beatsPerMinuteAvg'], aggregation: 'average' as const, transform: (v: number) => v, digits: 1 },
] as const;

function summarizeCompareMetric(
  res: RollupResponse | null,
  definition: (typeof COMPARE_METRICS)[number],
  days: number,
  endDate: string,
): { value: number | null; coverage: DerivedCoverage } {
  if (res === null) {
    const failed = failedSeries(days);
    return { value: null, coverage: failed.coverage };
  }
  const summary = normalizeRollupAggregate(
    res.rollupDataPoints,
    definition.path,
    definition.aggregation,
    days,
    endDate,
  );
  return {
    value: summary.average === null ? null : rounded(definition.transform(summary.average), definition.digits),
    coverage: summary.coverage,
  };
}

function flattenDailyAveragePoint(
  point: unknown,
  envelopeKey: string,
  valueKey: string,
): Record<string, unknown> {
  const record = typeof point === 'object' && point !== null ? point as Record<string, unknown> : {};
  const envelope = typeof record[envelopeKey] === 'object' && record[envelopeKey] !== null
    ? record[envelopeKey] as Record<string, unknown>
    : {};
  const date = strictCivilDate(envelope.date) ?? strictCivilDate(record.date) ?? '';
  const value = finiteNonNegative(envelope[valueKey]) ?? Number.NaN;
  return {
    date,
    avg: value,
    ...provenanceFields(record),
  };
}

function measuredDailyRows<T extends { date: string }>(
  rows: { date: string; value: number | null; sources?: string[] }[],
  makeRow: (date: string, value: number, sources?: string[]) => T,
): T[] {
  return rows
    .filter((row) => row.value !== null && Number.isFinite(row.value))
    .map((row) => makeRow(row.date, row.value as number, row.sources));
}

function simpleListCoverage(rowCount: number | null): { state: 'measured' | 'empty' | 'error'; sourceAvailable: boolean; rowCount: number } {
  if (rowCount === null) return { state: 'error', sourceAvailable: false, rowCount: 0 };
  return {
    state: rowCount > 0 ? 'measured' : 'empty',
    sourceAvailable: true,
    rowCount,
  };
}

export const GET: APIRoute = async ({ request }) => {
  const url = new URL(request.url);
  const mode = url.searchParams.get('mode') || 'compare';

  try {
    if (mode === 'compare') {
      // Defaults: last 7 days vs the 7 days before that, relative to today
      // Local dates (todayLocal), not UTC — otherwise at night "today" shifts to yesterday
      const today = todayLocal();
      const p2End = url.searchParams.get('p2End') || today;
      const p2Start = url.searchParams.get('p2Start') || addDays(today, -6);
      const p1End = url.searchParams.get('p1End') || addDays(today, -7);
      const p1Start = url.searchParams.get('p1Start') || addDays(today, -13);

      if (
        !isValidDate(p1Start) ||
        !isValidDate(p1End) ||
        !isValidDate(p2Start) ||
        !isValidDate(p2End)
      ) {
        return json({ error: 'Invalid date format, use YYYY-MM-DD' }, 400);
      }
      if (p1Start > p1End || p2Start > p2End) {
        return json({ error: 'Period start must be on or before period end' }, 400);
      }
      if (inclusiveDays(p1Start, p1End) > 180 || inclusiveDays(p2Start, p2End) > 180) {
        return json({ error: 'Comparison periods must be at most 180 days' }, 400);
      }

      // Both dailyRollUp and the sleep filter treat the end date as exclusive,
      // so pass end+1 day to the APIs while keeping the inclusive dates for display.
      const p1EndNext = nextDay(p1End);
      const p2EndNext = nextDay(p2End);

      const payload = await apiCache.orFetch(
        `${CACHE_PREFIXES.analytics}compare:${p1Start}:${p1End}:${p2Start}:${p2End}`,
        async () => {
          const errors: unknown[] = [];
          const sink = makeErrorSink(errors);
          const fetches = await Promise.all([
            ...COMPARE_METRICS.map((m) => ghDailyRollUpRange(m.type, p1Start, p1EndNext).then((rollupDataPoints) => ({ rollupDataPoints })).catch(sink)),
            ...COMPARE_METRICS.map((m) => ghDailyRollUpRange(m.type, p2Start, p2EndNext).then((rollupDataPoints) => ({ rollupDataPoints })).catch(sink)),
            ghListAll('sleep', `sleep.interval.civil_end_time >= "${p1Start}" AND sleep.interval.civil_end_time < "${p1EndNext}"`, 25).then((dataPoints): ListResponse => ({ dataPoints })).catch(sink),
            ghListAll('sleep', `sleep.interval.civil_end_time >= "${p2Start}" AND sleep.interval.civil_end_time < "${p2EndNext}"`, 25).then((dataPoints): ListResponse => ({ dataPoints })).catch(sink),
          ]);
          throwIfAllFailed(errors, fetches.length);

          const d1 = inclusiveDays(p1Start, p1End);
          const d2 = inclusiveDays(p2Start, p2End);
          const N = COMPARE_METRICS.length;
          const p1 = fetches.slice(0, N) as (RollupResponse | null)[];
          const p2 = fetches.slice(N, N * 2) as (RollupResponse | null)[];
          const sleep1 = sourceCoverageFromSleep(fetches[N * 2] as ListResponse | null, d1, p1End);
          const sleep2 = sourceCoverageFromSleep(fetches[N * 2 + 1] as ListResponse | null, d2, p2End);

          const m1: Record<string, number | null> = {};
          const m2: Record<string, number | null> = {};
          const coverage1: Record<string, DerivedCoverage | (DerivedCoverage & { partialDays: number; bedtimeNights: number })> = {};
          const coverage2: Record<string, DerivedCoverage | (DerivedCoverage & { partialDays: number; bedtimeNights: number })> = {};
          const unavailableSources: string[] = [];

          COMPARE_METRICS.forEach((definition, index) => {
            const first = summarizeCompareMetric(p1[index], definition, d1, p1End);
            const second = summarizeCompareMetric(p2[index], definition, d2, p2End);
            m1[definition.key] = first.value;
            m2[definition.key] = second.value;
            coverage1[definition.coverageKey] = first.coverage;
            coverage2[definition.coverageKey] = second.coverage;
            if (!first.coverage.sourceAvailable) unavailableSources.push(`period1:${definition.coverageKey}`);
            if (!second.coverage.sourceAvailable) unavailableSources.push(`period2:${definition.coverageKey}`);
          });

          m1.avg_sleep_minutes = rounded(sleep1.averagePerNight, 0);
          m1.sleep_sessions = sleep1.sessions;
          m2.avg_sleep_minutes = rounded(sleep2.averagePerNight, 0);
          m2.sleep_sessions = sleep2.sessions;
          coverage1.sleep = sleep1.coverage;
          coverage2.sleep = sleep2.coverage;
          if (!sleep1.coverage.sourceAvailable) unavailableSources.push('period1:sleep');
          if (!sleep2.coverage.sourceAvailable) unavailableSources.push('period2:sleep');

          const deltas: Record<string, { diff: number | null; pct: string | null; state: 'measured' | 'partial' | 'unavailable' | 'baseline-zero'; partial: boolean }> = {};
          for (const key of Object.keys(m1)) {
            const va = m1[key];
            const vb = m2[key];
            const coverageKey = COMPARE_METRICS.find((metric) => metric.key === key)?.coverageKey ?? 'sleep';
            const cov1 = coverage1[coverageKey];
            const cov2 = coverage2[coverageKey];
            const partial = cov1?.partial === true || cov2?.partial === true;
            if (va === null || vb === null) {
              deltas[key] = { diff: null, pct: null, state: 'unavailable', partial };
              continue;
            }
            const diff = Math.round((vb - va) * 100) / 100;
            if (va === 0) {
              deltas[key] = { diff, pct: null, state: 'baseline-zero', partial };
            } else {
              deltas[key] = { diff, pct: ((diff / Math.abs(va)) * 100).toFixed(1) + '%', state: partial ? 'partial' : 'measured', partial };
            }
          }

          return {
            period1: { start: p1Start, end: p1End, days: d1, ...m1 },
            period2: { start: p2Start, end: p2End, days: d2, ...m2 },
            deltas,
            coverage: { period1: coverage1, period2: coverage2 },
            unavailableSources,
          };
        },
        { cacheResult: (value) => value.unavailableSources.length === 0 },
      );

      return json(payload);
    }

    if (mode === 'hrv_trend') {
      const parsed = parseFlexibleRange(url.searchParams, { defaultDays: 14, maxDays: 180 });
      if (!parsed.range) return json({ error: parsed.error }, 400);
      const range = parsed.range;
      const days = range.days;
      const endDate = range.endDate;
      const startDate = range.startDate;

      const payload = await apiCache.orFetch(
        `${CACHE_PREFIXES.analytics}hrv_trend:${startDate}:${endDate}`,
        async () => {
          const endExclusive = nextDay(endDate);
          const hrvFilter = `daily_heart_rate_variability.date >= "${startDate}" AND daily_heart_rate_variability.date < "${endExclusive}"`;
          const rhrFilter = `daily_resting_heart_rate.date >= "${startDate}" AND daily_resting_heart_rate.date < "${endExclusive}"`;

          const errors: unknown[] = [];
          const sink = makeErrorSink(errors);
          const [hrvPoints, rhrPoints] = await Promise.all([
            ghListAll('daily-heart-rate-variability', hrvFilter, 100).catch(sink),
            ghListAll('daily-resting-heart-rate', rhrFilter, 100).catch(sink),
          ]);
          throwIfAllFailed(errors, 2);

          const hrvFlattened = (hrvPoints ?? []).map((point) => flattenDailyAveragePoint(point, 'dailyHeartRateVariability', 'averageHeartRateVariabilityMilliseconds'));
          const rhrFlattened = (rhrPoints ?? []).map((point) => flattenDailyAveragePoint(point, 'dailyRestingHeartRate', 'beatsPerMinute'));
          const hrvSeries = hrvPoints === null
            ? failedSeries(days)
            : normalizeDatedRecords(hrvFlattened, 'average', days, endDate);
          const rhrSeries = rhrPoints === null
            ? failedSeries(days)
            : normalizeDatedRecords(rhrFlattened, 'average', days, endDate);

          const hrvAvg = hrvSeries.average;
          const rhrAvg = rhrSeries.average;
          const hrvValues = hrvSeries.rows.filter((row) => row.value !== null).map((row) => row.value as number);
          const rhrValues = rhrSeries.rows.filter((row) => row.value !== null).map((row) => row.value as number);
          const readiness = hrvAvg !== null && rhrAvg !== null ? computeReadiness(hrvAvg, rhrAvg) : null;
          const unavailableSources = [
            hrvPoints === null ? 'hrv' : null,
            rhrPoints === null ? 'restingHr' : null,
          ].filter((name): name is string => name !== null);

          return {
            days,
            startDate,
            endDate,
            hrv: {
              count: hrvSeries.measuredCount,
              avg: rounded(hrvAvg, 1),
              min: hrvValues.length ? Math.min(...hrvValues) : null,
              max: hrvValues.length ? Math.max(...hrvValues) : null,
            },
            restingHr: {
              count: rhrSeries.measuredCount,
              avg: rounded(rhrAvg, 1),
              min: rhrValues.length ? Math.min(...rhrValues) : null,
              max: rhrValues.length ? Math.max(...rhrValues) : null,
            },
            dailyHrv: measuredDailyRows(hrvSeries.rows, (date, value, sources): HrvDayEntry => ({
              date,
              rmssd_ms: value,
              entropy: null,
              deep_sleep_rmssd_ms: null,
              non_rem_hr_bpm: null,
              ...(sources?.length ? { sources } : {}),
            })),
            dailyRhr: measuredDailyRows(rhrSeries.rows, (date, value, sources): RhrDayEntry => ({
              date,
              bpm: value,
              calculation_method: null,
              ...(sources?.length ? { sources } : {}),
            })),
            readiness,
            readinessState: readiness === null ? 'unavailable' : 'heuristic',
            coverage: {
              hrv: hrvSeries.coverage,
              restingHr: rhrSeries.coverage,
            },
            unavailableSources,
          };
        },
        { cacheResult: (value) => value.unavailableSources.length === 0 },
      );

      return json(payload);
    }

    if (mode === 'temperature') {
      // Defaults: last 14 days (inclusive of today); explicit ranges are inclusive.
      const parsed = parseFlexibleRange(url.searchParams, { defaultDays: 14, maxDays: 180 });
      if (!parsed.range) return json({ error: parsed.error }, 400);
      const endDate = parsed.range.endDate;
      const startDate = parsed.range.startDate;

      const payload = await apiCache.orFetch(
        `${CACHE_PREFIXES.analytics}temperature:${startDate}:${endDate}`,
        async () => {
          const endExclusive = nextDay(endDate);
          const coreFilter =
            `core_body_temperature.sample_time.physical_time >= "${startDate}T00:00:00Z" AND ` +
            `core_body_temperature.sample_time.physical_time < "${endExclusive}T00:00:00Z"`;
          const sleepTempFilter =
            `daily_sleep_temperature_derivations.date >= "${startDate}" AND ` +
            `daily_sleep_temperature_derivations.date < "${endExclusive}"`;

          const errors: unknown[] = [];
          const sink = makeErrorSink(errors);
          const [corePoints, sleepPoints] = await Promise.all([
            ghListAll('core-body-temperature', coreFilter, 1000).catch(sink),
            ghListAll('daily-sleep-temperature-derivations', sleepTempFilter, 100).catch(sink),
          ]);
          throwIfAllFailed(errors, 2);
          const unavailableSources = [
            corePoints === null ? 'coreBodyTemperature' : null,
            sleepPoints === null ? 'sleepTemperature' : null,
          ].filter((name): name is string => name !== null);

          return {
            coreBodyTemperature: corePoints ?? [],
            sleepTemperature: sleepPoints ?? [],
            period: { start: startDate, end: endDate },
            coverage: {
              coreBodyTemperature: simpleListCoverage(corePoints === null ? null : corePoints.length),
              sleepTemperature: simpleListCoverage(sleepPoints === null ? null : sleepPoints.length),
            },
            unavailableSources,
          };
        },
        { cacheResult: (value) => value.unavailableSources.length === 0 },
      );

      return json(payload);
    }

    return json({ error: 'Invalid mode' }, 400);
  } catch (e) {
    return jsonError(e);
  }
};
