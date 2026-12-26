/**
 * Shared client rendering helpers for the Health Canvas dashboard.
 *
 * These helpers consume the existing same-origin dashboard APIs only. They do
 * not infer health status, diagnose, or turn missing measurements into zeroes.
 */
import type { DaySummary, PairedDevice, SleepSession } from '@lib/gh-types';
import { esc, fetchJson, getDate } from '@lib/ui';

export interface HistoryPoint {
  date: string;
  sum?: number;
  avg?: number;
  min?: number;
  max?: number;
  zones?: Record<string, number>;
  start?: string;
  end?: string;
  recordName?: string;
  dataSource?: unknown;
  createTime?: string;
  updateTime?: string;
}

export interface ExerciseHistorySession {
  date: string;
  start: string | null;
  end: string | null;
  seconds: number | null;
  activeDuration?: string | null;
  type: string | null;
  name: string | null;
  metrics?: {
    caloriesKcal?: number;
    distanceMillimeters?: number;
    steps?: string;
    averageHeartRateBeatsPerMinute?: string;
    activeZoneMinutes?: string;
  } | null;
  recordName?: string;
  dataSource?: unknown;
  createTime?: string;
  updateTime?: string;
}

export interface SleepHistorySession extends SleepSession {
  date: string;
  seconds?: number | null;
  asleepMinutes?: number | null;
  awakeMinutes?: number | null;
  minutesInSleepPeriod?: number | null;
  stagesSummary?: { type: string; minutes: string; count: string }[] | null;
  recordName?: string;
  dataSource?: unknown;
  createTime?: string;
  updateTime?: string;
}

interface HistoryResponse {
  points?: HistoryPoint[];
  sessions?: ExerciseHistorySession[] | SleepHistorySession[];
  startDate?: string;
  endDate?: string;
  error?: string;
}

export interface SampleResponse {
  points?: { time: string; value?: number; dataSource?: unknown }[];
}

export function locale(): string {
  return typeof document !== 'undefined' && document.documentElement.lang?.startsWith('ru') ? 'ru-RU' : 'en-US';
}

export function uiText(en: string, ru: string): string {
  return locale() === 'ru-RU' ? ru : en;
}

export function numberText(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(locale(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function dateText(date: string): string {
  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return new Intl.DateTimeFormat(locale(), { month: 'short', day: 'numeric' }).format(parsed);
}

export function longDateText(date: string): string {
  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return new Intl.DateTimeFormat(locale(), { weekday: 'long', month: 'long', day: 'numeric' }).format(parsed);
}

export function timeText(iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso === '') return '—';
  const epoch = parseQualifiedInstant(iso);
  if (epoch === null) return uiText('time unavailable: unknown or missing timezone', 'время недоступно: неизвестный или отсутствующий часовой пояс');
  return new Intl.DateTimeFormat(locale(), { hour: 'numeric', minute: '2-digit' }).format(new Date(epoch));
}

export function minutesText(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—';
  const rounded = Math.round(minutes);
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  const ru = locale() === 'ru-RU';
  if (!hours) return ru ? `${mins} мин` : `${mins} min`;
  if (ru) return mins ? `${hours} ч ${mins} мин` : `${hours} ч`;
  return mins ? `${hours} h ${mins} min` : `${hours} h`;
}

export function secondsText(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—';
  return minutesText(seconds / 60);
}

export function stageText(type: string): string {
  const normalized = type.toUpperCase();
  const ru = locale() === 'ru-RU';
  const names: Record<string, [string, string]> = {
    AWAKE: ['Awake', 'бодрствование'],
    REM: ['REM', 'БДГ'],
    LIGHT: ['Light', 'лёгкий'],
    DEEP: ['Deep', 'глубокий'],
    ASLEEP: ['Asleep', 'сон'],
    OUT_OF_BED: ['Out of bed', 'вне кровати'],
    UNKNOWN: ['Unknown', 'неизвестно'],
  };
  const pair = names[normalized] ?? [type.toLowerCase(), type.toLowerCase()];
  return ru ? pair[1] : pair[0];
}

export function kilometers(millimeters: number | null | undefined): number | null {
  if (millimeters === null || millimeters === undefined || !Number.isFinite(millimeters)) return null;
  return millimeters / 1_000_000;
}

export function kilograms(grams: number | null | undefined): number | null {
  if (grams === null || grams === undefined || !Number.isFinite(grams)) return null;
  return grams / 1000;
}

export function parseNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/** Parse only RFC3339/ISO timestamps with explicit time and UTC offset.
 * Date-only and timezone-less strings are rejected because their meaning would
 * depend on the runtime timezone and DST rules rather than the source offset. */
export function parseQualifiedInstant(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})[tT](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?([zZ]|[+-]\d{2}:\d{2})$/.exec(trimmed);
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, fraction = '', zone] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null;
  const civil = Date.UTC(year, month - 1, day);
  const roundtrip = new Date(civil);
  if (roundtrip.getUTCFullYear() !== year || roundtrip.getUTCMonth() !== month - 1 || roundtrip.getUTCDate() !== day) return null;
  if (zone !== 'Z' && zone !== 'z') {
    const offsetMatch = /^([+-])(\d{2}):(\d{2})$/.exec(zone);
    if (!offsetMatch || Number(offsetMatch[2]) > 23 || Number(offsetMatch[3]) > 59) return null;
  }
  const normalized = `${yearText}-${monthText}-${dayText}T${hourText}:${minuteText}:${secondText}${fraction ? `.${fraction}` : ''}${zone === 'z' ? 'Z' : zone}`;
  const epoch = Date.parse(normalized);
  return Number.isFinite(epoch) ? epoch : null;
}

