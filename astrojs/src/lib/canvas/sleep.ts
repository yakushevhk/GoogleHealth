/** Sleep page renderer: latest-night facts, timed stages, and nightly duration comparison. */
import {
  connectionSource,
  dateText,
  devices,
  endDateForPage,
  hideApiError,
  history,
  initDateRange,
  isConnectionError,
  minutesText,
  onPageDateChange,
  onPageRefresh,
  parseNumber,
  parseQualifiedInstant,
  renderSleepStages,
  renderSummaryList,
  renderTrendChart,
  selectedRange,
  setConnectionState,
  showApiError,
  timeText,
  uiText,
  updateSyncStatus,
  type SleepHistorySession,
} from './core';
import { awakeMinutesCoverage, civilEpoch, normalizeSleepDurationSeries, type AwakeCoverage } from './measurement-correctness';

function awakeCoverageText(coverage: AwakeCoverage): string {
  if (coverage.invalidCount > 0 && coverage.presentCount === 0) {
    return uiText('Invalid duration; not shown as zero', 'Ошибочная длительность; не показана как ноль');
  }
  if (coverage.stageCount === 0) return uiText('Absent', 'Отсутствует');
  if (coverage.partial) {
    return `${coverage.presentCount}/${coverage.stageCount} ${uiText('measured', 'измерено')} · ${coverage.missingCount} ${uiText('missing', 'отсутствует')}${coverage.invalidCount ? ` · ${coverage.invalidCount} ${uiText('invalid', 'ошибочно')}` : ''}`;
  }
  if (coverage.measuredZero) return uiText('Measured true zero', 'Измеренный ноль');
  return coverage.source === 'explicit'
    ? uiText('Explicit recorded duration', 'Явно записанная длительность')
    : `${coverage.presentCount}/${coverage.stageCount} ${uiText('stages measured', 'этапов измерено')}`;
}

function withinCivilRange(date: unknown, endDate: string, days: number): boolean {
  if (typeof date !== 'string') return false;
  const endEpoch = civilEpoch(endDate);
  const epoch = civilEpoch(date);
  if (endEpoch === null || epoch === null) return false;
  return epoch >= endEpoch - (days - 1) * 86_400_000 && epoch <= endEpoch;
}

function setFact(selector: string, value: string): void {
  const el = document.querySelector<HTMLElement>(selector);
  if (el) el.textContent = value;
}

