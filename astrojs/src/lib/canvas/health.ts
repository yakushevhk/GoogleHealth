/** Health vitals page renderer: available measurements only, with drill-in tabs. */
import {
  dateText,
  devices,
  endDateForPage,
  hideApiError,
  isConnectionError,
  history,
  initDateRange,
  installRadioArrowKeys,
  numberText,
  onPageDateChange,
  onPageRefresh,
  renderSummaryList,
  renderTrendChart,
  selectedRange,
  setConnectionState,
  setMetric,
  setMetricRetry,
  showApiError,
  connectionSource,
  uiText,
  updateSyncStatus,
  type ChartRow,
} from './core';
import { normalizeCivilSeries } from './measurement-correctness';

interface VitalConfig {
  key: string;
  type: string;
  unit: string;
  digits: number;
  cardId: string;
  chartId: string;
  color: string;
  transform?: (value: number) => number;
}

const VITALS: VitalConfig[] = [
  {
    key: 'resting-hr',
    type: 'daily-resting-heart-rate',
    unit: 'bpm',
    digits: 0,
    cardId: 'resting-hr',
    chartId: 'health-detail-chart',
    color: 'var(--vitals-ink)',
  },
  {
    key: 'hrv',
    type: 'daily-heart-rate-variability',
    unit: 'ms',
    digits: 0,
    cardId: 'hrv',
    chartId: 'health-detail-chart',
    color: 'var(--vitals-ink)',
  },
  {
    key: 'spo2',
    type: 'daily-oxygen-saturation',
    unit: '%',
    digits: 1,
    cardId: 'spo2',
    chartId: 'health-detail-chart',
    color: 'var(--vitals-ink)',
  },
  {
    key: 'weight',
    type: 'weight',
    unit: 'kg',
    digits: 1,
    cardId: 'weight',
    chartId: 'health-detail-chart',
    color: 'var(--vitals-ink)',
    transform: (value) => value / 1000,
  },
];

interface VitalResult {
  config: VitalConfig;
  rows: ChartRow[];
  measuredDays: number;
  missingDays: number;
  invalidRows: number;
  duplicateRows: number;
  conflictRows: number;
  conflictDays: number;
  outsideRows: number;
  totalDays: number;
  error?: string;
}

function vitalLabel(key: string): string {
  switch (key) {
    case 'resting-hr': return uiText('Resting heart rate', 'Пульс покоя');
    case 'hrv': return uiText('Heart rate variability', 'Вариабельность пульса');
    case 'spo2': return uiText('Oxygen saturation', 'Насыщение кислородом');
    case 'weight': return uiText('Weight', 'Вес');
    default: return key;
  }
}

function requestFailedText(): string {
  return uiText('Request failed', 'Запрос не выполнен');
}

function unavailableText(result: VitalResult): string {
  if (result.error) return requestFailedText();
  if (result.conflictRows) return uiText('Conflicting source rows in selected range', 'Конфликтующие строки источника в выбранном диапазоне');
  if (result.invalidRows) return uiText('Invalid source rows in selected range', 'Ошибочные строки источника в выбранном диапазоне');
  return uiText('No measurement in selected range', 'Нет измерения в выбранном диапазоне');
}

function chartEmptyText(result: VitalResult): string | undefined {
  if (result.error) return uiText('Measurements are unavailable because this metric request failed; valid neighboring cards were preserved', 'Измерения недоступны: запрос показателя не выполнен; соседние карточки сохранены');
  if (result.conflictRows) return uiText('No displayable measurements because source rows conflict in this range', 'Нет отображаемых измерений: строки источника конфликтуют в этом диапазоне');
  if (result.invalidRows) return uiText('No displayable measurements because source rows are invalid in this range', 'Нет отображаемых измерений: строки источника ошибочны в этом диапазоне');
  return undefined;
}

function coverageText(result: VitalResult): string {
  if (result.error) return uiText('coverage unavailable because the metric request failed', 'покрытие недоступно: запрос показателя не выполнен');
  const parts = [
    `${result.measuredDays}/${result.totalDays} ${uiText('measured', 'измерено')}`,
    `${result.missingDays} ${uiText('missing', 'отсутствует')}`,
  ];
  if (result.invalidRows) parts.push(`${result.invalidRows} ${uiText('invalid rows', 'ошибочных строк')}`);
  if (result.duplicateRows) parts.push(`${result.duplicateRows} ${uiText('duplicate rows', 'повторных строк')}`);
  if (result.conflictRows) parts.push(`${result.conflictRows} ${uiText('conflicting rows', 'конфликтующих строк')}`);
  if (result.outsideRows) parts.push(`${result.outsideRows} ${uiText('outside range', 'вне диапазона')}`);
  return parts.join(' · ');
}