/** Return the first numeric leaf, preferring explicit key names.
 * Dashboard endpoints normalize some rollups to scalars while other mock/API
 * paths retain nested upstream-shaped objects; this helper accepts both. */
export function deepNumber(value: unknown, preferredKeys: string[] = []): number | null {
  const direct = parseNumber(value);
  if (direct !== null) return direct;
  if (!value || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const nested = deepNumber(item, preferredKeys);
      if (nested !== null) return nested;
    }
    return null;
  }
  const record = value as Record<string, unknown>;
  for (const key of preferredKeys) {
    if (key in record) {
      const nested = deepNumber(record[key], preferredKeys);
      if (nested !== null) return nested;
    }
  }
  for (const nestedValue of Object.values(record)) {
    const nested = deepNumber(nestedValue, preferredKeys);
    if (nested !== null) return nested;
  }
  return null;
}

export function firstNumber(record: Record<string, unknown> | undefined, keys: string[]): number | null {
  if (!record) return null;
  for (const key of keys) {
    const value = parseNumber(record[key]);
    if (value !== null) return value;
  }
  return null;
}

function invalidResponse(label: string): Error {
  return new Error(`Invalid structured ${label} response`);
}

function invalidResponseMessage(label: string): string {
  return invalidResponse(label).message;
}

function validateHistoryBody(type: string, body: unknown): string | null {
  const sessionType = type === 'sleep' || type === 'exercise';
  const candidate = body as HistoryResponse;
  return (sessionType ? Array.isArray(candidate?.sessions) : Array.isArray(candidate?.points)) ? null : invalidResponseMessage('history');
}

export async function history(type: string, days: number, endDate = getDate()): Promise<HistoryResponse> {
  const body = await fetchJson<HistoryResponse>(`/api/history?type=${encodeURIComponent(type)}&days=${days}&date=${encodeURIComponent(endDate)}`, {
    validate: (candidate) => validateHistoryBody(type, candidate),
  });
  if (validateHistoryBody(type, body)) throw invalidResponse('history');
  return body;
}

export async function samples(type: string, days: number, endDate = getDate()): Promise<SampleResponse> {
  const validate = (candidate: unknown): string | null => Array.isArray((candidate as SampleResponse)?.points) ? null : invalidResponseMessage('samples');
  const body = await fetchJson<SampleResponse>(`/api/samples?type=${encodeURIComponent(type)}&days=${days}&date=${encodeURIComponent(endDate)}`, { validate });
  if (validate(body)) throw invalidResponse('samples');
  return body;
}

export async function summary(date = getDate()): Promise<DaySummary> {
  const validate = (candidate: unknown): string | null => {
    const body = candidate as DaySummary;
    if (!body || typeof body.date !== 'string') return invalidResponseMessage('summary');
    if (body.date !== date) return `Summary response date ${body.date} does not match selected date ${date}`;
    return null;
  };
  const body = await fetchJson<DaySummary>(`/api/summary?date=${encodeURIComponent(date)}`, { bypassCache: true, validate });
  if (validate(body)) throw invalidResponse('summary');
  return body;
}

export async function devices(): Promise<PairedDevice[]> {
  const validate = (candidate: unknown): string | null => Array.isArray((candidate as { pairedDevices?: PairedDevice[] })?.pairedDevices) ? null : invalidResponseMessage('devices');
  const body = await fetchJson<{ pairedDevices?: PairedDevice[] }>('/api/devices', { validate });
  if (validate(body) || !Array.isArray(body.pairedDevices)) throw invalidResponse('devices');
  return body.pairedDevices;
}

export function freshness(device?: PairedDevice): string {
  const iso = device?.lastSyncTime;
  if (!iso) return uiText('sync time unavailable', 'время синхронизации недоступно');
  const epoch = parseQualifiedInstant(iso);
  if (epoch === null) return uiText('sync time unavailable: unknown or missing timezone', 'время синхронизации недоступно: неизвестный или отсутствующий часовой пояс');
  const diffMs = Date.now() - epoch;
  if (diffMs < 0) return uiText('sync time is in the future', 'время синхронизации в будущем');
  const diffMinutes = Math.floor(diffMs / 60_000);
  if (diffMinutes < 1) return uiText('synced just now', 'синхронизировано только что');
  if (diffMinutes < 60) return uiText(`synced ${diffMinutes} min ago`, `синхронизировано ${diffMinutes} мин назад`);
  const hours = Math.floor(diffMinutes / 60);
  if (hours < 24) return uiText(`synced ${hours} h ago`, `синхронизировано ${hours} ч назад`);
  const days = Math.floor(hours / 24);
  const stalePrefix = uiText('stale · ', 'устарело · ');
  if (days < 7) return `${stalePrefix}${uiText(`synced ${days} d ago`, `синхронизировано ${days} дн назад`)}`;
  const stamp = new Intl.DateTimeFormat(locale(), { month: 'short', day: 'numeric' }).format(new Date(epoch));
  return `${stalePrefix}${uiText(`synced ${stamp}`, `синхронизировано ${stamp}`)}`;
}