export function initSleepPage(): void {
  let loadSeq = 0;
  const load = async (): Promise<void> => {
    const seq = ++loadSeq;
    const endDate = endDateForPage();
    const days = selectedRange('sleep-range', 7);
    hideApiError('sleep-api-error');
    setConnectionState('sleep-connection', false);
    try {
      const [sleepHistory, deviceList] = await Promise.all([
        history('sleep', days, endDate),
        devices().catch(() => []),
      ]);
      if (seq !== loadSeq) return;
      const rawSessions = Array.isArray(sleepHistory.sessions) ? sleepHistory.sessions as SleepHistorySession[] : [];
      const sessionTime = (session: SleepHistorySession): number => parseQualifiedInstant(session.end) ?? parseQualifiedInstant(session.start) ?? 0;
      const sessions = rawSessions
        .filter((session) => typeof session === 'object' && session !== null && withinCivilRange(session.date, endDate, days))
        .slice()
        .sort((a, b) => sessionTime(a) - sessionTime(b));
      const durationCoverage = normalizeSleepDurationSeries(sleepHistory.sessions, days, endDate);
      const latest = sessions[sessions.length - 1] ?? null;
      const source = connectionSource(deviceList[0]);
      const latestAsleep = latest ? (latest.asleepMinutes ?? parseNumber(latest.summary?.minutesAsleep)) : null;
      const latestPeriod = latest ? (latest.minutesInSleepPeriod ?? parseNumber(latest.summary?.minutesInSleepPeriod) ?? (typeof latest.seconds === 'number' ? latest.seconds / 60 : null)) : null;
      const awakeCoverage = awakeMinutesCoverage(latest);
      const latestAwake = awakeCoverage.minutes;

      setFact('[data-sleep-source]', source);
      setFact('[data-sleep-date]', latest?.date ? dateText(latest.date) : uiText('latest night', 'последняя ночь'));
      setFact('[data-sleep-duration]', latestAsleep === null ? uiText('No data', 'Нет данных') : minutesText(latestAsleep));
      setFact('[data-sleep-note]', latestAsleep === null
        ? uiText('No sleep duration data in this range', 'Нет данных о длительности сна в этом диапазоне')
        : `${latestPeriod === null ? uiText('Sleep-period duration unavailable', 'Длительность периода сна недоступна') : `${minutesText(latestPeriod)} ${uiText('in sleep period', 'в периоде сна')}`} · ${uiText('not a quality score', 'не оценка качества')}`);
      setFact('[data-sleep-bedtime]', latest?.start ? timeText(latest.start) : uiText('No data', 'Нет данных'));
      setFact('[data-sleep-wake]', latest?.end ? timeText(latest.end) : uiText('No data', 'Нет данных'));
      setFact('[data-sleep-awake]', latestAwake === null ? uiText('No data', 'Нет данных') : minutesText(latestAwake));
      setFact('[data-sleep-nights]', `${durationCoverage.measuredDays}/${durationCoverage.totalDays}`);

      renderTrendChart('sleep-duration-chart', durationCoverage.rows.map((point) => ({
        label: dateText(point.date),
        value: point.value,
        partial: point.partial,
        status: point.partial
          ? uiText('partial session duration coverage', 'частичное покрытие длительности')
          : point.unavailableReason === 'invalid'
            ? uiText('Invalid sleep duration rows', 'Ошибочные строки длительности сна')
            : point.unavailableReason === 'missing-duration'
              ? uiText('Sleep duration unavailable', 'Длительность сна недоступна')
              : undefined,
      })), { unit: 'min', color: 'var(--sleep-ink)' });
      renderSleepStages('sleep-stage-detail', latest);

      renderSummaryList('sleep-recap', [
        [uiText('Range', 'Диапазон'), `${sleepHistory.startDate ?? '—'} – ${sleepHistory.endDate ?? endDate}`],
        [uiText('Latest bedtime', 'Последний отбой'), latest?.start ? timeText(latest.start) : uiText('No data', 'Нет данных')],
        [uiText('Latest wake time', 'Последний подъём'), latest?.end ? timeText(latest.end) : uiText('No data', 'Нет данных')],
        [uiText('Source UTC offsets', 'UTC-смещения источника'), latest ? `${latest.startUtcOffset ?? '—'} / ${latest.endUtcOffset ?? '—'}` : uiText('No data', 'Нет данных')],
        [uiText('Nights with data', 'Ночи с данными'), `${durationCoverage.measuredDays}/${durationCoverage.totalDays}${durationCoverage.multiSessionDays ? ` · ${durationCoverage.multiSessionDays} ${uiText('multi-session days aggregated', 'дней с несколькими сессиями агрегировано')}` : ''}${durationCoverage.partialDays ? ` · ${durationCoverage.partialDays} ${uiText('partial', 'частично')}` : ''}${durationCoverage.invalidSessions ? ` · ${durationCoverage.invalidSessions} ${uiText('invalid', 'ошибочно')}` : ''}`],
        [uiText('Awake duration coverage', 'Покрытие длительности бодрствования'), awakeCoverageText(awakeCoverage)],
        [uiText('Comparison note', 'Примечание к сравнению'), uiText('Bars compare recorded civil-date totals in the selected range; multiple sessions on one date are aggregated from valid durations only, missing or invalid portions are not zero, and no target or health judgment is applied.', 'Сравниваются записанные итоги по календарным датам в выбранном диапазоне; несколько сессий в одну дату агрегируются только из корректных длительностей, отсутствующие или ошибочные части не становятся нулём, цели и оценки здоровья не применяются.')],
        [uiText('Source', 'Источник'), source],
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (seq !== loadSeq) return;
      if (isConnectionError(message)) setConnectionState('sleep-connection', true, load);
      else showApiError('sleep-api-error', message, load);
      for (const selector of ['[data-sleep-duration]', '[data-sleep-bedtime]', '[data-sleep-wake]', '[data-sleep-awake]']) setFact(selector, uiText('No data', 'Нет данных'));
      setFact('[data-sleep-nights]', '—');
      setFact('[data-sleep-note]', uiText('Unable to load data', 'Не удалось загрузить данные'));
      renderSleepStages('sleep-stage-detail', null);
      renderTrendChart('sleep-duration-chart', [], { unit: 'min', color: 'var(--sleep-ink)' });
      renderSummaryList('sleep-recap', [
        [uiText('Status', 'Статус'), uiText('Unable to load data', 'Не удалось загрузить данные')],
        [uiText('Comparison note', 'Примечание к сравнению'), uiText('No comparison is inferred while source data is unavailable.', 'Пока данные источника недоступны, сравнение не выводится.')],
      ]);
    }
  };

  initDateRange('sleep-range', () => void load());
  onPageDateChange(() => void load());
  onPageRefresh(() => void load());
  void load();
  updateSyncStatus();
}
