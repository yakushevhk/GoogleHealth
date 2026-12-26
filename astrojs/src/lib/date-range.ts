/**
 * Shared flexible date-range parsing for dashboard API routes.
 *
 * Contract:
 * - startDate/start + endDate/end define an explicit inclusive range;
 * - endDate/end anchor days/weeks/preset when those are present; without a range
 *   size they remain the legacy single-day end anchor, while date anchors defaults;
 * - preset=today|yesterday|this-week|last-week|this-month|last-month|7d|14d|30d|90d;
 * - weeks=N means a trailing N*7-day inclusive range;
 * - days=N means a trailing N-day inclusive range;
 * - date remains the backwards-compatible end-date anchor used by older clients.
 *
 * All ranges are inclusive at both ends for API consumers. `endExclusive` is
 * provided because Google list/rollup filters consistently use [start, end).
 */
import { addDays, nextDay, todayLocal } from './filters';

export interface FlexibleDateRange {
  startDate: string;
  endDate: string;
  endExclusive: string;
  days: number;
  source: 'explicit' | 'preset' | 'weeks' | 'days' | 'default';
  preset?: string;
}

export interface RangeParseOptions {
  defaultDays?: number;
  maxDays?: number;
  today?: string;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Strict YYYY-MM-DD plus a real calendar date (rejects 2026-02-30). */
export function isRealDate(date: string): boolean {
  if (!DAY_RE.test(date)) return false;
  const [y, m, d] = date.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}

/** Inclusive day count for valid ISO date strings; negative when reversed. */
export function inclusiveDays(startDate: string, endDate: string): number {
  return Math.floor((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000) + 1;
}

function weekStart(date: string): string {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((dow + 6) % 7));
}

function monthStart(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

function namedPreset(preset: string, today: string): { startDate: string; endDate: string } | null {
  switch (preset) {
    case 'today': return { startDate: today, endDate: today };
    case 'yesterday': {
      const d = addDays(today, -1);
      return { startDate: d, endDate: d };
    }
    case 'this-week': return { startDate: weekStart(today), endDate: today };
    case 'last-week': {
      const end = addDays(weekStart(today), -1);
      return { startDate: addDays(end, -6), endDate: end };
    }
    case 'this-month': return { startDate: monthStart(today), endDate: today };
    case 'last-month': {
      const end = addDays(monthStart(today), -1);
      return { startDate: monthStart(end), endDate: end };
    }
    case '7d': return { startDate: addDays(today, -6), endDate: today };
    case '14d': return { startDate: addDays(today, -13), endDate: today };
    case '30d': return { startDate: addDays(today, -29), endDate: today };
    case '90d': return { startDate: addDays(today, -89), endDate: today };
    default: return null;
  }
}

function positiveInt(raw: string | null): number | null {
  if (raw === null) return null;
  if (!/^\d+$/.test(raw)) return Number.NaN;
  return Number(raw);
}

/**
 * Parse flexible range parameters or return a precise validation error.
 * Explicit start/end intentionally wins over preset/days so old and new clients
 * cannot accidentally create two competing interpretations of one request.
 */
export function parseFlexibleRange(
  params: URLSearchParams,
  opts: RangeParseOptions = {},
): { range?: FlexibleDateRange; error?: string } {
  const defaultDays = opts.defaultDays ?? 30;
  const maxDays = opts.maxDays ?? 180;
  const today = opts.today ?? todayLocal();
  const anchor = params.get('endDate') ?? params.get('end') ?? params.get('date') ?? today;
  const explicitStart = params.get('startDate') ?? params.get('start');
  const hasExplicitEndAnchor = params.has('endDate') || params.has('end');
  const hasRangeSize = params.has('preset') || params.has('weeks') || params.has('days');
  let startDate: string;
  let endDate: string;
  let source: FlexibleDateRange['source'] = 'default';
  let presetName: string | undefined;

  if (explicitStart) {
    if (!isRealDate(anchor)) return { error: 'endDate must be a valid YYYY-MM-DD date' };
    endDate = anchor;
    startDate = explicitStart;
    source = 'explicit';
  } else if (hasExplicitEndAnchor && !hasRangeSize) {
    // Backwards compatibility: before endDate became a trailing-range anchor,
    // endDate/end without startDate meant exactly that one civil day. The newer
    // trailing behavior is enabled only by an explicit days/weeks/preset size.
    if (!isRealDate(anchor)) return { error: 'endDate must be a valid YYYY-MM-DD date' };
    endDate = anchor;
    startDate = endDate;
    source = 'explicit';
  } else if (params.has('preset')) {
    const preset = params.get('preset') ?? '';
    const named = namedPreset(preset, anchor);
    if (!named) return { error: 'preset must be today, yesterday, this-week, last-week, this-month, last-month, 7d, 14d, 30d, or 90d' };
    ({ startDate, endDate } = named);
    source = 'preset';
    presetName = preset;
  } else {
    if (!isRealDate(anchor)) return { error: 'date must be a valid YYYY-MM-DD date' };
    endDate = anchor;
    const weeks = positiveInt(params.get('weeks'));
    const days = positiveInt(params.get('days'));
    if (weeks !== null && Number.isNaN(weeks)) return { error: 'weeks must be a positive integer' };
    if (days !== null && Number.isNaN(days)) return { error: 'days must be a positive integer' };
    let count = defaultDays;
    if (weeks !== null) {
      count = weeks * 7;
      source = 'weeks';
    } else if (days !== null) {
      count = days;
      source = 'days';
    }
    if (!Number.isFinite(count) || count < 1) return { error: 'range length must be at least 1 day' };
    if (count > maxDays) return { error: `date range must be at most ${maxDays} days` };
    startDate = addDays(endDate, -(count - 1));
  }

  if (!isRealDate(startDate)) return { error: 'startDate must be a valid YYYY-MM-DD date' };
  if (!isRealDate(endDate)) return { error: 'endDate must be a valid YYYY-MM-DD date' };
  const count = inclusiveDays(startDate, endDate);
  if (count < 1) return { error: 'startDate must be on or before endDate' };
  if (count > maxDays) return { error: `date range must be at most ${maxDays} days` };

  return {
    range: {
      startDate,
      endDate,
      endExclusive: nextDay(endDate),
      days: count,
      source,
      ...(presetName ? { preset: presetName } : {}),
    },
  };
}
