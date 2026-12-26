/** Measurement-coverage helpers shared by Health Canvas renderers.
 * They preserve absent, invalid, duplicate and true-zero measurements instead
 * of collapsing them into plausible zeroes. No clinical interpretation lives here.
 */
import { parseNumber, parseQualifiedInstant } from './core';

export interface AwakeCoverage {
  minutes: number | null;
  presentCount: number;
  missingCount: number;
  invalidCount: number;
  stageCount: number;
  source: 'explicit' | 'stages' | 'none';
  measuredZero: boolean;
  partial: boolean;
}

type SleepLike = {
  awakeMinutes?: unknown;
  summary?: { minutesAwake?: unknown } | null;
  stages?: unknown;
};

function validNonNegative(value: unknown): number | null {
  const parsed = parseNumber(value);
  return parsed !== null && Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : null;
}

type RecordProvenance = {
  recordId: string | null;
  sourceId: string | null;
  sourceLabel: string | null;
  revisionTime: number | null;
  explicit: boolean;
  malformed: boolean;
};

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function firstString(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = nonEmptyString(record[key]);
    if (value) return value;
  }
  return null;
}

function recordIdOf(record: Record<string, unknown>): string | null {
  const explicit = firstString(record, ['recordName', 'resourceName', 'dataPointId', 'id']);
  if (explicit) return explicit;
  const name = nonEmptyString(record.name);
  return name && name.startsWith('users/') ? name : null;
}

/** Exact provenance exposed by the source response. A display label is never
 * invented from another record; absent provenance remains unattributed. */
const provenanceCache = new WeakMap<Record<string, unknown>, RecordProvenance>();

// Parsed API response objects are immutable snapshots in the dashboard client.
// WeakMap memoization therefore cannot observe stale provenance mutations and
// still avoids repeated object walks for large exports.

export function provenanceOfRecord(value: unknown): RecordProvenance {
  const record = asRecord(value);
  if (!record) {
    return { recordId: null, sourceId: null, sourceLabel: null, revisionTime: null, explicit: false, malformed: false };
  }
  const cached = provenanceCache.get(record);
  if (cached) return cached;
  const explicit = Object.hasOwn(record, 'dataSource') || Object.hasOwn(record, 'source') || Object.hasOwn(record, 'provenance');
  const rawSource = record.dataSource ?? record.source ?? (asRecord(record.provenance)?.source ?? null);
  let sourceId: string | null = null;
  let sourceLabel: string | null = null;
  if (typeof rawSource === 'string') {
    sourceId = nonEmptyString(rawSource);
    sourceLabel = sourceId;
  } else {
    const sourceRecord = asRecord(rawSource);
    if (sourceRecord) {
      sourceId = firstString(sourceRecord, ['name', 'id', 'sourceId', 'dataStreamId']);
      sourceLabel = firstString(sourceRecord, ['displayName', 'deviceVersion', 'model', 'type', 'name', 'id', 'sourceId', 'dataStreamId']);
    }
  }
  const revisionRaw = record.updateTime ?? record.createTime ?? asRecord(record.provenance)?.updateTime ?? asRecord(record.provenance)?.createTime;
  const revisionTime = revisionRaw === null || revisionRaw === undefined ? null : parseQualifiedInstant(revisionRaw);
  const revisionMalformed = revisionRaw !== null && revisionRaw !== undefined && revisionTime === null;
  const malformed = (explicit && !sourceId && !sourceLabel) || revisionMalformed;
  const result = {
    recordId: recordIdOf(record),
    sourceId,
    sourceLabel,
    revisionTime,
    explicit,
    malformed,
  };
  provenanceCache.set(record, result);
  return result;
}

export function sourceLabelsForRecord(value: unknown): string[] {
  const provenance = provenanceOfRecord(value);
  const label = provenance.sourceLabel ?? provenance.sourceId;
  return label ? [label] : [];
}