export function sourceName(device?: PairedDevice): string {
  if (!device) return 'Google Health API';
  const fallback = [device.manufacturer, device.model].filter(Boolean).join(' ');
  return device.deviceDisplayName ?? device.displayName ?? device.deviceVersion ?? (fallback || 'Google Health API');
}

/** Truthful account/source label: paired-device sync metadata is not proof
 * that an individual measurement came from that device, so phrase it as API
 * data plus latest paired-device sync rather than per-metric attribution. */
export function connectionSource(device?: PairedDevice): string {
  if (!device) return uiText('Google Health API · sync time unavailable', 'Google Health API · время синхронизации недоступно');
  return `Google Health API · ${freshness(device)}`;
}

export function setMetric(id: string, value: string | number | null, meta: string, source?: string): void {
  const card = document.querySelector<HTMLElement>(`[data-metric-card="${id}"]`);
  if (!card) return;
  const valueEl = card.querySelector<HTMLElement>('[data-value]');
  const metaEl = card.querySelector<HTMLElement>('[data-meta]');
  const sourceEls = [...card.querySelectorAll<HTMLElement>('[data-source]')];
  if (valueEl) {
    valueEl.textContent = value === null || value === undefined || value === '' ? uiText('No data', 'Нет данных') : String(value);
    valueEl.dataset.state = value === null || value === undefined || value === '' ? 'missing' : 'value';
  }
  if (metaEl) metaEl.textContent = meta;
  if (source) {
    for (const sourceEl of sourceEls) {
      sourceEl.textContent = source;
      sourceEl.title = source;
    }
  }
}

export function setInlineRetry(selector: string, retry?: () => void): void {
  const button = document.querySelector<HTMLButtonElement>(selector);
  if (!button) return;
  button.hidden = !retry;
  button.onclick = retry ?? null;
}

export function setMetricRetry(id: string, retry?: () => void): void {
  const card = document.querySelector<HTMLElement>(`[data-metric-card="${id}"]`);
  const button = card?.querySelector<HTMLButtonElement>('[data-card-retry]');
  if (!button) return;
  button.hidden = !retry;
  button.onclick = retry ?? null;
}

export function renderSummaryList(id: string, rows: [string, string][]): void {
  const host = document.getElementById(id);
  if (!host) return;
  host.innerHTML = rows.length
    ? rows.map(([term, value]) => `<div><dt>${esc(term)}</dt><dd>${esc(value)}</dd></div>`).join('')
    : `<div><dt>${esc(uiText('No data', 'Нет данных'))}</dt><dd>${esc(uiText('No measurements in this range', 'Нет измерений в этом диапазоне'))}</dd></div>`;
}

export function chartEmpty(
  message = uiText('No measurements in this range', 'Нет измерений в этом диапазоне'),
  title = uiText('No data', 'Нет данных'),
): string {
  return `<div class="chart-empty" role="status"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 17h16M6 14l4-5 3 3 5-8"/><path d="M4 5v14h16"/></svg><strong>${esc(title)}</strong><span>${esc(message)}</span></div>`;
}

export interface ChartRow {
  label: string;
  value: number | null | undefined;
  status?: string;
  partial?: boolean;
  source?: string;
}


/** Padded, rounded y-axis scale. Measurements that cannot be negative keep a
 * zero baseline so an actual zero series is not visually confused with missing
 * data or a symmetric negative/positive chart. */
export function trendScale(values: number[]): { min: number; max: number } {
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    min -= Math.max(1, Math.abs(min) * 0.08);
    max += Math.max(1, Math.abs(max) * 0.08);
  }
  const pad = (max - min) * 0.12;
  min -= pad;
  max += pad;
  const roughStep = Math.max((max - min) / 2, Number.EPSILON);
  const power = 10 ** Math.floor(Math.log10(roughStep));
  const stepMultiple = [1, 2, 5, 10].find((multiple) => roughStep <= multiple * power) ?? 10;
  const niceStep = stepMultiple * power;
  min = Math.floor(min / niceStep) * niceStep;
  max = Math.ceil(max / niceStep) * niceStep;
  if (min < 0 && Math.min(...values) >= 0) min = 0;
  return { min, max };
}

function chartFocusItems(host: HTMLElement): SVGElement[] {
  return [...host.querySelectorAll<SVGElement>('[data-chart-point]')];
}

function chartKeyboardHint(): string {
  return uiText('Use arrow keys, Home and End to inspect exact values.', 'Используйте стрелки, Home и End для просмотра точных значений.');
}

function setInteractiveChartAria(host: HTMLElement, base: string): void {
  host.dataset.chartBaseAria = base;
  host.setAttribute('aria-label', `${base}. ${chartKeyboardHint()}`);
}