function errorRows(days: number, endDate: string): ChartRow[] {
  return normalizeCivilSeries([], days, endDate).rows.map((row) => ({
    label: dateText(row.date),
    value: null,
    status: uiText('Metric request failed', 'Запрос показателя не удался'),
  }));
}

async function fetchVital(config: VitalConfig, days: number, endDate: string): Promise<VitalResult> {
  try {
    const body = await history(config.type, days, endDate);
    const coverage = normalizeCivilSeries(body.points ?? [], days, endDate);
    const rows = coverage.rows.map((point) => ({
      label: dateText(point.date),
      value: point.value === null ? null : (config.transform ? config.transform(point.value) : point.value),
      status: point.conflict
        ? uiText('Conflicting source rows', 'Конфликтующие строки источника')
        : point.unavailableReason === 'invalid-provenance'
          ? uiText('Invalid source provenance', 'Ошибочная принадлежность источнику')
          : point.unavailableReason === 'invalid'
            ? uiText('Invalid source rows', 'Ошибочные строки источника')
            : undefined,
      source: point.sources?.join(', '),
    }));
    return {
      config,
      rows,
      measuredDays: coverage.measuredDays,
      missingDays: coverage.missingDays,
      invalidRows: coverage.invalidRows,
      duplicateRows: coverage.duplicateRows,
      conflictRows: coverage.conflictRows,
      conflictDays: coverage.conflictDays,
      outsideRows: coverage.outsideRows,
      totalDays: coverage.totalDays,
    };
  } catch (error) {
    return {
      config,
      rows: errorRows(days, endDate),
      measuredDays: 0,
      missingDays: 0,
      invalidRows: 0,
      duplicateRows: 0,
      conflictRows: 0,
      conflictDays: 0,
      outsideRows: 0,
      totalDays: days,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function initHealthPage(): void {
  let activeKey = 'resting-hr';
  let results = new Map<string, VitalResult>();
  let currentSource = uiText('Device sync status unavailable', 'Статус синхронизации устройства недоступен');
  const metricVersions = new Map<string, number>();

  const renderDetail = (): void => {
    const result = results.get(activeKey);
    if (!result) return;
    const title = document.getElementById('health-detail-title');
    const label = vitalLabel(result.config.key);
    if (title) title.textContent = label;
    const chartCard = document.getElementById(`chart-card-${result.config.chartId}`);
    const chartTitle = chartCard?.querySelector('h2');
    if (chartTitle) chartTitle.textContent = uiText('Trend', 'Тренд');
    const unitChip = chartCard?.querySelector('.unit-chip');
    if (unitChip) unitChip.textContent = result.config.unit;
    renderTrendChart(result.config.chartId, result.rows, {
      unit: result.config.unit,
      color: result.config.color,
      digits: result.config.digits,
      emptyMessage: chartEmptyText(result),
    });
    const latest = [...result.rows].reverse().find((row) => row.value !== null && row.value !== undefined);
    renderSummaryList('health-detail-list', [
      [uiText('Metric', 'Показатель'), label],
      [uiText('Latest value', 'Последнее значение'), latest?.value === null || latest?.value === undefined ? uiText('No data', 'Нет данных') : `${numberText(latest.value, result.config.digits)} ${result.config.unit}`],
      [uiText('Latest date', 'Последняя дата'), latest?.label ?? uiText('No data', 'Нет данных')],
      [uiText('Coverage', 'Покрытие'), coverageText(result)],
      [uiText('Status', 'Статус'), result.error ? requestFailedText() : uiText('Metric request completed', 'Запрос показателя выполнен')],
      [uiText('Interpretation', 'Интерпретация'), uiText('Measurement series only; the dashboard does not score or diagnose health.', 'Только серия измерений; дашборд не оценивает и не диагностирует здоровье.')],
    ]);
    document.querySelectorAll<HTMLButtonElement>('#health-metric-tabs button').forEach((button) => {
      const selected = button.dataset.metric === activeKey;
      button.setAttribute('aria-checked', String(selected));
    });
  };

  const renderVitalCard = (result: VitalResult): void => {
    const latest = [...result.rows].reverse().find((row) => row.value !== null && row.value !== undefined);
    const value = latest?.value;
    setMetric(
      result.config.cardId,
      result.error
        ? uiText('Error', 'Ошибка')
        : value === null || value === undefined
          ? null
          : numberText(value, result.config.digits),
      result.error
        ? requestFailedText()
        : value === null || value === undefined
          ? unavailableText(result)
          : `${latest?.label ?? ''} · ${coverageText(result)}`,
      currentSource,
    );
    setMetricRetry(
      result.config.cardId,
      result.error
        ? () => {
            const generation = loadSeq;
            void loadMetric(result.config, generation, selectedRange('health-range', 7), endDateForPage(), true);
          }
        : undefined,
    );
  };

  const renderRecap = (endDate: string, days: number): void => {
    const fetched = [...results.values()];
    const available = fetched.filter((result) => result.rows.some((row) => row.value !== null && row.value !== undefined)).length;
    const failed = fetched.filter((result) => result.error).length;
    renderSummaryList('health-recap', [
      [uiText('Range', 'Диапазон'), `${endDate} backwards ${days} day${days === 1 ? '' : 's'}`],
      [uiText('Metrics with data', 'Показатели с данными'), `${available} of ${VITALS.length}`],
      [uiText('Metrics unavailable', 'Показатели недоступны'), failed ? `${failed} ${uiText(failed === 1 ? 'request failed' : 'requests failed', failed === 1 ? 'запрос не выполнен' : 'запросов не выполнено')}` : uiText('None', 'Нет')],
      [uiText('Source', 'Источник'), currentSource],
      [uiText('Privacy', 'Конфиденциальность'), uiText('Vitals remain in this dashboard deployment; demo evidence uses synthetic data.', 'Показатели остаются в этом развёртывании; демонстрационные данные синтетические.')],
    ]);
  };

  let loadSeq = 0;
  const loadMetric = async (config: VitalConfig, generation: number, days: number, endDate: string, renderAfter = false): Promise<VitalResult | null> => {
    const version = (metricVersions.get(config.key) ?? 0) + 1;
    metricVersions.set(config.key, version);
    const result = await fetchVital(config, days, endDate);
    if (generation !== loadSeq || version !== metricVersions.get(config.key)) return null;
    results.set(config.key, result);
    renderVitalCard(result);
    if (renderAfter) {
      if (activeKey === config.key) renderDetail();
      renderRecap(endDate, days);
    }
    return result;
  };

  const load = async (): Promise<void> => {
    const seq = ++loadSeq;
    const endDate = endDateForPage();
    const days = selectedRange('health-range', 7);
    hideApiError('health-api-error');
    setConnectionState('health-connection', false);
    try {
      const deviceState = await devices().then(
        (list) => ({ list, error: null as string | null }),
        (error) => ({ list: [], error: error instanceof Error ? error.message : String(error) }),
      );
      currentSource = deviceState.error
        ? uiText('Device sync status unavailable', 'Статус синхронизации устройства недоступен')
        : connectionSource(deviceState.list[0]);
      const fetched = await Promise.all(VITALS.map((config) => loadMetric(config, seq, days, endDate)));
      if (seq !== loadSeq) return;
      const completed = fetched.filter((result): result is VitalResult => result !== null);
      if (completed.length !== VITALS.length) return;
      renderDetail();
      renderRecap(endDate, days);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (seq !== loadSeq) return;
      if (isConnectionError(message)) setConnectionState('health-connection', true, load);
      else showApiError('health-api-error', message, load);
      for (const vital of VITALS) {
        setMetric(vital.cardId, null, uiText('Unable to load data', 'Не удалось загрузить данные'));
        setMetricRetry(vital.cardId, load);
      }
      renderSummaryList('health-recap', [
        [uiText('Status', 'Статус'), uiText('Unable to load data', 'Не удалось загрузить данные')],
        [uiText('Interpretation', 'Интерпретация'), uiText('Measurement series only; the dashboard does not score or diagnose health.', 'Только серия измерений; дашборд не оценивает и не диагностирует здоровье.')],
      ]);
    }
  };

  const metricTabs = document.getElementById('health-metric-tabs');
  if (metricTabs) installRadioArrowKeys(metricTabs);
  metricTabs?.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-metric]');
    if (!button?.dataset.metric) return;
    activeKey = button.dataset.metric;
    renderDetail();
  });
  initDateRange('health-range', () => void load());
  onPageDateChange(() => void load());
  onPageRefresh(() => void load());
  void load();
  updateSyncStatus();
}
