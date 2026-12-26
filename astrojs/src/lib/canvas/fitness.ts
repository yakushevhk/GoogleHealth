/** Fitness page renderer: actual recorded workouts plus daily step trends. */
import {
  dateText,
  deepNumber,
  endDateForPage,
  hideApiError,
  isConnectionError,
  history,
  initDateRange,
  kilometers,
  minutesText,
  numberText,
  onPageDateChange,
  onPageRefresh,
  parseNumber,
  parseQualifiedInstant,
  renderSummaryList,
  renderTrendChart,
  selectedRange,
  setConnectionState,
  setInlineRetry,
  showApiError,
  connectionSource,
  summary,
  devices,
  timeText,
  uiText,
  updateSyncStatus,
  type ExerciseHistorySession,
} from './core';
import { dedupeProvenanceRecords, exerciseDurationAggregate, normalizeCivilSeries, provenanceOfRecord, sourceLabelsForRecord } from './measurement-correctness';

type SummaryResult = Awaited<ReturnType<typeof summary>>;
type HistoryResult = Awaited<ReturnType<typeof history>>;
type DeviceResult = Awaited<ReturnType<typeof devices>>;

interface FitnessState {
  endDate: string;
  days: number;
  exerciseHistory: HistoryResult | null;
  exerciseError: string | null;
  stepHistory: HistoryResult | null;
  stepError: string | null;
  day: SummaryResult | null;
  summaryError: string | null;
  deviceList: DeviceResult;
  devicesError: string | null;
  source: string;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => char === '&' ? '&amp;' : char === '<' ? '&lt;' : char === '>' ? '&gt;' : char === '"' ? '&quot;' : '&#39;');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function exerciseHistoryFailedText(): string {
  return uiText('Workout history request failed; retry is available', 'Запрос истории тренировок не удался; доступен повтор');
}

function stepHistoryFailedText(): string {
  return uiText('Step history request failed; retry is available', 'Запрос истории шагов не удался; доступен повтор');
}

function summaryRequestFailedText(): string {
  return uiText('Selected-day summary request failed', 'Запрос сводки выбранного дня не удался');
}

function deviceRequestFailedText(): string {
  return uiText('Device sync status request failed', 'Запрос статуса синхронизации устройства не удался');
}

function unavailableValueText(): string {
  return uiText('Error', 'Ошибка');
}

function workoutRows(sessions: ExerciseHistorySession[]): string {
  if (!sessions.length) {
    return `<div class="chart-empty" role="status"><strong>${escapeHtml(uiText('No workouts', 'Нет тренировок'))}</strong><span>${escapeHtml(uiText('No recorded exercise sessions in this range.', 'В этом диапазоне нет записанных тренировок.'))}</span></div>`;
  }
  return sessions.map((session) => {
    const distanceKm = kilometers(parseNumber(session.metrics?.distanceMillimeters));
    const calories = parseNumber(session.metrics?.caloriesKcal);
    const steps = parseNumber(session.metrics?.steps);
    const facts = [
      session.seconds === null || session.seconds === undefined ? null : minutesText(session.seconds / 60),
      distanceKm === null ? null : `${numberText(distanceKm, 2)} km`,
      calories === null ? null : `${numberText(calories)} ${uiText('kcal estimated', 'ккал оценка')}`,
      steps === null ? null : `${numberText(steps)} ${uiText('steps', 'шагов')}`,
      sourceLabelsForRecord(session).length ? `${uiText('source', 'источник')}: ${sourceLabelsForRecord(session).join(', ')}` : null,
    ].filter(Boolean).join(' · ');
    return `<article class="workout-item"><div class="workout-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="14" cy="4.5" r="2"/><path d="m5 20 4-6 3 2 3-5 4 2M10 8l4 2 3-3"/></svg></div><div><h3>${escapeHtml(session.name ?? session.type ?? uiText('Workout', 'Тренировка'))}</h3><p>${escapeHtml(timeText(session.start))}–${escapeHtml(timeText(session.end))} · ${escapeHtml(dateText(session.date))}</p><p class="workout-facts">${escapeHtml(facts || uiText('Duration and metrics unavailable', 'Длительность и метрики недоступны'))}</p></div></article>`;
  }).join('');
}

