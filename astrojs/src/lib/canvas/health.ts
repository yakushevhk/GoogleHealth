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

function unavailableText(result: VitalResult): string {
  if (result.conflictRows) return uiText('Conflicting source rows in selected range', 'Конфликтующие строки источника в выбранном диапазоне');
  if (result.invalidRows) return uiText('Invalid source rows in selected range', 'Ошибочные строки источника в выбранном диапазоне');
  return uiText('No measurement in selected range', 'Нет измерения в выбранном диапазоне');
}

function chartEmptyText(result: VitalResult): string | undefined {
  if (result.conflictRows) return uiText('No displayable measurements because source rows conflict in this range', 'Нет отображаемых измерений: строки источника конфликтуют в этом диапазоне');
  if (result.invalidRows) return uiText('No displayable measurements because source rows are invalid in this range', 'Нет отображаемых измерений: строки источника ошибочны в этом диапазоне');
  return undefined;
}

function coverageText(result: VitalResult): string {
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

export function initHealthPage(): void {
  let activeKey = 'resting-hr';
  let results = new Map<string, VitalResult>();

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
      [uiText('Interpretation', 'Интерпретация'), uiText('Measurement series only; the dashboard does not score or diagnose health.', 'Только серия измерений; дашборд не оценивает и не диагностирует здоровье.')],
    ]);
    document.querySelectorAll<HTMLButtonElement>('#health-metric-tabs button').forEach((button) => {
      const selected = button.dataset.metric === activeKey;
      button.setAttribute('aria-checked', String(selected));
    });
  };

  let loadSeq = 0;
  const load = async (): Promise<void> => {
    const seq = ++loadSeq;
    const endDate = endDateForPage();
    const days = selectedRange('health-range', 7);
    hideApiError('health-api-error');
    setConnectionState('health-connection', false);
    try {
      const deviceList = await devices().catch(() => []);
      const device = deviceList[0];
      const source = connectionSource(device);
      const fetched = await Promise.all(VITALS.map(async (config): Promise<VitalResult> => {
        try {
          const body = await history(config.type, days, endDate);
          const coverage = normalizeCivilSeries(body.points ?? [], days, endDate);
          const rows = coverage.rows.map((point) => ({
            label: dateText(point.date),
            value: point.value === null ? null : (config.transform ? config.transform(point.value) : point.value),
            status: point.conflict
              ? uiText('Conflicting source rows', 'Конфликтующие строки источника')
              : point.unavailableReason === 'invalid'
                ? uiText('Invalid source rows', 'Ошибочные строки источника')
                : undefined,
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
            rows: [],
            measuredDays: 0,
            missingDays: days,
            invalidRows: 0,
            duplicateRows: 0,
            conflictRows: 0,
            conflictDays: 0,
            outsideRows: 0,
            totalDays: days,
            error: error instanceof Error ? error.message : String(error),
          };
        }
      }));
      if (seq !== loadSeq) return;
      results = new Map(fetched.map((result) => [result.config.key, result]));

      for (const result of fetched) {
        const latest = [...result.rows].reverse().find((row) => row.value !== null && row.value !== undefined);
        const value = latest?.value;
        setMetric(
          result.config.cardId,
          value === null || value === undefined ? null : numberText(value, result.config.digits),
          result.error
            ? uiText('Metric request failed', 'Запрос показателя не удался')
            : value === null || value === undefined
              ? unavailableText(result)
              : `${latest?.label ?? ''} · ${coverageText(result)}`,
          source,
        );
      }
      renderDetail();

      const available = fetched.filter((result) => result.rows.some((row) => row.value !== null && row.value !== undefined)).length;
      const failed = fetched.filter((result) => result.error).length;
      renderSummaryList('health-recap', [
        [uiText('Range', 'Диапазон'), `${endDate} backwards ${days} day${days === 1 ? '' : 's'}`],
        [uiText('Metrics with data', 'Показатели с данными'), `${available} of ${VITALS.length}`],
        [uiText('Metrics unavailable', 'Показатели недоступны'), failed ? `${failed} ${uiText(failed === 1 ? 'request failed' : 'requests failed', failed === 1 ? 'запрос не выполнен' : 'запросов не выполнено')}` : uiText('None', 'Нет')],
        [uiText('Source', 'Источник'), source],
        [uiText('Privacy', 'Конфиденциальность'), uiText('Vitals remain in this dashboard deployment; demo evidence uses synthetic data.', 'Показатели остаются в этом развёртывании; демонстрационные данные синтетические.')],
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (seq !== loadSeq) return;
      if (isConnectionError(message)) setConnectionState('health-connection', true, load);
      else showApiError('health-api-error', message, load);
      for (const vital of VITALS) setMetric(vital.cardId, null, uiText('Unable to load data', 'Не удалось загрузить данные'));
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