function stableSerialize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => stableSerialize(item)).join(',')}]`;
  const record = asRecord(value);
  if (record) {
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableSerialize(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

export function dedupeProvenanceRecords<T>(records: readonly T[]): { records: T[]; revisedRecords: number; duplicateRecords: number; unresolvedRevisionRecords: number; unresolvedRecordIds: string[] } {
  const entries = records.map((record, index) => ({ record, index, provenance: provenanceOfRecord(record) }));
  const byRecordId = new Map<string, typeof entries>();
  for (const entry of entries) {
    if (!entry.provenance.recordId) continue;
    const group = byRecordId.get(entry.provenance.recordId) ?? [];
    group.push(entry);
    byRecordId.set(entry.provenance.recordId, group);
  }

  const dropped = new Set<number>();
  let revisedRecords = 0;
  for (const group of byRecordId.values()) {
    if (group.length < 2) continue;
    // A revision ordering is reliable only when every competing submission
    // has qualified revision metadata. If one side omits it, preferring the
    // timed side would silently invent ordering; exact duplicates can still
    // collapse below, while differing rows stay unresolved.
    if (group.some((entry) => entry.provenance.revisionTime === null)) continue;
    const revisionTimes = group.map((entry) => entry.provenance.revisionTime).filter((time): time is number => time !== null);
    const newest = Math.max(...revisionTimes);
    const survivors = group.filter((entry) => entry.provenance.revisionTime === newest);
    if (survivors.length < group.length) {
      revisedRecords += group.length - survivors.length;
      for (const entry of group) {
        if (!survivors.includes(entry)) dropped.add(entry.index);
      }
    }
  }

  const seenExact = new Set<string>();
  let duplicateRecords = 0;
  const output: T[] = [];
  for (const entry of entries) {
    if (dropped.has(entry.index)) continue;
    const record = asRecord(entry.record);
    const exactKey = record && entry.provenance.recordId
      ? stableSerialize(record)
      : null;
    if (exactKey && seenExact.has(exactKey)) {
      duplicateRecords += 1;
      continue;
    }
    if (exactKey) seenExact.add(exactKey);
    output.push(entry.record);
  }
  const outputIdCounts = new Map<string, number>();
  for (const record of output) {
    const recordId = provenanceOfRecord(record).recordId;
    if (recordId) outputIdCounts.set(recordId, (outputIdCounts.get(recordId) ?? 0) + 1);
  }
  const unresolvedRecordIds = [...outputIdCounts.entries()].filter(([, count]) => count > 1).map(([recordId]) => recordId);
  const unresolvedRevisionRecords = output.filter((record) => {
    const recordId = provenanceOfRecord(record).recordId;
    return recordId !== null && unresolvedRecordIds.includes(recordId);
  }).length;
  return { records: output, revisedRecords, duplicateRecords, unresolvedRevisionRecords, unresolvedRecordIds };
}

function provenanceSummary(records: unknown[]): { sources: string[]; state: 'attributed' | 'mixed' | 'unattributed' | 'invalid' } {
  const sources: string[] = [];
  let attributed = 0;
  let absent = 0;
  let malformed = 0;
  for (const record of records) {
    const provenance = provenanceOfRecord(record);
    const label = provenance.sourceLabel ?? provenance.sourceId;
    if (label && !sources.includes(label)) sources.push(label);
    if (provenance.malformed) malformed += 1;
    else if (label) attributed += 1;
    else absent += 1;
  }
  const categories = Number(attributed > 0) + Number(absent > 0) + Number(malformed > 0);
  // Source identity order is metadata, not measurement order. Sorting keeps
  // table/export output stable when pages or retries arrive out of order.
  sources.sort();
  return {
    sources,
    state: malformed > 0 && attributed === 0 && absent === 0
      ? 'invalid'
      : categories > 1
        ? 'mixed'
        : attributed > 0
          ? 'attributed'
          : malformed > 0
            ? 'invalid'
            : 'unattributed',
  };
}

function parseUtcOffsetSeconds(value: unknown): number | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const trimmed = value.trim();
  const seconds = /^(-?\d+)s$/.exec(trimmed);
  if (seconds) {
    const parsed = Number(seconds[1]);
    return Number.isFinite(parsed) && Math.abs(parsed) <= 18 * 3600 ? parsed : null;
  }
  const iso = /^(-)?PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(trimmed);
  if (!iso || !iso.slice(2).some(Boolean)) return null;
  const total = Number(iso[2] ?? 0) * 3600 + Number(iso[3] ?? 0) * 60 + Number(iso[4] ?? 0);
  const signed = iso[1] ? -total : total;
  return Number.isFinite(signed) && Math.abs(signed) <= 18 * 3600 ? signed : null;
}

export function civilTimePartsFromInstantAndOffset(
  instantValue: unknown,
  offsetValue: unknown,
): { date: string; hours: number } | null {
  const instant = parseQualifiedInstant(instantValue);
  const offset = parseUtcOffsetSeconds(offsetValue);
  if (instant === null || offset === null) return null;
  const shifted = new Date(instant + offset * 1000);
  return {
    date: shifted.toISOString().slice(0, 10),
    hours: shifted.getUTCHours() + shifted.getUTCMinutes() / 60,
  };
}

export function civilDateFromInstantAndOffset(instantValue: unknown, offsetValue: unknown): string | null {
  return civilTimePartsFromInstantAndOffset(instantValue, offsetValue)?.date ?? null;
}

export function awakeMinutesCoverage(session: SleepLike | null | undefined): AwakeCoverage {
  if (!session) {
    return { minutes: null, presentCount: 0, missingCount: 0, invalidCount: 0, stageCount: 0, source: 'none', measuredZero: false, partial: false };
  }

  const explicitRaw = session.awakeMinutes ?? session.summary?.minutesAwake;
  if (explicitRaw !== null && explicitRaw !== undefined) {
    const explicit = validNonNegative(explicitRaw);
    if (explicit !== null) {
      return { minutes: explicit, presentCount: 1, missingCount: 0, invalidCount: 0, stageCount: 1, source: 'explicit', measuredZero: explicit === 0, partial: false };
    }
    return { minutes: null, presentCount: 0, missingCount: 0, invalidCount: 1, stageCount: 1, source: 'explicit', measuredZero: false, partial: false };
  }

  if (session.stages !== null && session.stages !== undefined && !Array.isArray(session.stages)) {
    return { minutes: null, presentCount: 0, missingCount: 0, invalidCount: 1, stageCount: 0, source: 'stages', measuredZero: false, partial: false };
  }
  const awakeStages = (Array.isArray(session.stages) ? session.stages : []).filter((stage) => {
    const record = asRecord(stage);
    if (!record) return false;
    const type = String(record.stage ?? record.type ?? '').toUpperCase();
    return type === 'AWAKE' || type === 'OUT_OF_BED';
  });
  if (!awakeStages.length) {
    return { minutes: null, presentCount: 0, missingCount: 0, invalidCount: 0, stageCount: 0, source: 'none', measuredZero: false, partial: false };
  }

  let total = 0;
  let presentCount = 0;
  let missingCount = 0;
  let invalidCount = 0;
  for (const stage of awakeStages) {
    const raw = asRecord(stage)?.minutes;
    if (raw === null || raw === undefined) {
      missingCount += 1;
      continue;
    }
    const minutes = validNonNegative(raw);
    if (minutes === null) {
      invalidCount += 1;
      continue;
    }
    total += minutes;
    presentCount += 1;
  }
  if (!Number.isFinite(total)) {
    invalidCount += presentCount;
    presentCount = 0;
    total = 0;
  }
  const minutes = presentCount > 0 ? total : null;
  return {
    minutes,
    presentCount,
    missingCount,
    invalidCount,
    stageCount: awakeStages.length,
    source: 'stages',
    measuredZero: minutes === 0,
    partial: presentCount > 0 && missingCount + invalidCount > 0,
  };
}

export interface CivilSeriesRow {
  date: string;
  value: number | null;
  conflict?: boolean;
  unavailableReason?: 'invalid' | 'missing-duration' | 'invalid-provenance' | 'unknown-timezone';
  partial?: boolean;
  sources?: string[];
  provenanceState?: 'attributed' | 'mixed' | 'unattributed' | 'invalid';
}

export interface CivilSeriesCoverage {
  rows: CivilSeriesRow[];
  measuredDays: number;
  missingDays: number;
  invalidRows: number;
  duplicateRows: number;
  revisedRows?: number;
  conflictRows: number;
  conflictDays: number;
  outsideRows: number;
  totalDays: number;
}

type CivilSeriesPoint = { date?: unknown; avg?: unknown; sum?: unknown; max?: unknown; min?: unknown } & Record<string, unknown>;

export function civilEpoch(date: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const [year, month, day] = date.split('-').map(Number);
  const epoch = Date.UTC(year, month - 1, day);
  const roundtrip = new Date(epoch);
  if (roundtrip.getUTCFullYear() !== year || roundtrip.getUTCMonth() !== month - 1 || roundtrip.getUTCDate() !== day) return null;
  return epoch;
}

function civilFromEpoch(epoch: number): string {
  return new Date(epoch).toISOString().slice(0, 10);
}

export type CivilSeriesAggregation = 'total' | 'average';

export function strictPointValue(
  point: { avg?: unknown; sum?: unknown; max?: unknown; min?: unknown } | null | undefined,
  aggregation: CivilSeriesAggregation = 'average',
): number | null {
  if (!point) return null;
  const values = aggregation === 'total' ? [point.sum, point.avg] : [point.avg, point.sum];
  for (const value of values) {
    if (value === null || value === undefined) continue;
    return validNonNegative(value);
  }
  return null;
}

function hasAnyValueField(point: { avg?: unknown; sum?: unknown; max?: unknown; min?: unknown } | null | undefined): boolean {
  if (!point) return false;
  return point.avg !== null && point.avg !== undefined || point.sum !== null && point.sum !== undefined || point.max !== null && point.max !== undefined || point.min !== null && point.min !== undefined;
}

type TimedCoverage = {
  present: boolean;
  malformed: boolean;
  startMs: number | null;
  endMs: number | null;
};

function timedCoverageOf(record: Record<string, unknown>): TimedCoverage {
  const startPresent = record.start !== null && record.start !== undefined;
  const endPresent = record.end !== null && record.end !== undefined;
  if (!startPresent && !endPresent) return { present: false, malformed: false, startMs: null, endMs: null };
  const startMs = parseQualifiedInstant(record.start);
  const endMs = parseQualifiedInstant(record.end);
  if (startMs === null || endMs === null || endMs <= startMs) return { present: true, malformed: true, startMs, endMs };
  return { present: true, malformed: false, startMs, endMs };
}

export function normalizeCivilSeries(
  points: unknown,
  days: number,
  endDate: string,
  aggregation: CivilSeriesAggregation = 'average',
): CivilSeriesCoverage {
  const endEpoch = civilEpoch(endDate);
  const totalDays = Number.isInteger(days) && days > 0 && endEpoch !== null ? days : 0;
  const malformedContainer = !Array.isArray(points);
  const pointList = Array.isArray(points) ? points : [];
  if (!totalDays || endEpoch === null) {
    return { rows: [], measuredDays: 0, missingDays: 0, invalidRows: malformedContainer ? 1 : pointList.length, duplicateRows: 0, conflictRows: 0, conflictDays: 0, outsideRows: 0, totalDays: 0 };
  }

  const startEpoch = endEpoch - (totalDays - 1) * 86_400_000;
  const provenanceDedupe = dedupeProvenanceRecords(pointList);
  const unresolvedRecordIds = new Set(provenanceDedupe.unresolvedRecordIds);
  const grouped = new Map<string, CivilSeriesPoint[]>();
  let invalidRows = malformedContainer ? 1 : 0;
  let outsideRows = 0;
  for (const point of provenanceDedupe.records) {
    const record = asRecord(point) as CivilSeriesPoint | null;
    if (!record) {
      invalidRows += 1;
      continue;
    }
    const date = typeof record.date === 'string' ? record.date : '';
    const epoch = civilEpoch(date);
    if (epoch === null) {
      invalidRows += 1;
      continue;
    }
    if (epoch < startEpoch || epoch > endEpoch) {
      outsideRows += 1;
      continue;
    }
    const existing = grouped.get(date) ?? [];
    existing.push(record);
    grouped.set(date, existing);
  }

  const rows: CivilSeriesRow[] = [];
  let measuredDays = 0;
  let missingDays = 0;
  let duplicateRows = provenanceDedupe.revisedRecords + provenanceDedupe.duplicateRecords;
  let conflictRows = 0;
  let conflictDays = 0;
  for (let index = 0; index < totalDays; index += 1) {
    const date = civilFromEpoch(startEpoch + index * 86_400_000);
    const group = grouped.get(date) ?? [];
    let candidates: { value: number; timed: TimedCoverage }[] = [];
    let invalidValuesForDay = 0;
    let invalidProvenanceValuesForDay = 0;
    for (const point of group) {
      if (!hasAnyValueField(point)) continue;
      const provenance = provenanceOfRecord(point);
      if (provenance.malformed || (provenance.recordId && unresolvedRecordIds.has(provenance.recordId))) {
        invalidRows += 1;
        invalidValuesForDay += 1;
        invalidProvenanceValuesForDay += 1;
        continue;
      }
      const timed = timedCoverageOf(point);
      if (timed.malformed) {
        invalidRows += 1;
        invalidValuesForDay += 1;
        continue;
      }
      const candidate = strictPointValue(point, aggregation);
      if (candidate === null) {
        invalidRows += 1;
        invalidValuesForDay += 1;
      } else candidates.push({ value: candidate, timed });
    }
    // Exact same timed coverage may arrive as multiple source submissions in
    // large exports. Collapse it before overlap detection so identical duplicate
    // coverage does not turn neighboring disjoint intervals into a false conflict.
    const exactCoverageSeen = new Set<string>();
    let exactCoverageDuplicates = 0;
    candidates = candidates.filter((candidate) => {
      if (!candidate.timed.present || candidate.timed.startMs === null || candidate.timed.endMs === null) return true;
      const key = `${candidate.value}:${candidate.timed.startMs}:${candidate.timed.endMs}`;
      if (exactCoverageSeen.has(key)) {
        exactCoverageDuplicates += 1;
        return false;
      }
      exactCoverageSeen.add(key);
      return true;
    });
    duplicateRows += exactCoverageDuplicates;

    const distinctValues = new Set(candidates.map((candidate) => candidate.value));
    let value: number | null = null;
    let conflict = false;
    let partial = false;
    if (candidates.length === 1) {
      value = candidates[0].value;
    } else if (candidates.length > 1) {
      const allTimed = candidates.every((candidate) => candidate.timed.present && candidate.timed.startMs !== null && candidate.timed.endMs !== null);
      if (allTimed) {
        // Sorted interval sweep: same overlap semantics as pairwise comparison,
        // but linearithmic for large multi-source days.
        const timedCandidates = candidates
          .map((candidate) => candidate.timed)
          .filter((timed) => timed.startMs !== null && timed.endMs !== null)
          .sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0));
        let overlapping = false;
        let furthestEnd = -Infinity;
        for (const timed of timedCandidates) {
          if ((timed.startMs ?? 0) < furthestEnd) {
            overlapping = true;
            break;
          }
          furthestEnd = Math.max(furthestEnd, timed.endMs ?? -Infinity);
        }
        if (overlapping) {
          const first = candidates[0];
          const identicalCoverage = candidates.every((candidate) => candidate.value === first.value && candidate.timed.startMs === first.timed.startMs && candidate.timed.endMs === first.timed.endMs);
          if (identicalCoverage) value = first.value;
          else {
            conflict = true;
            conflictRows += candidates.length;
            conflictDays += 1;
          }
        } else {
          // Documented cross-source aggregate: values explicitly scoped to
          // disjoint source intervals may be combined. Totals are added;
          // averages are duration-weighted. Overlapping coverage never sums.
          partial = true;
          if (aggregation === 'total') {
            value = candidates.reduce((total, candidate) => total + candidate.value, 0);
          } else {
            let weightedTotal = 0;
            let durationTotal = 0;
            for (const candidate of candidates) {
              const durationMs = (candidate.timed.endMs ?? 0) - (candidate.timed.startMs ?? 0);
              weightedTotal += candidate.value * durationMs;
              durationTotal += durationMs;
            }
            value = durationTotal > 0 ? weightedTotal / durationTotal : null;
          }
          if (value === null || !Number.isFinite(value)) {
            value = null;
            invalidRows += candidates.length;
            invalidValuesForDay += candidates.length;
          }
        }
      } else if (distinctValues.size === 1) {
        // Untimed duplicate daily totals that agree are duplicate coverage,
        // not additive measurements.
        value = candidates[0].value;
      } else {
        conflict = true;
        conflictRows += candidates.length;
        conflictDays += 1;
      }
    }
    if (value !== null && invalidValuesForDay > 0) partial = true;
    if (value !== null && candidates.length > 1 && !partial) duplicateRows += candidates.length - 1;
    const invalidOnly = value === null && !conflict && invalidValuesForDay > 0;
    if (value === null && !conflict && !invalidOnly) missingDays += 1;
    else if (value !== null) measuredDays += 1;
    const provenance = provenanceSummary(group);
    rows.push({
      date,
      value,
      ...(conflict ? { conflict: true } : {}),
      ...(partial ? { partial: true } : {}),
      ...(invalidOnly ? { unavailableReason: invalidProvenanceValuesForDay > 0 || provenance.state === 'invalid' ? 'invalid-provenance' as const : 'invalid' as const } : {}),
      ...(provenance.sources.length ? { sources: provenance.sources } : {}),
      ...(provenance.state !== 'unattributed' ? { provenanceState: provenance.state } : {}),
    });
  }

  return { rows, measuredDays, missingDays, invalidRows, duplicateRows, revisedRows: provenanceDedupe.revisedRecords, conflictRows, conflictDays, outsideRows, totalDays };
}

export interface DurationAggregate {
  minutes: number | null;
  measuredCount: number;
  missingCount: number;
  invalidCount: number;
  totalCount: number;
  revisedRecords: number;
  duplicateRecords: number;
}

type ExerciseLike = {
  start?: unknown;
  end?: unknown;
  duration?: unknown;
  activeDuration?: unknown;
} & Record<string, unknown>;

export function parseExerciseDurationSeconds(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^-?\d+(?:\.\d+)?s$/i.test(trimmed)) {
    const seconds = Number(trimmed.slice(0, -1));
    return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
  }
  const iso = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(trimmed);
  if (!iso || !iso.slice(1).some(Boolean)) return null;
  const days = Number(iso[1] ?? 0);
  const hours = Number(iso[2] ?? 0);
  const minutes = Number(iso[3] ?? 0);
  const seconds = Number(iso[4] ?? 0);
  const total = days * 86_400 + hours * 3600 + minutes * 60 + seconds;
  return Number.isFinite(total) && total >= 0 ? total : null;
}

export function exerciseDurationAggregate(entries: unknown): DurationAggregate {
  const malformedContainer = !Array.isArray(entries);
  const inputList = Array.isArray(entries) ? entries : [];
  const provenanceDedupe = dedupeProvenanceRecords(inputList);
  const list = provenanceDedupe.records;
  const recordIdCounts = new Map<string, number>();
  for (const entry of list) {
    const recordId = provenanceOfRecord(entry).recordId;
    if (recordId) recordIdCounts.set(recordId, (recordIdCounts.get(recordId) ?? 0) + 1);
  }
  let secondsTotal = 0;
  let measuredCount = 0;
  let missingCount = 0;
  let invalidCount = malformedContainer ? 1 : 0;
  for (const entry of list) {
    const record = asRecord(entry) as ExerciseLike | null;
    if (!record) {
      invalidCount += 1;
      continue;
    }
    const provenance = provenanceOfRecord(record);
    if (provenance.malformed) {
      invalidCount += 1;
      continue;
    }
    if (provenance.recordId && (recordIdCounts.get(provenance.recordId) ?? 0) > 1) {
      // Exact duplicate submissions collapse earlier. Multiple remaining
      // entries for one record ID are unresolved tied revisions; ordering or
      // summing them would invent provenance.
      invalidCount += 1;
      continue;
    }
    let seconds: number | null = null;
    const rawDuration = record.duration ?? record.activeDuration;
    if (rawDuration !== null && rawDuration !== undefined) {
      seconds = parseExerciseDurationSeconds(rawDuration);
      if (seconds === null) invalidCount += 1;
    } else if (record.start === null || record.start === undefined || record.end === null || record.end === undefined) {
      missingCount += 1;
      continue;
    } else {
      const start = parseQualifiedInstant(record.start);
      const end = parseQualifiedInstant(record.end);
      if (start === null || end === null || end < start) invalidCount += 1;
      else seconds = (end - start) / 1000;
    }
    if (seconds !== null) {
      secondsTotal += seconds;
      measuredCount += 1;
    }
  }
  if (!Number.isFinite(secondsTotal)) {
    invalidCount += measuredCount;
    measuredCount = 0;
    secondsTotal = 0;
  }
  return {
    minutes: measuredCount > 0 ? secondsTotal / 60 : null,
    measuredCount,
    missingCount,
    invalidCount,
    totalCount: malformedContainer ? 1 : inputList.length,
    revisedRecords: provenanceDedupe.revisedRecords,
    duplicateRecords: provenanceDedupe.duplicateRecords,
  };
}

export interface SleepDurationSeriesCoverage {
  rows: CivilSeriesRow[];
  measuredDays: number;
  missingDays: number;
  invalidSessions: number;
  missingDurationSessions: number;
  outsideSessions: number;
  multiSessionDays: number;
  partialDays: number;
  totalSessions: number;
  totalDays: number;
  revisedSessions: number;
  duplicateSessions: number;
  conflictSessions: number;
  conflictDays: number;
  unknownTimezoneSessions: number;
}

type SleepDurationLike = {
  date?: unknown;
  start?: unknown;
  end?: unknown;
  startUtcOffset?: unknown;
  endUtcOffset?: unknown;
  asleepMinutes?: unknown;
  summary?: { minutesAsleep?: unknown } | null;
} & Record<string, unknown>;

function sleepDurationMinutes(record: SleepDurationLike): { state: 'valid' | 'missing' | 'invalid'; value: number | null } {
  const explicitPresent = record.asleepMinutes !== null && record.asleepMinutes !== undefined;
  const summaryPresent = record.summary?.minutesAsleep !== null && record.summary?.minutesAsleep !== undefined;
  if (!explicitPresent && !summaryPresent) return { state: 'missing', value: null };
  const raw = explicitPresent ? record.asleepMinutes : record.summary?.minutesAsleep;
  const minutes = validNonNegative(raw);
  return minutes === null ? { state: 'invalid', value: null } : { state: 'valid', value: minutes };
}

export function sleepRecordCivilDate(value: unknown): { date: string; timezoneUnknown: boolean } {
  const record = asRecord(value) as SleepDurationLike | null;
  if (!record) return { date: '', timezoneUnknown: false };
  const fallbackDate = typeof record.date === 'string' && civilEpoch(record.date) !== null ? record.date : '';
  if (record.end === null || record.end === undefined) return { date: fallbackDate, timezoneUnknown: false };
  const boundaryDate = civilDateFromInstantAndOffset(record.end, record.endUtcOffset);
  return boundaryDate
    ? { date: boundaryDate, timezoneUnknown: false }
    : { date: fallbackDate, timezoneUnknown: true };
}

/** Inclusive civil-date nightly sleep series. Multiple non-overlapping
 * sessions on the same civil date are a documented aggregate of valid recorded
 * asleep minutes. Exact duplicate submissions collapse, a revised record uses
 * its newest qualified update revision, and overlapping valid coverage is an
 * explicit conflict instead of a duplicated sum. Missing, malformed, unknown-timezone,
 * or conflicting portions are counted instead of being treated as zero. */
export function normalizeSleepDurationSeries(
  sessions: unknown,
  days: number,
  endDate: string,
): SleepDurationSeriesCoverage {
  const endEpoch = civilEpoch(endDate);
  const totalDays = Number.isInteger(days) && days > 0 && endEpoch !== null ? days : 0;
  const malformedContainer = !Array.isArray(sessions);
  const sessionList = Array.isArray(sessions) ? sessions : [];
  const empty = {
    rows: [],
    measuredDays: 0,
    missingDays: 0,
    invalidSessions: malformedContainer ? 1 : sessionList.length,
    missingDurationSessions: 0,
    outsideSessions: 0,
    multiSessionDays: 0,
    partialDays: 0,
    totalSessions: malformedContainer ? 1 : sessionList.length,
    totalDays: 0,
    revisedSessions: 0,
    duplicateSessions: 0,
    conflictSessions: 0,
    conflictDays: 0,
    unknownTimezoneSessions: 0,
  };
  if (!totalDays || endEpoch === null) return empty;

  type PreparedSession = {
    record: SleepDurationLike;
    date: string;
    duration: { state: 'valid' | 'missing' | 'invalid'; value: number | null };
    timezoneUnknown: boolean;
    malformedProvenance: boolean;
    startMs: number | null;
    endMs: number | null;
  };

  const startEpoch = endEpoch - (totalDays - 1) * 86_400_000;
  const prepared: PreparedSession[] = [];
  let invalidSessions = malformedContainer ? 1 : 0;
  let outsideSessions = 0;
  let unknownTimezoneSessions = 0;
  const dedupe = dedupeProvenanceRecords(sessionList);
  const unresolvedRecordIds = new Set(dedupe.unresolvedRecordIds);

  for (const session of sessionList) {
    const record = asRecord(session) as SleepDurationLike | null;
    if (!record) {
      invalidSessions += 1;
      continue;
    }
    const civilDate = sleepRecordCivilDate(record);
    const date = civilDate.date;
    const timezoneUnknown = civilDate.timezoneUnknown;
    if (!date || civilEpoch(date) === null) {
      invalidSessions += 1;
      continue;
    }
    const epoch = civilEpoch(date);
    if (epoch === null) {
      invalidSessions += 1;
      continue;
    }
    if (epoch < startEpoch || epoch > endEpoch) {
      outsideSessions += 1;
      continue;
    }
    if (timezoneUnknown) unknownTimezoneSessions += 1;
    prepared.push({
      record,
      date,
      duration: sleepDurationMinutes(record),
      timezoneUnknown,
      malformedProvenance: (() => {
        const provenance = provenanceOfRecord(record);
        return provenance.malformed || (provenance.recordId !== null && unresolvedRecordIds.has(provenance.recordId));
      })(),
      startMs: parseQualifiedInstant(record.start),
      endMs: parseQualifiedInstant(record.end),
    });
  }

  const canonicalRecords = new Set(dedupe.records);
  const canonical = prepared.filter((entry) => canonicalRecords.has(entry.record));

  const grouped = new Map<string, PreparedSession[]>();
  for (const entry of canonical) {
    const group = grouped.get(entry.date) ?? [];
    group.push(entry);
    grouped.set(entry.date, group);
  }

  const rows: CivilSeriesRow[] = [];
  let measuredDays = 0;
  let missingDays = 0;
  let missingDurationSessions = 0;
  let multiSessionDays = 0;
  let partialDays = 0;
  let conflictSessions = 0;
  let conflictDays = 0;
  let exactCoverageDuplicateSessions = 0;

  for (let index = 0; index < totalDays; index += 1) {
    const date = civilFromEpoch(startEpoch + index * 86_400_000);
    const group = grouped.get(date);
    if (!group) {
      missingDays += 1;
      rows.push({ date, value: null });
      continue;
    }

    const provenance = provenanceSummary(group.map((entry) => entry.record));
    const provenanceFields = {
      ...(provenance.sources.length ? { sources: provenance.sources } : {}),
      ...(provenance.state !== 'unattributed' ? { provenanceState: provenance.state } : {}),
    };
    if (group.length > 1) multiSessionDays += 1;

    const malformedProvenanceCount = group.filter((entry) => entry.malformedProvenance).length;
    invalidSessions += malformedProvenanceCount;
    const usableGroup = group.filter((entry) => !entry.malformedProvenance);
    if (usableGroup.length === 0) {
      rows.push({ date, value: null, unavailableReason: 'invalid-provenance', ...provenanceFields });
      continue;
    }

    const unknownTimezoneCount = usableGroup.filter((entry) => entry.timezoneUnknown).length;
    const dateReliableGroup = usableGroup.filter((entry) => !entry.timezoneUnknown);
    if (dateReliableGroup.length === 0) {
      rows.push({ date, value: null, unavailableReason: 'unknown-timezone', ...provenanceFields });
      continue;
    }

    // Exact same timed sleep coverage can arrive as multiple source submissions.
    // Count that coverage once before overlap detection, while differing
    // overlapping coverage remains an explicit conflict.
    const exactCoverageSeen = new Set<string>();
    const coverageGroup = usableGroup.filter((entry) => {
      if (entry.duration.state !== 'valid' || entry.duration.value === null || entry.startMs === null || entry.endMs === null || entry.endMs <= entry.startMs) return true;
      const key = `${entry.duration.value}:${entry.startMs}:${entry.endMs}`;
      if (exactCoverageSeen.has(key)) {
        exactCoverageDuplicateSessions += 1;
        return false;
      }
      exactCoverageSeen.add(key);
      return true;
    });

    const timedValidIndexes = coverageGroup
      .map((entry, entryIndex) => ({ entry, entryIndex }))
      .filter(({ entry }) => entry.duration.state === 'valid' && entry.startMs !== null && entry.endMs !== null && entry.endMs > entry.startMs);
    // Sorted interval sweep marks every interval participating in overlap
    // without quadratic pairwise work on large multi-source days.
    const overlapping = new Set<number>();
    const sortedTimed = [...timedValidIndexes].sort((a, b) => (a.entry.startMs ?? 0) - (b.entry.startMs ?? 0));
    let furthestEnd = -Infinity;
    let furthestIndex = -1;
    for (const item of sortedTimed) {
      const start = item.entry.startMs ?? 0;
      const end = item.entry.endMs ?? -Infinity;
      if (start < furthestEnd) {
        overlapping.add(item.entryIndex);
        if (furthestIndex >= 0) overlapping.add(furthestIndex);
      }
      if (end > furthestEnd) {
        furthestEnd = end;
        furthestIndex = item.entryIndex;
      }
    }
    if (overlapping.size > 0) {
      conflictSessions += overlapping.size;
      conflictDays += 1;
      rows.push({ date, value: null, conflict: true, ...provenanceFields });
      continue;
    }

    let validTotal = 0;
    let validCount = 0;
    let missing = 0;
    let invalid = 0;
    const reliableCoverageGroup = coverageGroup.filter((entry) => !entry.timezoneUnknown);
    for (const entry of reliableCoverageGroup) {
      if (entry.duration.state === 'valid' && entry.duration.value !== null) {
        validTotal += entry.duration.value;
        validCount += 1;
      } else if (entry.duration.state === 'invalid') {
        invalid += 1;
      } else {
        missing += 1;
      }
    }
    missingDurationSessions += missing;
    invalidSessions += invalid;
    if (validCount > 0 && !Number.isFinite(validTotal)) {
      invalidSessions += validCount;
      invalid += validCount;
      validTotal = 0;
      validCount = 0;
    }
    const hasValid = validCount > 0;
    const partial = hasValid && (missing > 0 || invalid > 0 || malformedProvenanceCount > 0 || unknownTimezoneCount > 0);
    if (partial) partialDays += 1;
    if (hasValid) {
      measuredDays += 1;
      rows.push({ date, value: validTotal, ...(partial ? { partial: true } : {}), ...provenanceFields });
    } else {
      if (invalid === 0) missingDays += 1;
      rows.push({ date, value: null, unavailableReason: invalid > 0 ? 'invalid' : 'missing-duration', ...provenanceFields });
    }
  }

  return {
    rows,
    measuredDays,
    missingDays,
    invalidSessions,
    missingDurationSessions,
    outsideSessions,
    multiSessionDays,
    partialDays,
    totalSessions: malformedContainer ? 1 : sessionList.length,
    totalDays,
    revisedSessions: dedupe.revisedRecords,
    duplicateSessions: dedupe.duplicateRecords + exactCoverageDuplicateSessions,
    conflictSessions,
    conflictDays,
    unknownTimezoneSessions,
  };
}