function workoutErrorRows(): string {
  return `<div class="chart-empty" role="status"><strong>${escapeHtml(uiText('Workout history request failed', 'Запрос истории тренировок не удался'))}</strong><span>${escapeHtml(uiText('Retry is available; missing values remain empty rather than becoming zero.', 'Доступен повтор; отсутствующие значения остаются пустыми и не становятся нулём.'))}</span></div>`;
}

function setText(selector: string, value: string): void {
  const node = document.querySelector<HTMLElement>(selector);
  if (node) node.textContent = value;
}

export function initFitnessPage(): void {
  let loadSeq = 0;
  let exerciseVersion = 0;
  let stepVersion = 0;
  let currentState: FitnessState | null = null;

  const updateGlobalFailureState = (state: FitnessState): void => {
    if (!state.exerciseError || !state.stepError) {
      hideApiError('fitness-api-error');
      setConnectionState('fitness-connection', false);
      return;
    }
    const firstError = state.exerciseError || state.stepError;
    if (isConnectionError(firstError)) setConnectionState('fitness-connection', true, load);
    else showApiError('fitness-api-error', uiText('Multiple independent data requests failed', 'Несколько независимых запросов данных не выполнены'), load);
  };

  const renderState = (state: FitnessState): void => {
    const exerciseFailed = state.exerciseError !== null;
    const stepsFailed = state.stepError !== null;
    const summaryFailed = state.summaryError !== null;
    const rawSessions = !exerciseFailed && Array.isArray(state.exerciseHistory?.sessions) ? state.exerciseHistory.sessions as ExerciseHistorySession[] : [];
    const provenanceDedupe = dedupeProvenanceRecords(rawSessions);
    const unresolvedRecordIds = new Set(provenanceDedupe.unresolvedRecordIds);
    const canonicalSessions = (provenanceDedupe.records as ExerciseHistorySession[]).filter((session) => {
      const provenance = provenanceOfRecord(session);
      return !provenance.malformed && !(provenance.recordId && unresolvedRecordIds.has(provenance.recordId));
    });
    const sessionTime = (session: ExerciseHistorySession): number => parseQualifiedInstant(session.start) ?? parseQualifiedInstant(session.end) ?? 0;
    const sessions = canonicalSessions
      .filter((session) => typeof session === 'object' && session !== null)
      .slice()
      .sort((a, b) => sessionTime(b) - sessionTime(a));
    const durationAggregate = exerciseDurationAggregate(exerciseFailed ? [] : provenanceDedupe.records);
    const durationMinutes = durationAggregate.minutes;
    const hasDistance = sessions.some((session) => parseNumber(session.metrics?.distanceMillimeters) !== null);
    const hasCalories = sessions.some((session) => parseNumber(session.metrics?.caloriesKcal) !== null);
    const distanceKm = sessions.reduce((sum, session) => sum + (kilometers(parseNumber(session.metrics?.distanceMillimeters)) ?? 0), 0);
    const calories = sessions.reduce((sum, session) => sum + (parseNumber(session.metrics?.caloriesKcal) ?? 0), 0);

    setText('[data-fitness-source]', state.source);
    setText('[data-fitness-count]', exerciseFailed
      ? unavailableValueText()
      : sessions.length ? `${numberText(sessions.length)} ${uiText('workouts', 'тренировок')}` : uiText('No workouts', 'Нет тренировок'));
    setText('[data-fitness-duration]', exerciseFailed
      ? unavailableValueText()
      : sessions.length && durationMinutes !== null ? minutesText(durationMinutes) : uiText('No data', 'Нет данных'));
    setText('[data-fitness-distance]', exerciseFailed
      ? unavailableValueText()
      : hasDistance ? numberText(distanceKm, 2) : uiText('No data', 'Нет данных'));
    setText('[data-fitness-energy]', exerciseFailed
      ? unavailableValueText()
      : hasCalories ? numberText(calories) : uiText('No data', 'Нет данных'));

    const stepCoverage = normalizeCivilSeries(stepsFailed ? [] : state.stepHistory?.points, state.days, state.endDate, 'total');
    renderTrendChart('fitness-steps', stepCoverage.rows.map((point) => ({
      label: dateText(point.date),
      value: stepsFailed ? null : point.value,
      status: stepsFailed
        ? uiText('Step history request failed', 'Запрос истории шагов не удался')
        : point.conflict
          ? uiText('Conflicting source rows', 'Конфликтующие строки источника')
          : point.unavailableReason === 'invalid-provenance'
            ? uiText('Invalid source provenance', 'Ошибочная принадлежность источнику')
            : point.unavailableReason === 'invalid'
              ? uiText('Invalid source rows', 'Ошибочные строки источника')
              : undefined,
      source: point.sources?.join(', '),
    })), {
      unit: uiText('steps', 'шагов'),
      color: 'var(--fitness-ink)',
      emptyMessage: stepsFailed ? stepHistoryFailedText() : undefined,
    });
    setInlineRetry('[data-chart-retry="fitness-steps"]', stepsFailed ? () => void retryStepHistory(loadSeq, state.endDate, state.days) : undefined);

    const list = document.getElementById('workout-list');
    if (list) list.innerHTML = exerciseFailed ? workoutErrorRows() : workoutRows(sessions);
    setInlineRetry('[data-exercise-history-retry]', exerciseFailed ? () => void retryExerciseHistory(loadSeq, state.endDate, state.days) : undefined);

    const todaySteps = summaryFailed ? null : deepNumber(state.day?.steps, ['countSum', 'count']);
    const exerciseCoverage = exerciseFailed
      ? exerciseHistoryFailedText()
      : sessions.length === 0
        ? uiText('Recorded exercise list: zero entries', 'Записанный список тренировок: 0 записей')
        : `${durationAggregate.measuredCount}/${durationAggregate.totalCount} ${uiText('measured', 'измерено')}${durationAggregate.missingCount ? ` · ${durationAggregate.missingCount} ${uiText('missing', 'отсутствует')}` : ''}${durationAggregate.invalidCount ? ` · ${durationAggregate.invalidCount} ${uiText('invalid', 'ошибочно')}` : ''}${durationAggregate.revisedRecords ? ` · ${durationAggregate.revisedRecords} ${uiText('superseded revisions excluded', 'устаревших версий исключено')}` : ''}`;
    const measurementSources = [...new Set(sessions.flatMap((session) => sourceLabelsForRecord(session)))];
    renderSummaryList('fitness-recap', [
      [uiText('Range', 'Диапазон'), `${state.exerciseHistory?.startDate ?? state.stepHistory?.startDate ?? '—'} – ${state.exerciseHistory?.endDate ?? state.stepHistory?.endDate ?? state.endDate}`],
      [uiText('Workout history', 'История тренировок'), exerciseFailed ? exerciseHistoryFailedText() : uiText('request completed', 'запрос выполнен')],
      [uiText('Step history', 'История шагов'), stepsFailed ? stepHistoryFailedText() : uiText('request completed', 'запрос выполнен')],
      [uiText('Workouts', 'Тренировки'), exerciseFailed ? unavailableValueText() : sessions.length ? `${sessions.length} ${uiText('recorded', 'записано')}` : uiText('Zero recorded workouts', 'Записано 0 тренировок')],
      [uiText('Duration coverage', 'Покрытие длительности'), exerciseCoverage],
      [uiText('Selected-date steps', 'Шаги за выбранную дату'), summaryFailed ? summaryRequestFailedText() : todaySteps === null ? uiText('No data', 'Нет данных') : `${numberText(todaySteps)} steps`],
      [uiText('Distance', 'Дистанция'), exerciseFailed ? unavailableValueText() : hasDistance ? `${numberText(distanceKm, 2)} km` : uiText('No data', 'Нет данных')],
      [uiText('Energy', 'Энергия'), exerciseFailed ? unavailableValueText() : hasCalories ? `${numberText(calories)} ${uiText('kcal estimated', 'ккал оценка')}` : uiText('No data', 'Нет данных')],
      [uiText('Device sync', 'Синхронизация устройства'), state.devicesError ? deviceRequestFailedText() : state.deviceList.length ? uiText('request completed', 'запрос выполнен') : uiText('No paired devices returned', 'Подключённые устройства не возвращены')],
      [uiText('Measurement provenance', 'Принадлежность измерений'), measurementSources.length ? measurementSources.join(', ') : uiText('unattributed or unavailable', 'не указана или недоступна')],
      [uiText('Source', 'Источник'), state.source],
    ]);
  };

  const retryExerciseHistory = async (generation: number, endDate: string, days: number): Promise<void> => {
    const version = ++exerciseVersion;
    const result = await history('exercise', days, endDate).then(
      (exerciseHistory) => ({ exerciseHistory, error: null as string | null }),
      (error) => ({ exerciseHistory: null, error: errorMessage(error) }),
    );
    if (generation !== loadSeq || version !== exerciseVersion || !currentState || currentState.endDate !== endDate || currentState.days !== days) return;
    currentState = { ...currentState, exerciseHistory: result.exerciseHistory, exerciseError: result.error };
    renderState(currentState);
    updateGlobalFailureState(currentState);
  };

  const retryStepHistory = async (generation: number, endDate: string, days: number): Promise<void> => {
    const version = ++stepVersion;
    const result = await history('steps', days, endDate).then(
      (stepHistory) => ({ stepHistory, error: null as string | null }),
      (error) => ({ stepHistory: null, error: errorMessage(error) }),
    );
    if (generation !== loadSeq || version !== stepVersion || !currentState || currentState.endDate !== endDate || currentState.days !== days) return;
    currentState = { ...currentState, stepHistory: result.stepHistory, stepError: result.error };
    renderState(currentState);
    updateGlobalFailureState(currentState);
  };

  const load = async (): Promise<void> => {
    const seq = ++loadSeq;
    const endDate = endDateForPage();
    const days = selectedRange('fitness-range', 7);
    hideApiError('fitness-api-error');
    setConnectionState('fitness-connection', false);
    try {
      const [exerciseResult, stepResult, dayResult, deviceResult] = await Promise.allSettled([
        history('exercise', days, endDate),
        history('steps', days, endDate),
        summary(endDate),
        devices(),
      ]);
      if (seq !== loadSeq) return;
      const deviceList = deviceResult.status === 'fulfilled' ? deviceResult.value : [];
      const devicesError = deviceResult.status === 'rejected' ? errorMessage(deviceResult.reason) : null;
      currentState = {
        endDate,
        days,
        exerciseHistory: exerciseResult.status === 'fulfilled' ? exerciseResult.value : null,
        exerciseError: exerciseResult.status === 'rejected' ? errorMessage(exerciseResult.reason) : null,
        stepHistory: stepResult.status === 'fulfilled' ? stepResult.value : null,
        stepError: stepResult.status === 'rejected' ? errorMessage(stepResult.reason) : null,
        day: dayResult.status === 'fulfilled' ? dayResult.value : null,
        summaryError: dayResult.status === 'rejected' ? errorMessage(dayResult.reason) : null,
        deviceList,
        devicesError,
        source: devicesError
          ? uiText('Device sync status unavailable', 'Статус синхронизации устройства недоступен')
          : connectionSource(deviceList[0]),
      };
      renderState(currentState);
      updateGlobalFailureState(currentState);
    } catch (error) {
      if (seq !== loadSeq) return;
      const message = errorMessage(error);
      if (isConnectionError(message)) setConnectionState('fitness-connection', true, load);
      else showApiError('fitness-api-error', message, load);
    }
  };

  initDateRange('fitness-range', () => void load());
  onPageDateChange(() => void load());
  onPageRefresh(() => void load());
  void load();
  updateSyncStatus();
}
