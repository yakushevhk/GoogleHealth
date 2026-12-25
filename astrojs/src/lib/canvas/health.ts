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

interface VitalConfig {
  key: string;
  label: string;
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
    label: 'Resting heart rate',
    type: 'daily-resting-heart-rate',
    unit: 'bpm',
    digits: 0,
    cardId: 'resting-hr',
    chartId: 'health-detail-chart',
    color: 'var(--vitals-ink)',
  },
  {
    key: 'hrv',
    label: 'Heart rate variability',
    type: 'daily-heart-rate-variability',
    unit: 'ms',
    digits: 0,
    cardId: 'hrv',
    chartId: 'health-detail-chart',
    color: 'var(--vitals-ink)',
  },
  {
    key: 'spo2',
    label: 'Oxygen saturation',
    type: 'daily-oxygen-saturation',
    unit: '%',
    digits: 1,
    cardId: 'spo2',
    chartId: 'health-detail-chart',
    color: 'var(--vitals-ink)',
  },
  {
    key: 'weight',
    label: 'Weight',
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
  missingDays: number;
  totalDays: number;
  error?: string;
}

function pointValue(point: { avg?: number; sum?: number; max?: number; min?: number }): number | null {
  return point.avg ?? point.sum ?? point.max ?? point.min ?? null;
}

export function initHealthPage(): void {
  let activeKey = 'resting-hr';
  let results = new Map<string, VitalResult>();

  const renderDetail = (): void => {
    const result = results.get(activeKey);
    if (!result) return;
    const title = document.getElementById('health-detail-title');
    if (title) title.textContent = result.config.label;
    const chartCard = document.getElementById(`chart-card-${result.config.chartId}`);
    const chartTitle = chartCard?.querySelector('h2');
    if (chartTitle) chartTitle.textContent = uiText('Trend', 'Тренд');
    const unitChip = chartCard?.querySelector('.unit-chip');
    if (unitChip) unitChip.textContent = result.config.unit;
    renderTrendChart(result.config.chartId, result.rows, {
      unit: result.config.unit,
      color: result.config.color,
      digits: result.config.digits,
    });
    const latest = [...result.rows].reverse().find((row) => row.value !== null && row.value !== undefined);
    renderSummaryList('health-detail-list', [
      [uiText('Metric', 'Показатель'), result.config.label],
      [uiText('Latest value', 'Последнее значение'), latest?.value === null || latest?.value === undefined ? uiText('No data', 'Нет данных') : `${numberText(latest.value, result.config.digits)} ${result.config.unit}`],
      [uiText('Latest date', 'Последняя дата'), latest?.label ?? uiText('No data', 'Нет данных')],
      [uiText('Missing/partial days', 'Пропущенные/частичные дни'), result.missingDays ? `${result.missingDays} ${uiText('of', 'из')} ${result.totalDays} ${uiText('days missing', 'дней отсутствует')}` : uiText('No missing days in returned series', 'Нет пропущенных дней в полученной серии')],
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
          const rows = (body.points ?? []).map((point) => {
            const raw = pointValue(point);
            return {
              label: dateText(point.date),
              value: raw === null ? null : (config.transform ? config.transform(raw) : raw),
            };
          });
          return {
            config,
            rows,
            missingDays: Math.max(0, days - rows.length),
            totalDays: days,
          };
        } catch (error) {
          return {
            config,
            rows: [],
            missingDays: days,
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
              ? uiText('No measurement in selected range', 'Нет измерения в выбранном диапазоне')
              : `${latest?.label ?? ''} · ${result.missingDays ? `${result.missingDays}/${result.totalDays} ${uiText('days missing', 'дней отсутствует')}` : uiText('complete returned series', 'полная полученная серия')}`,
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

