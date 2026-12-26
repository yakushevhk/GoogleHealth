/** Today page renderer: asymmetric activity/sleep glance backed by existing dashboard APIs. */
import {
  connectionSource,
  dateText,
  deepNumber,
  devices,
  endDateForPage,
  hideApiError,
  history,
  isConnectionError,
  kilometers,
  minutesText,
  numberText,
  onPageDateChange,
  onPageRefresh,
  parseNumber,
  renderSleepStages,
  renderSparkline,
  renderSummaryList,
  setConnectionState,
  setInlineRetry,
  setMetric,
  setMetricRetry,
  showApiError,
  summary,
  timeText,
  uiText,
  updateSyncStatus,
} from './core';
import { exerciseDurationAggregate, normalizeCivilSeries, sourceLabelsForRecord } from './measurement-correctness';

type SummaryResult = Awaited<ReturnType<typeof summary>>;
type HistoryResult = Awaited<ReturnType<typeof history>>;
type DeviceResult = Awaited<ReturnType<typeof devices>>;

interface TodayState {
  date: string;
  day: SummaryResult | null;
  summaryError: string | null;
  deviceList: DeviceResult;
  devicesError: string | null;
  stepHistory: HistoryResult | null;
  stepError: string | null;
  source: string;
}

function setText(selector: string, value: string): void {
  const el = document.querySelector<HTMLElement>(selector);
  if (el) el.textContent = value;
}

function summaryRequestFailedText(): string {
  return uiText('Selected-day summary request failed; retry is available', 'Запрос сводки выбранного дня не удался; доступен повтор');
}

function stepHistoryFailedText(): string {
  return uiText('Step history request failed; retry is available', 'Запрос истории шагов не удался; доступен повтор');
}

function summaryRequestCompactText(): string {
  return uiText('Summary unavailable', 'Сводка недоступна');
}