function installChartKeyboardNavigation(host: HTMLElement): void {
  if (!host.dataset.chartKeyboard) {
    host.dataset.chartKeyboard = 'true';
    host.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
      const items = chartFocusItems(host);
      if (!items.length) return;
      event.preventDefault();
      event.stopPropagation();
      const active = document.activeElement instanceof SVGElement ? document.activeElement : null;
      let index = active ? items.indexOf(active) : -1;
      if (index < 0) index = Number(host.dataset.chartActiveIndex ?? -1);
      if (index >= items.length) index = items.length - 1;
      const next = event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
            ? Math.max(0, (index < 0 ? 0 : index) - 1)
            : Math.min(items.length - 1, (index < 0 ? -1 : index) + 1);
      host.dataset.chartActiveIndex = String(next);
      items[next].focus();
      const output = host.closest('section, article')?.querySelector<HTMLOutputElement>('.chart-exact-value');
      const exact = items[next].getAttribute('aria-label');
      if (output && exact) output.textContent = exact;
    });
  }
  host.setAttribute('tabindex', '0');
}

function disableChartKeyboardNavigation(host: HTMLElement): void {
  host.removeAttribute('tabindex');
  delete host.dataset.chartActiveIndex;
}

function bindExactChartValues(host: HTMLElement): void {

  const scope = host.closest('section, article');
  const output = scope?.querySelector<HTMLOutputElement>('.chart-exact-value');
  if (!output) return;
  const idle = output.dataset.idle ?? output.textContent ?? '';
  output.dataset.idle = idle;
  for (const point of host.querySelectorAll<SVGElement>('[aria-label]')) {
    const exact = point.getAttribute('aria-label') ?? '';
    const show = (): void => { output.textContent = exact; };
    const clear = (): void => { output.textContent = idle; };
    point.addEventListener('mouseenter', show);
    point.addEventListener('pointerdown', () => {
      show();
      point.focus();
    });
    point.addEventListener('focus', show);
    point.addEventListener('focusin', show);
    point.addEventListener('mouseleave', clear);
    point.addEventListener('blur', clear);
    point.addEventListener('focusout', clear);
  }
  installChartKeyboardNavigation(host);
}

function renderSleepStageTable(id: string, rows: { stage: string; start: string; end: string; minutes: number | null }[]): void {
  const details = document.getElementById(`${id}-data`);
  const wrap = details?.querySelector<HTMLElement>('.table-wrap');
  if (!details || !wrap) return;
  if (!rows.length) {
    details.setAttribute('hidden', '');
    wrap.innerHTML = '';
    return;
  }
  details.removeAttribute('hidden');
  wrap.innerHTML = `<table><thead><tr><th>${esc(uiText('Stage', 'Стадия'))}</th><th>${esc(uiText('Start', 'Начало'))}</th><th>${esc(uiText('End', 'Конец'))}</th><th>${esc(uiText('Minutes', 'Минуты'))}</th></tr></thead><tbody>${rows.map((row) => `<tr><td>${esc(row.stage)}</td><td>${esc(row.start)}</td><td>${esc(row.end)}</td><td>${esc(row.minutes === null ? uiText('No data', 'Нет данных') : String(Math.round(row.minutes)))}</td></tr>`).join('')}</tbody></table>`;
}

function measurementWord(count: number): string {
  if (locale() !== 'ru-RU') return count === 1 ? 'measurement' : 'measurements';
  return { zero: 'измерений', one: 'измерение', two: 'измерения', few: 'измерения', many: 'измерений', other: 'измерения' }[new Intl.PluralRules('ru-RU').select(count)];
}

function chartStateCounts(rows: ChartRow[], hasValue: (row: ChartRow) => boolean): { missingCount: number; unavailableCount: number } {
  return {
    missingCount: rows.filter((row) => !hasValue(row) && !row.status).length,
    unavailableCount: rows.filter((row) => !hasValue(row) && row.status).length,
  };
}

function chartAria(rows: ChartRow[], validCount: number, unit: string, hasValue: (row: ChartRow) => boolean): string {
  const { missingCount, unavailableCount } = chartStateCounts(rows, hasValue);
  const stateText = [
    missingCount ? uiText(`${missingCount} missing`, `отсутствует: ${missingCount}`) : '',
    unavailableCount ? uiText(`${unavailableCount} unavailable`, `недоступно: ${unavailableCount}`) : '',
  ].filter(Boolean).join(', ');
  return `${validCount} ${measurementWord(validCount)}${stateText ? `, ${stateText}` : ''}, ${uiText('unit', 'единица')} ${unit}`;
}

function renderTrendTable(details: HTMLElement | null, rows: ChartRow[], options: { unit: string; digits?: number }, hasValue: (row: ChartRow) => row is ChartRow & { value: number }): void {
  if (!details) return;
  const wrap = details.querySelector('.table-wrap');
  if (!wrap || !rows.length) {
    details.hidden = true;
    return;
  }
  const showSource = rows.some((row) => row.source);
  wrap.innerHTML = `<table><thead><tr><th>${esc(uiText('Date', 'Дата'))}</th><th>${esc(uiText('Value', 'Значение'))} (${esc(options.unit)})</th>${showSource ? `<th>${esc(uiText('Source', 'Источник'))}</th>` : ''}</tr></thead><tbody>${rows.map((row) => {
    const value = hasValue(row)
      ? `${numberText(row.value, options.digits ?? 0)}${row.partial ? ` · ${uiText('partial coverage', 'частичное покрытие')}` : ''}`
      : (row.status ?? uiText('No data', 'Нет данных'));
    return `<tr><td>${esc(row.label)}</td><td>${esc(value)}</td>${showSource ? `<td>${esc(row.source ?? '—')}</td>` : ''}</tr>`;
  }).join('')}</tbody></table>`;
  details.hidden = false;
}

