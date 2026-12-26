import {
  civilTimePartsFromInstantAndOffset,
  dedupeProvenanceRecords,
  normalizeSleepDurationSeries,
  provenanceOfRecord,
  sleepRecordCivilDate,
} from '@lib/canvas/measurement-correctness';
import { toNumber } from '@lib/extract';

export interface CanonicalSleepDailyRow {
  date: string;
  asleepMinutes: number | null;
  sessions: number;
  conflict: boolean;
  partial: boolean;
  /** Local bedtime of the longest valid canonical timed session for this civil night. */
  bedHour: number | null;
}

export interface CanonicalSleepCoverage {
  expectedDays: number;
  measuredDays: number;
  missingDays: number;
  conflictDays: number;
  partialDays: number;
  invalidSessions: number;
  duplicateSessions: number;
  revisedSessions: number;
  unknownTimezoneSessions: number;
  bedtimeNights: number;
  /** Stable exact source labels for in-range valid or conflicting canonical records. */
  sources: string[];
}

export interface CanonicalSleepSeries {
  rows: CanonicalSleepDailyRow[];
  /** One bedtime entry per measured civil night with a valid timed canonical session. */
  bedHours: number[];
  coverage: CanonicalSleepCoverage;
}

type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord | null {
  return typeof value === 'object' && value !== null ? value as UnknownRecord : null;
}

/** Flatten the upstream sleep envelope into the same provenance-preserving
 * shape consumed by the dashboard's canonical sleep normalizer. */
export function flattenSleepPoint(point: unknown): UnknownRecord {
  const record = asRecord(point) ?? {};
  const sleep = asRecord(record.sleep) ?? {};
  const interval = asRecord(sleep.interval) ?? {};
  const summary = asRecord(sleep.summary) ?? {};
  const out: UnknownRecord = {
    start: interval.startTime,
    end: interval.endTime,
    startUtcOffset: interval.startUtcOffset,
    endUtcOffset: interval.endUtcOffset,
    asleepMinutes: toNumber(summary.minutesAsleep) ?? null,
  };
  if (typeof record.name === 'string' && record.name) out.recordName = record.name;
  for (const key of ['dataSource', 'source', 'provenance', 'createTime', 'updateTime'] as const) {
    if (Object.hasOwn(record, key) && record[key] !== undefined) out[key] = record[key];
  }
  return out;
}

/** Canonical daily sleep rows shared by server-side derived endpoints. Exact
 * duplicate/revised provenance, overlap conflicts, unknown timezone and partial
 * rows are resolved before any average, trend or comparison consumes them. */
export function canonicalSleepSeries(points: unknown, days: number, endDate: string): CanonicalSleepSeries {
  const flattened = Array.isArray(points) ? points.map(flattenSleepPoint) : [];
  const coverage = normalizeSleepDurationSeries(flattened, days, endDate);
  const conflictDates = new Set(coverage.rows.filter((row) => row.conflict === true).map((row) => row.date));
  const allowedDates = new Set(coverage.rows.map((row) => row.date));
  const dedupe = dedupeProvenanceRecords(flattened);
  const unresolved = new Set(dedupe.unresolvedRecordIds);
  const sessionCounts = new Map<string, number>();
  const bedtimeByDate = new Map<string, { hours: number; duration: number }>();
  const exactCoverage = new Set<string>();
  const sourceLabels = new Set<string>();

  for (const record of dedupe.records) {
    const provenance = provenanceOfRecord(record);
    if (provenance.malformed || (provenance.recordId && unresolved.has(provenance.recordId))) continue;
    const civil = sleepRecordCivilDate(record);
    if (!civil.date || civil.timezoneUnknown || !allowedDates.has(civil.date)) continue;
    const label = provenance.sourceLabel ?? provenance.sourceId;
    if (label) sourceLabels.add(label);
    if (conflictDates.has(civil.date)) continue;
    const duration = typeof record.asleepMinutes === 'number' && Number.isFinite(record.asleepMinutes) && record.asleepMinutes >= 0
      ? record.asleepMinutes
      : null;
    const start = typeof record.start === 'string' ? record.start : '';
    const end = typeof record.end === 'string' ? record.end : '';
    const startMs = Date.parse(start);
    const endMs = Date.parse(end);
    if (duration === null) continue;
    const timed = Boolean(start && end && !Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs);
    if (timed) {
      const coverageKey = `${duration}:${startMs}:${endMs}`;
      if (exactCoverage.has(coverageKey)) continue;
      exactCoverage.add(coverageKey);
    }
    sessionCounts.set(civil.date, (sessionCounts.get(civil.date) ?? 0) + 1);
    const bedtime = timed ? civilTimePartsFromInstantAndOffset(start, record.startUtcOffset) : null;
    if (bedtime && duration > 0) {
      const existing = bedtimeByDate.get(civil.date);
      if (!existing || duration > existing.duration) bedtimeByDate.set(civil.date, { hours: bedtime.hours, duration });
    }
  }

  const rows = coverage.rows.map((row) => ({
    date: row.date,
    asleepMinutes: row.value,
    sessions: row.conflict === true ? 0 : sessionCounts.get(row.date) ?? 0,
    conflict: row.conflict === true,
    partial: row.partial === true,
    bedHour: row.value === null ? null : bedtimeByDate.get(row.date)?.hours ?? null,
  }));
  const bedHours = rows.map((row) => row.bedHour).filter((hours): hours is number => hours !== null && Number.isFinite(hours));

  return {
    rows,
    bedHours,
    coverage: {
      expectedDays: coverage.totalDays,
      measuredDays: coverage.measuredDays,
      missingDays: coverage.missingDays,
      conflictDays: coverage.conflictDays,
      partialDays: coverage.partialDays,
      invalidSessions: coverage.invalidSessions,
      duplicateSessions: coverage.duplicateSessions,
      revisedSessions: coverage.revisedSessions,
      unknownTimezoneSessions: coverage.unknownTimezoneSessions,
      bedtimeNights: bedHours.length,
      sources: [...sourceLabels].sort(),
    },
  };
}