function unavailableValueText(): string {
  return uiText('Error', 'Ошибка');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function initTodayPage(): void {
  let loadSeq = 0;
  let summaryVersion = 0;
  let stepVersion = 0;
  let currentState: TodayState | null = null;

  const updateGlobalFailureState = (state: TodayState): void => {
    if (!state.summaryError || !state.stepError) {
      hideApiError('today-api-error');
      setConnectionState('today-connection', false);
      return;
    }
    const firstError = state.summaryError || state.stepError;
    if (isConnectionError(firstError)) setConnectionState('today-connection', true, load);
    else showApiError('today-api-error', uiText('Multiple independent data requests failed', 'Несколько независимых запросов данных не выполнены'), load);
  };

  const renderState = (state: TodayState): void => {
    const { date, day, source } = state;
    const summaryFailed = state.summaryError !== null;
    const steps = day ? deepNumber(day.steps, ['countSum', 'count']) : null;
    const activeCalories = day ? deepNumber(day.active_calories, ['kcalSum', 'kcal']) : null;
    const totalCalories = day ? deepNumber(day.total_calories, ['kcalSum', 'kcal']) : null;
    const sleep = day?.sleep?.[0] ?? null;
    const asleepMinutes = sleep?.summary?.minutesAsleep === null || sleep?.summary?.minutesAsleep === undefined
      ? null
      : parseNumber(sleep.summary.minutesAsleep);
    const heartAverage = day ? deepNumber(day.heart_rate, ['beatsPerMinuteAvg', 'average', 'avg']) : null;
    const hrv = day ? deepNumber(day.heart_rate_variability, ['averageHeartRateVariabilityMilliseconds', 'rmssdMillis', 'avg', 'average']) : null;
    const distanceKm = day ? kilometers(deepNumber(day.distance, ['millimetersSum', 'millimeters'])) : null;
    const exerciseListMeasured = day ? Array.isArray(day.exercise) : false;
    const exerciseCount = day && exerciseListMeasured ? (day.exercise?.length ?? 0) : null;
    const exerciseDurations = exerciseDurationAggregate(day?.exercise);
    const exerciseDurationText = exerciseDurations.minutes === null ? null : minutesText(exerciseDurations.minutes);
    const exerciseCoverage = exerciseCount === null
      ? uiText('Exercise list absent', 'Список тренировок отсутствует')
      : exerciseCount === 0
        ? uiText('Recorded exercise list: zero entries', 'Записанный список тренировок: 0 записей')
        : `${exerciseDurations.measuredCount}/${exerciseDurations.totalCount} ${uiText('durations measured', 'длительностей измерено')}${exerciseDurations.missingCount ? ` · ${exerciseDurations.missingCount} ${uiText('missing', 'отсутствует')}` : ''}${exerciseDurations.invalidCount ? ` · ${exerciseDurations.invalidCount} ${uiText('invalid', 'ошибочно')}` : ''}`;

    const stepCoverage = state.stepError
      ? normalizeCivilSeries([], 7, date)
      : normalizeCivilSeries(state.stepHistory?.points ?? [], 7, date, 'total');
    const stepRows = stepCoverage.rows.map((point) => ({
      label: dateText(point.date),
      value: state.stepError ? null : point.value,
      status: state.stepError
        ? uiText('Step history request failed', 'Запрос истории шагов не удался')
        : point.conflict
          ? uiText('Conflicting source rows', 'Конфликтующие строки источника')
          : point.unavailableReason === 'invalid-provenance'
            ? uiText('Invalid source provenance', 'Ошибочная принадлежность источнику')
            : point.unavailableReason === 'invalid'
              ? uiText('Invalid source rows', 'Ошибочные строки источника')
              : undefined,
      source: point.sources?.join(', '),
    }));

    setText('[data-today-source]', source);
    setText('[data-today-sleep-source]', source);
    setText('[data-hero-steps]', summaryFailed ? unavailableValueText() : steps === null ? uiText('No data', 'Нет данных') : numberText(steps));
    setText('[data-hero-distance]', summaryFailed
      ? summaryRequestCompactText()
      : steps === null
        ? uiText('No step measurement for this date', 'Нет измерения шагов за эту дату')
        : distanceKm === null
          ? `${dateText(date)} · ${uiText('distance unavailable', 'дистанция недоступна')}`
          : `${dateText(date)} · ${numberText(distanceKm, 2)} ${uiText('km recorded', 'км записано')}`);
    setText('[data-hero-sleep]', summaryFailed ? unavailableValueText() : asleepMinutes === null ? uiText('No data', 'Нет данных') : minutesText(asleepMinutes));
    setText('[data-hero-bedtime]', summaryFailed ? unavailableValueText() : sleep?.start ? timeText(sleep.start) : uiText('No data', 'Нет данных'));
    setText('[data-hero-wake]', summaryFailed ? unavailableValueText() : sleep?.end ? timeText(sleep.end) : uiText('No data', 'Нет данных'));
    setText('[data-hero-sleep-meta]', summaryFailed
      ? summaryRequestCompactText()
      : asleepMinutes === null
        ? uiText('No sleep session for this night', 'Нет записи сна за эту ночь')
        : `${sleep?.start && sleep?.end ? `${timeText(sleep.start)}–${timeText(sleep.end)} · ` : ''}${uiText('recorded duration, not a quality score', 'записанная длительность, не оценка качества')}`);
    renderSparkline('today-step-sparkline', stepRows, { unit: uiText('steps', 'шагов'), color: 'var(--activity-ink)' });

    const retrySummaryForCard = summaryFailed
      ? () => void retrySummary(loadSeq, state.date)
      : undefined;
    setMetric(
      'activity',
      summaryFailed ? unavailableValueText() : activeCalories === null ? null : numberText(activeCalories),
      summaryFailed
        ? summaryRequestCompactText()
        : activeCalories === null
          ? uiText('No active-energy measurement', 'Нет измерения активной энергии')
          : `${uiText('Total', 'Всего')} ${totalCalories === null ? '—' : numberText(totalCalories)} kcal`,
    );
    setMetricRetry('activity', retrySummaryForCard);
    setMetric(
      'distance',
      summaryFailed ? unavailableValueText() : distanceKm === null ? null : numberText(distanceKm, 2),
      summaryFailed
        ? summaryRequestCompactText()
        : distanceKm === null
          ? uiText('No distance measurement', 'Нет измерения дистанции')
          : uiText('Recorded distance', 'Записанная дистанция'),
    );
    setMetricRetry('distance', retrySummaryForCard);
    setMetric(
      'heart',
      summaryFailed ? unavailableValueText() : heartAverage === null ? null : numberText(heartAverage),
      summaryFailed
        ? summaryRequestCompactText()
        : heartAverage === null
          ? uiText('No heart-rate average', 'Нет среднего пульса')
          : `${uiText('Average', 'Среднее')}${hrv === null ? ` ${uiText('heart rate', 'пульс')}` : ` · HRV ${numberText(hrv, 0)} ms`}`,
    );
    setMetricRetry('heart', retrySummaryForCard);
    setMetric(
      'workouts',
      summaryFailed ? unavailableValueText() : exerciseCount === null ? null : numberText(exerciseCount ?? 0),
      summaryFailed
        ? summaryRequestCompactText()
        : exerciseCount === null
          ? uiText('No exercise measurement', 'Нет измерения тренировок')
          : exerciseCount === 0
            ? exerciseCoverage
            : `${exerciseDurationText ?? uiText('Duration unavailable', 'Длительность недоступна')} · ${exerciseCoverage}`,
    );
    setMetricRetry('workouts', retrySummaryForCard);
    setInlineRetry('[data-step-history-retry]', state.stepError ? () => void retryStepHistory(loadSeq, state.date) : undefined);

    const stepConflictDays = stepCoverage.rows.filter((point) => point.conflict).length;
    const stepInvalidProvenanceRows = stepCoverage.rows.filter((point) => point.unavailableReason === 'invalid-provenance').length;
    const stepHistoryCoverage = state.stepError
      ? stepHistoryFailedText()
      : [
          uiText('request completed', 'запрос выполнен'),
          stepConflictDays ? `${stepConflictDays} ${uiText('conflicting source days', 'конфликтующих дней источника')}` : '',
          stepInvalidProvenanceRows ? `${stepInvalidProvenanceRows} ${uiText('invalid provenance rows', 'строк с ошибочной принадлежностью')}` : '',
        ].filter(Boolean).join(' · ');

    renderSleepStages(
      'today-sleep-stages',
      !summaryFailed && sleep ? { ...sleep, date } : null,
      summaryFailed ? summaryRequestFailedText() : undefined,
    );

    const measurementSources = [...new Set([
      ...stepCoverage.rows.flatMap((point) => point.sources ?? []),
      ...(sleep ? sourceLabelsForRecord(sleep) : []),
      ...(Array.isArray(day?.exercise) ? day.exercise.flatMap((entry) => sourceLabelsForRecord(entry)) : []),
    ])];
    renderSummaryList('today-recap', [
      [uiText('Date', 'Дата'), `${dateText(date)} (${date})`],
      [uiText('Selected-day summary', 'Сводка выбранного дня'), summaryFailed ? summaryRequestFailedText() : uiText('request completed', 'запрос выполнен')],
      [uiText('Step history', 'История шагов'), stepHistoryCoverage],
      [uiText('Steps', 'Шаги'), summaryFailed || steps === null ? uiText('No data', 'Нет данных') : `${numberText(steps)} steps`],
      [uiText('Distance', 'Дистанция'), summaryFailed || distanceKm === null ? uiText('No data', 'Нет данных') : `${numberText(distanceKm, 2)} km`],
      [uiText('Sleep', 'Сон'), summaryFailed || asleepMinutes === null ? uiText('No data', 'Нет данных') : minutesText(asleepMinutes)],
      [uiText('Workouts', 'Тренировки'), summaryFailed || exerciseCount === null
        ? summaryFailed ? summaryRequestFailedText() : uiText('No exercise measurement', 'Нет измерения тренировок')
        : exerciseCount === 0
          ? uiText('Zero recorded workouts', 'Записано 0 тренировок')
          : `${exerciseCount} · ${exerciseDurationText ?? uiText('duration unavailable', 'длительность недоступна')} · ${exerciseCoverage}`],
      [uiText('Measurement provenance', 'Принадлежность измерений'), measurementSources.length ? measurementSources.join(', ') : uiText('unattributed upstream aggregate or unavailable', 'агрегат upstream без указания источника или недоступен')],
      [uiText('Data freshness', 'Свежесть данных'), source],
      [uiText('Time zone', 'Часовой пояс'), uiText('Times are shown in the browser local time zone; source UTC offsets remain visible in raw data.', 'Время показано в локальном часовом поясе браузера; исходные UTC-смещения видны в raw-данных.')],
      [uiText('Privacy', 'Конфиденциальность'), uiText('Dashboard data stays in this local deployment; demo screenshots use synthetic data.', 'Данные остаются в этом локальном развёртывании; демонстрационные снимки используют синтетические данные.')],
    ]);
  };

  const retrySummary = async (generation: number, date: string): Promise<void> => {
    const version = ++summaryVersion;
    const result = await summary(date).then(
      (day) => ({ day, error: null as string | null }),
      (error) => ({ day: null, error: errorMessage(error) }),
    );
    if (generation !== loadSeq || version !== summaryVersion || !currentState || currentState.date !== date) return;
    currentState = { ...currentState, day: result.day, summaryError: result.error };
    renderState(currentState);
    updateGlobalFailureState(currentState);
  };

  const retryStepHistory = async (generation: number, date: string): Promise<void> => {
    const version = ++stepVersion;
    const result = await history('steps', 7, date).then(
      (stepHistory) => ({ stepHistory, error: null as string | null }),
      (error) => ({ stepHistory: null, error: errorMessage(error) }),
    );
    if (generation !== loadSeq || version !== stepVersion || !currentState || currentState.date !== date) return;
    currentState = { ...currentState, stepHistory: result.stepHistory, stepError: result.error };
    renderState(currentState);
    updateGlobalFailureState(currentState);
  };

  const load = async (): Promise<void> => {
    const seq = ++loadSeq;
    const date = endDateForPage();
    hideApiError('today-api-error');
    setConnectionState('today-connection', false);
    try {
      const [dayResult, deviceResult, stepResult] = await Promise.allSettled([
        summary(date),
        devices(),
        history('steps', 7, date),
      ]);
      if (seq !== loadSeq) return;
      const deviceList = deviceResult.status === 'fulfilled' ? deviceResult.value : [];
      const devicesError = deviceResult.status === 'rejected' ? errorMessage(deviceResult.reason) : null;
      currentState = {
        date,
        day: dayResult.status === 'fulfilled' ? dayResult.value : null,
        summaryError: dayResult.status === 'rejected' ? errorMessage(dayResult.reason) : null,
        deviceList,
        devicesError,
        stepHistory: stepResult.status === 'fulfilled' ? stepResult.value : null,
        stepError: stepResult.status === 'rejected' ? errorMessage(stepResult.reason) : null,
        source: devicesError
          ? uiText('Device sync status unavailable', 'Статус синхронизации устройства недоступен')
          : connectionSource(deviceList[0]),
      };
      renderState(currentState);
      updateGlobalFailureState(currentState);
    } catch (error) {
      if (seq !== loadSeq) return;
      const message = errorMessage(error);
      if (isConnectionError(message)) setConnectionState('today-connection', true, load);
      else showApiError('today-api-error', message, load);
    }
  };

  onPageRefresh(() => void load());
  void load();
  updateSyncStatus();
  onPageDateChange(() => {
    void load();
  });
}