export function renderTrendChart(id: string, rows: ChartRow[], options: { unit: string; color: string; digits?: number; emptyMessage?: string }): void {
  const host = document.getElementById(`chart-${id}`);
  const details = document.getElementById(`chart-data-${id}`);
  if (!host) return;
  const hasValue = (row: ChartRow): row is ChartRow & { value: number } => row.value !== null && row.value !== undefined && Number.isFinite(row.value);
  const valid = rows.filter(hasValue);
  if (!valid.length) {
    disableChartKeyboardNavigation(host);
    host.innerHTML = chartEmpty(options.emptyMessage, options.emptyMessage ? uiText('Unavailable', 'Недоступно') : undefined);
    host.setAttribute('aria-label', rows.length
      ? chartAria(rows, 0, options.unit, hasValue)
      : uiText(`No chart data, unit ${options.unit}`, `Нет данных для графика, единица ${options.unit}`));
    renderTrendTable(details, rows, options, hasValue);
    return;
  }

  const narrow = host.clientWidth > 0 && host.clientWidth < 430;
  const width = narrow ? 380 : 640;
  const height = narrow ? 236 : 220;
  const left = 48;
  const right = 16;
  const top = 18;
  const bottom = 38;
  const values = valid.map((row) => row.value);
  const { min, max } = trendScale(values);
  const x = (index: number) => left + (rows.length === 1 ? (width - left - right) / 2 : (index / (rows.length - 1)) * (width - left - right));
  const y = (value: number) => top + (1 - (value - min) / (max - min)) * (height - top - bottom);
  const segments: string[] = [];
  let currentSegment: string[] = [];
  rows.forEach((row, index) => {
    if (hasValue(row)) {
      currentSegment.push(`${currentSegment.length ? 'L' : 'M'}${x(index).toFixed(1)},${y(row.value).toFixed(1)}`);
      return;
    }
    if (currentSegment.length) {
      segments.push(currentSegment.join(' '));
      currentSegment = [];
    }
  });
  if (currentSegment.length) segments.push(currentSegment.join(' '));
  const path = segments.join(' ');
  const grid = [0, 1, 2].map((line) => {
    const yy = top + (line / 2) * (height - top - bottom);
    const value = max - (line / 2) * (max - min);
    return `<line x1="${left}" x2="${width - right}" y1="${yy}" y2="${yy}" class="chart-grid"/><text x="${left - 8}" y="${yy + 4}" text-anchor="end" class="chart-axis-label">${esc(numberText(value, options.digits ?? 0))}</text>`;
  }).join('');
  const circles = rows.map((row, index) => {
    if (!hasValue(row)) return '';
    const exact = `${row.label}: ${numberText(row.value, options.digits ?? 0)} ${options.unit}${row.partial ? ` · ${uiText('partial coverage', 'частичное покрытие')}` : ''}${row.source ? ` · ${uiText('sources', 'источники')}: ${row.source}` : ''}`;
    return `<circle cx="${x(index)}" cy="${y(row.value)}" r="4.5" class="chart-point" tabindex="-1" data-chart-point role="img" aria-label="${esc(exact)}"><title>${esc(exact)}</title></circle>`;
  }).join('');
  const first = esc(rows[0]?.label ?? '');
  const last = esc(rows[rows.length - 1]?.label ?? '');
  const xLabels = rows.length === 1
    ? `<text x="${left + (width - left - right) / 2}" y="${height - 10}" text-anchor="middle" class="chart-axis-label">${first}</text>`
    : `<text x="${left}" y="${height - 10}" class="chart-axis-label">${first}</text><text x="${width - right}" y="${height - 10}" text-anchor="end" class="chart-axis-label">${last}</text>`;
  host.innerHTML = `<svg class="trend-svg" viewBox="0 0 ${width} ${height}" style="--chart-color:${esc(options.color)}">${grid}<path d="${path}" class="chart-line"/>${circles}${xLabels}</svg>`;
  bindExactChartValues(host);
  setInteractiveChartAria(host, chartAria(rows, valid.length, options.unit, hasValue));
  renderTrendTable(details, rows, options, hasValue);
}


/** Compact actual-data sparkline for glance surfaces. Unlike a decorative
 * placeholder, every point exposes its exact measured value on hover/focus. */
