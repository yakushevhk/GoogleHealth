/**
 * Export helpers — build normalized tabular rows from the dashboard's series
 * and serialize them to CSV / JSON. Isomorphic, covered by tests.
 *
 * The dashboard data comes in heterogeneous shapes (rollup points, history
 * series, sessions). `toRows()` flattens any of them into a generic
 * `Array<Record<string, unknown>>` keyed by date, which the formatters below
 * turn into a CSV string (RFC-4180-ish: quoted fields, CRLF row separators) or
 * a JSON string.
 */

import {
  normalizeCivilSeries,
  normalizeSleepDurationSeries,
  sleepRecordCivilDate,
  type CivilSeriesAggregation,
} from './canvas/measurement-correctness';

export interface DatePoint {
  date: string;
  [key: string]: unknown;
}

/** Flatten a list of date-keyed points into stable-column rows. */
export function toRows<T extends Record<string, unknown>>(
  rows: T[],
  opts: { sort?: boolean } = {},
): DatePoint[] {
  const sorted = opts.sort === false ? [...rows] : [...rows].sort((a, b) =>
    String(a.date).localeCompare(String(b.date)),
  );
  return sorted.filter(
    (r) => r !== null && typeof r === 'object' && r !== undefined && 'date' in r,
  ) as unknown as DatePoint[];
}


/** Keep exact provenance/revision metadata in exports when the API returned it.
 * Missing provenance stays absent rather than being invented; CSV serialization
 * below represents the object as JSON in a stable column. */
export function provenanceExportFields(row: Record<string, unknown>): Record<string, unknown> {
  const provenance: Record<string, unknown> = {};
  for (const key of ['recordName', 'dataSource', 'source', 'provenance', 'createTime', 'updateTime']) {
    if (row[key] !== null && row[key] !== undefined) provenance[key] = row[key];
  }
  return Object.keys(provenance).length ? { provenance } : {};
}


export type CanonicalExportState =
  | 'measured'
  | 'missing'
  | 'conflict'
  | 'invalid'
  | 'missing-duration'
  | 'invalid-provenance'
  | 'unknown-timezone';

export interface CanonicalExportRow extends DatePoint {
  state: CanonicalExportState;
  partial: boolean;
  rawRows: number;
  sources?: string;
}

function canonicalState(row: {
  value: number | null;
  conflict?: boolean;
  unavailableReason?: 'invalid' | 'missing-duration' | 'invalid-provenance' | 'unknown-timezone';
}): CanonicalExportState {
  if (row.value !== null) return 'measured';
  if (row.conflict) return 'conflict';
  return row.unavailableReason ?? 'missing';
}

function rawCountByDate(rows: unknown[], dateOf: (row: unknown) => string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const date = dateOf(row);
    if (!date) continue;
    counts.set(date, (counts.get(date) ?? 0) + 1);
  }
  return counts;
}

function canonicalExportRow(
  row: {
    date: string;
    value: number | null;
    conflict?: boolean;
    unavailableReason?: 'invalid' | 'missing-duration' | 'invalid-provenance' | 'unknown-timezone';
    partial?: boolean;
    sources?: string[];
  },
  label: string,
  rawRows: number,
  transform: (value: number) => number,
): CanonicalExportRow {
  return {
    date: row.date,
    [label]: row.value === null ? null : transform(row.value),
    state: canonicalState(row),
    partial: row.partial === true,
    rawRows,
    ...(row.sources?.length ? { sources: row.sources.join(' | ') } : {}),
  };
}

/** Dashboard-canonical daily series rows for export. These are the exact rows
 * used for counters/charts after duplicate/revision/conflict normalization;
 * raw API rows remain available through the existing raw export options. */
export function canonicalSeriesExportRows(
  points: unknown,
  days: number,
  endDate: string,
  label: string,
  aggregation: CivilSeriesAggregation,
  transform: (value: number) => number = (value) => value,
): CanonicalExportRow[] {
  const coverage = normalizeCivilSeries(points, days, endDate, aggregation);
  const rawCounts = rawCountByDate(Array.isArray(points) ? points : [], (row) => {
    const record = typeof row === 'object' && row !== null ? row as { date?: unknown } : null;
    return typeof record?.date === 'string' ? record.date : '';
  });
  return coverage.rows.map((row) => canonicalExportRow(row, label, rawCounts.get(row.date) ?? 0, transform));
}

/** Dashboard-canonical nightly sleep rows for export, using the same civil
 * timezone/date, revision, overlap and missing-duration rules as the UI. */
export function canonicalSleepExportRows(
  sessions: unknown,
  days: number,
  endDate: string,
  label = 'asleepMinutes',
): CanonicalExportRow[] {
  const coverage = normalizeSleepDurationSeries(sessions, days, endDate);
  const rawCounts = rawCountByDate(Array.isArray(sessions) ? sessions : [], (row) => sleepRecordCivilDate(row).date);
  return coverage.rows.map((row) => canonicalExportRow(row, label, rawCounts.get(row.date) ?? 0, (value) => value));
}

/** Escape a single CSV field (quotes doubled, RFC-4180), no other transform. */
export function csvField(v: unknown): string {
  if (v === null || v === undefined) return '';
  // Non-finite numbers would render as the literals "NaN"/"Infinity" and leak
  // into spreadsheets — treat them as empty cells, like missing data.
  if (typeof v === 'number' && !Number.isFinite(v)) return '';
  const s = String(v);
  // Wrap in quotes if it contains a comma, quote, newline, or CR.
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Serialize rows to CSV. Column order = order of the first non-empty row
 * (`date` first), then any keys of later rows appended. Value rendering:
 * numbers/strings plain, objects/arrays compact-JSON.
 */
export function toCsv(rows: DatePoint[]): string {
  if (rows.length === 0) return '';
  const cols: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    for (const k of Object.keys(r)) {
      if (!seen.has(k)) {
        seen.add(k);
        cols.push(k);
      }
    }
  }
  // Ensure a stable date-first column.
  const dateIdx = cols.indexOf('date');
  if (dateIdx > 0) {
    cols.splice(dateIdx, 1);
    cols.unshift('date');
  }
  const cell = (r: DatePoint, col: string): string => {
    const v = r[col];
    if (v !== null && typeof v === 'object') return csvField(JSON.stringify(v));
    return csvField(v);
  };
  const header = cols.map(csvField).join(',');
  const body = rows.map((r) => cols.map((c) => cell(r, c)).join(',')).join('\r\n');
  return header + '\r\n' + body + '\r\n';
}

/** Serialize rows to pretty-printed JSON. */
export function toJson(rows: DatePoint[], pretty = true): string {
  return JSON.stringify(rows, null, pretty ? 2 : 0);
}

/** Suggest a filename-safe stem from a metric type + date (no extension). */
export function exportStem(type: string, date: string): string {
  return `googlehealth-${type}-${date}`;
}

/** Content-Type / disposition for the common export formats. */
export function downloadMeta(format: 'csv' | 'json'): {
  type: string;
  ext: string;
} {
  return format === 'csv'
    ? { type: 'text/csv; charset=utf-8', ext: 'csv' }
    : { type: 'application/json; charset=utf-8', ext: 'json' };
}

/**
 * Trigger a browser download for a text/blob payload (client-side helper).
 * Accepts a Blob-able string and filename; returns true if it could start.
 */
export function triggerDownload(data: string, filename: string, type: string): boolean {
  try {
    const blob = new Blob([data], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}
