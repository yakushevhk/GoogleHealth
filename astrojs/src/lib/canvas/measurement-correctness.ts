/** Measurement-coverage helpers shared by Health Canvas renderers.
 * They preserve absent, invalid, duplicate and true-zero measurements instead
 * of collapsing them into plausible zeroes. No clinical interpretation lives here.
 */
import { parseNumber } from './core';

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
  stages?: unknown[] | null;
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

  const awakeStages = (session.stages ?? []).filter((stage) => {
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

function civilEpoch(date: string): number | null {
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

export function strictPointValue(point: { avg?: unknown; sum?: unknown; max?: unknown; min?: unknown } | null | undefined): number | null {
  if (!point) return null;
  for (const value of [point.avg, point.sum, point.max, point.min]) {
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
  points: unknown[],
  days: number,
  endDate: string,
): CivilSeriesCoverage {
  const endEpoch = civilEpoch(endDate);
  const totalDays = Number.isInteger(days) && days > 0 && endEpoch !== null ? days : 0;
  if (!totalDays || endEpoch === null) {
    return { rows: [], measuredDays: 0, missingDays: 0, invalidRows: points.length, duplicateRows: 0, conflictRows: 0, conflictDays: 0, outsideRows: 0, totalDays: 0 };
  }

  const startEpoch = endEpoch - (totalDays - 1) * 86_400_000;
  const grouped = new Map<string, CivilSeriesPoint[]>();
  let invalidRows = 0;
  let outsideRows = 0;
  for (const point of points) {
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
    for (const point of group) {
      if (!hasAnyValueField(point)) continue;
      const candidate = strictPointValue(point);
      if (candidate === null) invalidRows += 1;
      else validValues.push(candidate);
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
    if (value === null && !conflict) missingDays += 1;
    else if (value !== null) measuredDays += 1;
    rows.push(conflict ? { date, value, conflict: true } : { date, value });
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

export function exerciseDurationAggregate(entries: Array<ExerciseLike | null | undefined> | null | undefined): DurationAggregate {
  const list = entries ?? [];
  let secondsTotal = 0;
  let measuredCount = 0;
  let missingCount = 0;
  let invalidCount = 0;
  for (const entry of list) {
    const record = asRecord(entry) as ExerciseLike | null;
    if (!record) {
      invalidCount += 1;
      continue;
    }
    let seconds: number | null = null;
    if (record.duration !== null && record.duration !== undefined) {
      seconds = parseExerciseDurationSeconds(record.duration);
      if (seconds === null) invalidCount += 1;
    } else if (record.start === null || record.start === undefined || record.end === null || record.end === undefined) {
      missingCount += 1;
      continue;
    } else {
      const start = typeof record.start === 'string' ? Date.parse(record.start) : Number.NaN;
      const end = typeof record.end === 'string' ? Date.parse(record.end) : Number.NaN;
      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) invalidCount += 1;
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
    totalCount: list.length,
  };
}