export function renderSparkline(id: string, rows: ChartRow[], options: { unit: string; color: string; digits?: number }): void {
  const host = document.getElementById(id);
  if (!host) return;
  const hasValue = (row: ChartRow): row is ChartRow & { value: number } => row.value !== null && row.value !== undefined && Number.isFinite(row.value);
  const valid = rows.filter(hasValue);
  if (!valid.length) {
    disableChartKeyboardNavigation(host);
    const emptyReason = rows.find((row) => !hasValue(row) && row.status)?.status ?? uiText('No measurements', 'Нет измерений');
    host.innerHTML = `<span class="sparkline-empty">${esc(emptyReason)}</span>`;
    host.setAttribute('aria-label', rows.length ? chartAria(rows, 0, options.unit, hasValue) : uiText(`No ${options.unit} measurements`, `Нет измерений в единице ${options.unit}`));
    return;
  }
  const width = 300;
  const height = 72;
  const left = 14;
  const right = 12;
  const top = 12;
  const bottom = 18;
  const values = valid.map((row) => row.value);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) { min -= 1; max += 1; }
  const x = (index: number) => left + (rows.length === 1 ? (width - left - right) / 2 : (index / (rows.length - 1)) * (width - left - right));
  const y = (value: number) => top + (1 - (value - min) / (max - min)) * (height - top - bottom);
  const segments: string[] = [];
  let currentSegment: string[] = [];
  rows.forEach((row, index) => {
    if (hasValue(row)) {
      currentSegment.push(`${currentSegment.length ? 'L' : 'M'}${x(index).toFixed(1)},${y(row.value).toFixed(1)}`);
      return;
    }
    if (currentSegment.length) {
      segments.push(currentSegment.join(' '));
      currentSegment = [];
    }
  });
  if (currentSegment.length) segments.push(currentSegment.join(' '));
  const path = segments.join(' ');
  const points = rows.map((row, index) => {
    if (!hasValue(row)) return '';
    const exact = `${row.label}: ${numberText(row.value, options.digits ?? 0)} ${options.unit}${row.partial ? ` · ${uiText('partial coverage', 'частичное покрытие')}` : ''}${row.source ? ` · ${uiText('sources', 'источники')}: ${row.source}` : ''}`;
    return `<circle cx="${x(index)}" cy="${y(row.value)}" r="4" class="chart-point" tabindex="-1" data-chart-point role="img" aria-label="${esc(exact)}"><title>${esc(exact)}</title></circle>`;
  }).join('');
  host.innerHTML = `<svg class="sparkline-svg" viewBox="0 0 ${width} ${height}" style="--chart-color:${esc(options.color)}"><path d="${path}" class="chart-line"/>${points}</svg>`;
  bindExactChartValues(host);
  setInteractiveChartAria(host, chartAria(rows, valid.length, options.unit, hasValue));
}

function measuredSvgTextWidth(labels: string[]): number {
  let fallback = 0;
  for (const label of labels) fallback = Math.max(fallback, label.length * 6.8);
  try {
    const context = document.createElement('canvas').getContext('2d');
    if (!context) return fallback;
    context.font = '11px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const measured = Math.max(...labels.map((label) => context.measureText(label).width));
    return measured > 0 ? measured : fallback;
  } catch {
    return fallback;
  }
}

