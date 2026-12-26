/** Shared correctness helpers for derived Analytics/Insights responses.
 * Derived values must keep source failure, successful empty input, explicit
 * zero, invalid rows, conflict and partial calendar coverage distinct. */

import {
  normalizeCivilSeries,
  type CivilSeriesAggregation,
  type CivilSeriesCoverage,
} from './canvas/measurement-correctness';
import { isRealDate } from './date-range';
import { provenanceFields } from './provenance';

export type DerivedSourceState = 'measured' | 'partial' | 'empty' | 'error' | 'conflict' | 'invalid';

export interface DerivedCoverage {
  state: DerivedSourceState;
  /** Stable exact source labels observed in valid or conflicting measured rows. */
  sources?: string[];
  sourceAvailable: boolean;
  expectedDays: number;
  measuredDays: number;
  missingDays: number;
  conflictDays: number;
  invalidRows: number;
  duplicateRows: number;
  revisedRows: number;
  outsideRows: number;
  partial: boolean;
}

export interface NormalizedDerivedSeries {
  rows: { date: string; value: number | null; conflict?: boolean; partial?: boolean; sources?: string[] }[];
  average: number | null;
  total: number | null;
  measuredCount: number;
  coverage: DerivedCoverage;
  normalized: CivilSeriesCoverage;
}

export function finiteNonNegative(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

/** Strict civil date from the documented string or civil object forms. */
export function strictCivilDate(value: unknown): string | null {
  if (typeof value === 'string') return isRealDate(value) ? value : null;
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  const nested = typeof record.date === 'object' && record.date !== null
    ? record.date as Record<string, unknown>
    : record;
  const year = finiteNonNegative(nested.year);
  const month = finiteNonNegative(nested.month);
  const day = finiteNonNegative(nested.day);
  if (year === null || month === null || day === null) return null;
  const date = `${String(Math.trunc(year)).padStart(4, '0')}-${String(Math.trunc(month)).padStart(2, '0')}-${String(Math.trunc(day)).padStart(2, '0')}`;
  return isRealDate(date) ? date : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : null;
}

function pathValue(record: Record<string, unknown>, path: readonly string[]): unknown {
  let value: unknown = record;
  for (const key of path) value = asRecord(value)?.[key];
  return value;
}

function coverageFromCivil(normalized: CivilSeriesCoverage, sourceAvailable = true): DerivedCoverage {
  const issueRows = normalized.invalidRows + normalized.conflictDays;
  const partial = sourceAvailable && normalized.measuredDays > 0 && (
    normalized.measuredDays < normalized.totalDays || issueRows > 0 || normalized.outsideRows > 0
  );
  let state: DerivedSourceState = 'empty';
  if (!sourceAvailable) state = 'error';
  else if (partial) state = 'partial';
  else if (normalized.measuredDays > 0) state = 'measured';
  else if (normalized.conflictDays > 0) state = 'conflict';
  else if (normalized.invalidRows > 0) state = 'invalid';
  const sourceSet = new Set<string>();
  for (const row of normalized.rows) {
    for (const source of row.sources ?? []) if (source) sourceSet.add(source);
  }
  const sources = [...sourceSet].sort();
  return {
    state,
    sources,
    sourceAvailable,
    expectedDays: normalized.totalDays,
    measuredDays: normalized.measuredDays,
    missingDays: normalized.missingDays,
    conflictDays: normalized.conflictDays,
    invalidRows: normalized.invalidRows,
    duplicateRows: normalized.duplicateRows,
    revisedRows: normalized.revisedRows ?? 0,
    outsideRows: normalized.outsideRows,
    partial,
  };
}

export function emptyCoverage(expectedDays: number, state: DerivedSourceState = 'error'): DerivedCoverage {
  return {
    state,
    sourceAvailable: state !== 'error',
    expectedDays,
    measuredDays: 0,
    missingDays: state === 'error' ? 0 : expectedDays,
    conflictDays: 0,
    invalidRows: 0,
    duplicateRows: 0,
    revisedRows: 0,
    outsideRows: 0,
    partial: false,
  };
}

function summarize(normalized: CivilSeriesCoverage, sourceAvailable = true): NormalizedDerivedSeries {
  const measured = normalized.rows.filter((row) => row.value !== null).map((row) => row.value as number);
  const total = measured.length ? measured.reduce((sum, value) => sum + value, 0) : null;
  return {
    rows: normalized.rows,
    average: measured.length && total !== null ? total / measured.length : null,
    total,
    measuredCount: measured.length,
    coverage: coverageFromCivil(normalized, sourceAvailable),
    normalized,
  };
}

/** Normalize dailyRollUp points by strict civil date and finite metric value.
 * A present rollup row without a finite requested aggregate is malformed input,
 * not a measured zero; absent calendar rows remain missing coverage. */
export function normalizeRollupAggregate(
  points: unknown,
  path: readonly string[],
  aggregation: CivilSeriesAggregation,
  days: number,
  endDate: string,
  sourceAvailable = true,
): NormalizedDerivedSeries {
  const flattened = (Array.isArray(points) ? points : []).map((point) => {
    const record = asRecord(point) ?? {};
    const date = strictCivilDate(record.civilStartTime) ?? strictCivilDate(record.date) ?? '';
    const rawValue = pathValue(record, path);
    const value = finiteNonNegative(rawValue) ?? Number.NaN;
    return {
      date,
      [aggregation === 'total' ? 'sum' : 'avg']: value,
      ...provenanceFields(record),
    };
  });
  return summarize(normalizeCivilSeries(flattened, days, endDate, aggregation), sourceAvailable);
}

/** Normalize already flattened `{date,sum|avg}` records with the same civil,
 * revision, duplicate, overlap and conflict semantics used by the dashboard. */
export function normalizeDatedRecords(
  records: unknown,
  aggregation: CivilSeriesAggregation,
  days: number,
  endDate: string,
  sourceAvailable = true,
): NormalizedDerivedSeries {
  return summarize(normalizeCivilSeries(records, days, endDate, aggregation), sourceAvailable);
}

/** Error-result coverage for a source that never produced a trustworthy body. */
export function failedSeries(days: number): NormalizedDerivedSeries {
  return {
    rows: [],
    average: null,
    total: null,
    measuredCount: 0,
    coverage: emptyCoverage(days, 'error'),
    normalized: {
      rows: [], measuredDays: 0, missingDays: 0, invalidRows: 0, duplicateRows: 0,
      conflictRows: 0, conflictDays: 0, outsideRows: 0, totalDays: days,
    },
  };
}
