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
  unavailableReason?: 'invalid' | 'missing-duration';
  partial?: boolean;
}

export interface CivilSeriesCoverage {
  rows: CivilSeriesRow[];
  measuredDays: number;
  missingDays: number;
  invalidRows: number;
  duplicateRows: number;
  conflictRows: number;
  conflictDays: number;
  outsideRows: number;
  totalDays: number;
}

type CivilSeriesPoint = { date?: unknown; avg?: unknown; sum?: unknown; max?: unknown; min?: unknown };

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
  const grouped = new Map<string, CivilSeriesPoint[]>();
  let invalidRows = malformedContainer ? 1 : 0;
  let outsideRows = 0;
  for (const point of pointList) {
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
  let duplicateRows = 0;
  let conflictRows = 0;
  let conflictDays = 0;
  for (let index = 0; index < totalDays; index += 1) {
    const date = civilFromEpoch(startEpoch + index * 86_400_000);
    const group = grouped.get(date) ?? [];
    duplicateRows += Math.max(0, group.length - 1);
    const validValues: number[] = [];
    let invalidValuesForDay = 0;
    for (const point of group) {
      if (!hasAnyValueField(point)) continue;
      const candidate = strictPointValue(point, aggregation);
      if (candidate === null) {
        invalidRows += 1;
        invalidValuesForDay += 1;
      } else validValues.push(candidate);
    }
    const distinctValues = new Set(validValues);
    let value: number | null = null;
    let conflict = false;
    if (distinctValues.size === 1) value = validValues[0];
    else if (distinctValues.size > 1) {
      conflict = true;
      conflictRows += validValues.length;
      conflictDays += 1;
    }
    const invalidOnly = value === null && !conflict && invalidValuesForDay > 0;
    if (value === null && !conflict && !invalidOnly) missingDays += 1;
    else if (value !== null) measuredDays += 1;
    rows.push({
      date,
      value,
      ...(conflict ? { conflict: true } : {}),
      ...(invalidOnly ? { unavailableReason: 'invalid' as const } : {}),
    });
  }

  return { rows, measuredDays, missingDays, invalidRows, duplicateRows, conflictRows, conflictDays, outsideRows, totalDays };
}

export interface DurationAggregate {
  minutes: number | null;
  measuredCount: number;
  missingCount: number;
  invalidCount: number;
  totalCount: number;
}

type ExerciseLike = {
  start?: unknown;
  end?: unknown;
  duration?: unknown;
  activeDuration?: unknown;
};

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
  const list = Array.isArray(entries) ? entries : [];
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
    totalCount: malformedContainer ? 1 : list.length,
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
}

type SleepDurationLike = {
  date?: unknown;
  asleepMinutes?: unknown;
  summary?: { minutesAsleep?: unknown } | null;
};

function sleepDurationMinutes(record: SleepDurationLike): { state: 'valid' | 'missing' | 'invalid'; value: number | null } {
  const explicitPresent = record.asleepMinutes !== null && record.asleepMinutes !== undefined;
  const summaryPresent = record.summary?.minutesAsleep !== null && record.summary?.minutesAsleep !== undefined;
  if (!explicitPresent && !summaryPresent) return { state: 'missing', value: null };
  const raw = explicitPresent ? record.asleepMinutes : record.summary?.minutesAsleep;
  const minutes = validNonNegative(raw);
  return minutes === null ? { state: 'invalid', value: null } : { state: 'valid', value: minutes };
}

/** Inclusive civil-date nightly sleep series. Multiple sessions on the same
 * civil date are a documented aggregate of valid recorded asleep minutes;
 * missing or malformed portions are counted instead of being treated as zero. */
export function normalizeSleepDurationSeries(
  sessions: unknown,
  days: number,
  endDate: string,
): SleepDurationSeriesCoverage {
  const endEpoch = civilEpoch(endDate);
  const totalDays = Number.isInteger(days) && days > 0 && endEpoch !== null ? days : 0;
  const malformedContainer = !Array.isArray(sessions);
  const sessionList = Array.isArray(sessions) ? sessions : [];
  if (!totalDays || endEpoch === null) {
    return { rows: [], measuredDays: 0, missingDays: 0, invalidSessions: malformedContainer ? 1 : sessionList.length, missingDurationSessions: 0, outsideSessions: 0, multiSessionDays: 0, partialDays: 0, totalSessions: malformedContainer ? 1 : sessionList.length, totalDays: 0 };
  }

  const startEpoch = endEpoch - (totalDays - 1) * 86_400_000;
  const grouped = new Map<string, { valid: number[]; missing: number; invalid: number; count: number }>();
  let invalidSessions = malformedContainer ? 1 : 0;
  let missingDurationSessions = 0;
  let outsideSessions = 0;
  for (const session of sessionList) {
    const record = asRecord(session) as SleepDurationLike | null;
    const date = typeof record?.date === 'string' ? record.date : '';
    const epoch = civilEpoch(date);
    if (!record || epoch === null) {
      invalidSessions += 1;
      continue;
    }
    if (epoch < startEpoch || epoch > endEpoch) {
      outsideSessions += 1;
      continue;
    }
    const group = grouped.get(date) ?? { valid: [], missing: 0, invalid: 0, count: 0 };
    group.count += 1;
    const duration = sleepDurationMinutes(record);
    if (duration.state === 'valid' && duration.value !== null) group.valid.push(duration.value);
    else if (duration.state === 'invalid') group.invalid += 1;
    else group.missing += 1;
    grouped.set(date, group);
  }

  const rows: CivilSeriesRow[] = [];
  let measuredDays = 0;
  let missingDays = 0;
  let multiSessionDays = 0;
  let partialDays = 0;
  for (let index = 0; index < totalDays; index += 1) {
    const date = civilFromEpoch(startEpoch + index * 86_400_000);
    const group = grouped.get(date);
    if (!group) {
      missingDays += 1;
      rows.push({ date, value: null });
      continue;
    }
    if (group.count > 1) multiSessionDays += 1;
    missingDurationSessions += group.missing;
    invalidSessions += group.invalid;
    const total = group.valid.reduce((sum, minutes) => sum + minutes, 0);
    if (group.valid.length > 0 && !Number.isFinite(total)) {
      invalidSessions += group.valid.length;
      group.invalid += group.valid.length;
      group.valid = [];
    }
    const hasValid = group.valid.length > 0;
    const partial = hasValid && (group.missing > 0 || group.invalid > 0);
    if (partial) partialDays += 1;
    if (hasValid) {
      measuredDays += 1;
      rows.push({ date, value: total, ...(partial ? { partial: true } : {}) });
    } else {
      if (group.invalid === 0) missingDays += 1;
      rows.push({ date, value: null, unavailableReason: group.invalid > 0 ? 'invalid' : 'missing-duration' });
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
  };
}