export function renderSleepStages(id: string, session: SleepHistorySession | null | undefined, emptyMessage?: string): void {
  const host = document.getElementById(id);
  const summaryHost = document.getElementById(`${id}-summary`);
  if (!host) return;
  if (!session) {
    host.innerHTML = chartEmpty(emptyMessage ?? uiText('No sleep session in this range', 'Нет записи сна в этом диапазоне'), emptyMessage ? uiText('Unavailable', 'Недоступно') : undefined);
    renderSleepStageTable(id, []);
    if (summaryHost) summaryHost.innerHTML = '';
    return;
  }

  const stageOrder: Record<string, number> = { AWAKE: 0, OUT_OF_BED: 1, REM: 2, LIGHT: 3, ASLEEP: 3, DEEP: 4, UNKNOWN: 5 };
  const stageClass: Record<string, string> = { AWAKE: 'awake', REM: 'rem', LIGHT: 'light', DEEP: 'deep', ASLEEP: 'light', OUT_OF_BED: 'out-of-bed', UNKNOWN: 'unknown' };
  const rawStages = Array.isArray(session.stages) ? session.stages : [];
  const stages = rawStages
    .map((stage) => {
      const record = typeof stage === 'object' && stage !== null ? stage as unknown as Record<string, unknown> : {};
      return {
        type: String(record.stage ?? record.type ?? 'UNKNOWN').toUpperCase(),
        minutes: record.minutes,
        startMs: parseQualifiedInstant(record.startTime),
        endMs: parseQualifiedInstant(record.endTime),
      };
    })
    .filter((stage): stage is typeof stage & { startMs: number; endMs: number } => stage.startMs !== null && stage.endMs !== null && stage.endMs > stage.startMs)
    .sort((a, b) => a.startMs - b.startMs);
  const asleep = session.asleepMinutes ?? parseNumber(session.summary?.minutesAsleep);
  const inPeriod = session.minutesInSleepPeriod ?? parseNumber(session.summary?.minutesInSleepPeriod) ?? (typeof session.seconds === 'number' ? session.seconds / 60 : null);
  if (summaryHost) {
    const ru = locale() === 'ru-RU';
    summaryHost.innerHTML = `<span><strong>${esc(minutesText(asleep))}</strong> ${ru ? 'сон' : 'asleep'}</span><span>${esc(timeText(session.start))}–${esc(timeText(session.end))}</span><span>${esc(minutesText(inPeriod))} ${ru ? 'в периоде сна' : 'in sleep period'}</span>`;
  }

  if (!stages.length) {
    const compactStages = rawStages
      .map((stage) => {
        const record = typeof stage === 'object' && stage !== null ? stage as unknown as Record<string, unknown> : {};
        return { type: String(record.stage ?? record.type ?? 'ASLEEP').toUpperCase(), minutes: String(record.minutes ?? ''), count: '1' };
      })
      .filter((stage) => parseNumber(stage.minutes) !== null);
    const summaryParts = Array.isArray(session.stagesSummary) ? session.stagesSummary : compactStages;
    const parts = summaryParts
      .map((part) => {
        const record = typeof part === 'object' && part !== null ? part as Record<string, unknown> : {};
        return { type: String(record.type ?? record.stage ?? 'ASLEEP').toUpperCase(), minutes: String(record.minutes ?? ''), count: String(record.count ?? '1') };
      })
      .filter((part) => parseNumber(part.minutes) !== null);
    if (!parts.length) {
      host.innerHTML = chartEmpty(uiText('Sleep stage detail is unavailable for this session', 'Детали стадий сна недоступны для этой записи'));
      renderSleepStageTable(id, []);
      return;
    }
    const total = parts.reduce((sum, part) => sum + (parseNumber(part.minutes) ?? 0), 0);
    if (!total) {
      host.innerHTML = chartEmpty(uiText('Sleep stage detail is unavailable for this session', 'Детали стадий сна недоступны для этой записи'));
      renderSleepStageTable(id, []);
      return;
    }
    let offset = 0;
    renderSleepStageTable(id, parts.map((part) => ({
      stage: stageText(part.type),
      start: uiText('Unavailable in source summary', 'Недоступно в сводке источника'),
      end: uiText('Unavailable in source summary', 'Недоступно в сводке источника'),
      minutes: parseNumber(part.minutes),
    })));
    host.innerHTML = `<p class="sleep-stage-note">Stage timing detail is unavailable; the bar shows recorded duration composition.</p><div class="stage-stack">${parts.map((part) => {
      const minutes = parseNumber(part.minutes) ?? 0;
      const widthPercent = (minutes / total) * 100;
      const cls = stageClass[part.type] ?? 'light';
      const html = `<span class="stage-segment stage-${cls}" style="left:${offset.toFixed(2)}%;width:${widthPercent.toFixed(2)}%"><b>${esc(part.type.toLowerCase())}</b><small>${esc(minutesText(minutes))}</small></span>`;
      offset += widthPercent;
      return html;
    }).join('')}</div>`;
    return;
  }

  const sessionStartMs = parseQualifiedInstant(session.start);
  const sessionEndMs = parseQualifiedInstant(session.end);
  const startMs = sessionStartMs !== null && sessionEndMs !== null && sessionEndMs > sessionStartMs ? sessionStartMs : stages[0].startMs;
  const endMs = sessionStartMs !== null && sessionEndMs !== null && sessionEndMs > sessionStartMs ? sessionEndMs : stages[stages.length - 1].endMs;
  const narrow = host.clientWidth > 0 && host.clientWidth < 430;
  const width = narrow ? 390 : 760;
  const stageTypes = ['AWAKE', 'REM', 'LIGHT', 'DEEP'];
  if (stages.some((stage) => stage.type === 'OUT_OF_BED')) stageTypes.splice(1, 0, 'OUT_OF_BED');
  if (stages.some((stage) => !(stage.type in stageOrder) || stage.type === 'UNKNOWN')) stageTypes.push('UNKNOWN');
  const height = (narrow ? 84 : 60) + stageTypes.length * 30;
  const measuredLabelWidth = measuredSvgTextWidth(stageTypes.map((type) => stageText(type)));
  const left = Math.min(narrow ? 108 : 124, Math.max(46, Math.ceil(measuredLabelWidth) + 14));
  const right = 12;
  const top = 16;
  const rowHeight = 30;
  const x = (time: number) => left + ((time - startMs) / Math.max(1, endMs - startMs)) * (width - left - right);
  const rowIndex = new Map(stageTypes.map((type, index) => [type, index]));
  const yFor = (type: string) => {
    const canonicalType = type === 'ASLEEP' ? 'LIGHT' : type in stageOrder ? type : 'UNKNOWN';
    return top + (rowIndex.get(canonicalType) ?? rowIndex.get('UNKNOWN') ?? rowIndex.get('LIGHT') ?? 0) * rowHeight;
  };
  const segments = stages.map((stage) => {
    const drawStart = Math.max(stage.startMs, startMs);
    const drawEnd = Math.min(stage.endMs, endMs);
    if (drawEnd <= drawStart) return '';
    const y = yFor(stage.type in stageOrder ? stage.type : 'UNKNOWN');
    const cls = stageClass[stage.type] ?? 'unknown';
    const minutes = Math.round((stage.endMs - stage.startMs) / 60000);
    const exact = `${stageText(stage.type)} · ${timeText(new Date(stage.startMs).toISOString())}–${timeText(new Date(stage.endMs).toISOString())} · ${minutesText(minutes)}`;
    const x1 = Math.max(left, Math.min(width - right, x(drawStart)));
    const x2 = Math.max(left, Math.min(width - right, x(drawEnd)));
    const rectWidth = Math.max(0.75, x2 - x1);
    const clampedX = Math.min(x1, width - right - rectWidth);
    return `<rect x="${clampedX.toFixed(1)}" y="${y}" width="${rectWidth.toFixed(1)}" height="22" rx="5" class="hypno-segment hypno-${cls}" tabindex="-1" data-chart-point role="img" aria-label="${esc(exact)}"><title>${esc(exact)}</title></rect>`;
  }).join('');
  const labels = stageTypes.map((type, index) => {
    const label = stageText(type);
    return `<text x="${left - 8}" y="${top + index * rowHeight + 15}" text-anchor="end" class="chart-axis-label">${label}</text>`;
  }).join('');
  const times = [startMs, startMs + (endMs - startMs) / 2, endMs].map((time, index) => `<text x="${index === 0 ? left : index === 2 ? width - right : left + (width - left - right) / 2}" y="${height - 10}" text-anchor="${index === 0 ? 'start' : index === 2 ? 'end' : 'middle'}" class="chart-axis-label">${esc(timeText(new Date(time).toISOString()))}</text>`).join('');
  renderSleepStageTable(id, stages.map((stage) => ({
    stage: stageText(stage.type in stageOrder ? stage.type : 'UNKNOWN'),
    start: timeText(new Date(stage.startMs).toISOString()),
    end: timeText(new Date(stage.endMs).toISOString()),
    minutes: (stage.endMs - stage.startMs) / 60000,
  })));
  host.innerHTML = `<svg class="hypnogram-svg" viewBox="0 0 ${width} ${height}">${labels}${segments}${times}</svg>`;
  bindExactChartValues(host);
  setInteractiveChartAria(host, uiText('Sleep stages through the night', 'Стадии сна в течение ночи'));
}

export function installRadioArrowKeys(host: HTMLElement): void {
  host.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('button[data-days], button[data-metric]')];
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (current < 0 || !buttons.length) return;
    event.preventDefault();
    event.stopPropagation();
    const nextIndex = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? buttons.length - 1
        : (current + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[nextIndex].focus();
    buttons[nextIndex].click();
  });
}

export function initDateRange(id: string, onChange: (days: number) => void): void {
  const host = document.getElementById(id);
  if (!host) return;
  installRadioArrowKeys(host);
  host.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-days]');
    if (!button) return;
    const days = Number(button.dataset.days);
    if (!Number.isFinite(days)) return;
    host.dataset.selected = String(days);
    host.querySelectorAll('button[data-days]').forEach((item) => {
      const selected = item === button;
      item.setAttribute('aria-checked', String(selected));
    });
    onChange(days);
  });
}

export function selectedRange(id: string, fallback = 7): number {
  const value = Number(document.getElementById(id)?.dataset.selected);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function showApiError(id: string, message: string, retry: () => void): void {
  const box = document.getElementById(id);
  if (!box) return;
  const text = box.querySelector('[data-error-message]');
  if (text) text.textContent = message || 'The service is temporarily unavailable.';
  const button = box.querySelector<HTMLButtonElement>('[data-retry]');
  if (button) button.onclick = retry;
  box.hidden = false;
}

export function hideApiError(id: string): void {
  const box = document.getElementById(id);
  if (box) box.hidden = true;
}

export function setConnectionState(id: string, visible: boolean, retry?: () => void): void {
  const box = document.getElementById(id);
  if (!box) return;
  const button = box.querySelector<HTMLButtonElement>('[data-retry]');
  if (button && retry) button.onclick = retry;
  box.hidden = !visible;
}

export function endDateForPage(): string {
  return document.documentElement.dataset.ghDate || getDate();
}

export function onPageRefresh(callback: () => void): void {
  window.addEventListener('gh:refresh', () => callback());
}

export function onPageDateChange(callback: (date: string) => void): void {
  window.addEventListener('gh:date', ((event: CustomEvent<{ date: string }>) => callback(event.detail.date)) as EventListener);
}

export function updateSyncStatus(targetSelector = '#sync-status'): void {
  void devices().then((list) => {
    const target = document.querySelector<HTMLElement>(targetSelector);
    if (!target) return;
    const device = list[0];
    target.textContent = device ? `${sourceName(device)} · ${freshness(device)}` : uiText('Google Health API · sync time unavailable', 'Google Health API · время синхронизации недоступно');
    target.title = device?.lastSyncTime ? uiText(`Last sync: ${device.lastSyncTime}`, `Последняя синхронизация: ${device.lastSyncTime}`) : uiText('No device sync timestamp available', 'Время синхронизации устройства недоступно');
  }).catch(() => {
    const target = document.querySelector<HTMLElement>(targetSelector);
    if (target) target.textContent = uiText('Sync status unavailable', 'Статус синхронизации недоступен');
  });
}

export function isConnectionError(message: string): boolean {
  return /oauth|not configured|401|403|refresh|invalid_grant/i.test(message);
}
