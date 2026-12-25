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
  showApiError,
  connectionSource,
  summary,
  devices,
  timeText,
  uiText,
  updateSyncStatus,
  type ExerciseHistorySession,
} from './core';
import { exerciseDurationAggregate, normalizeCivilSeries } from './measurement-correctness';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => char === '&' ? '&amp;' : char === '<' ? '&lt;' : char === '>' ? '&gt;' : char === '"' ? '&quot;' : '&#39;');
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
    ].filter(Boolean).join(' · ');
    return `<article class="workout-item"><div class="workout-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="14" cy="4.5" r="2"/><path d="m5 20 4-6 3 2 3-5 4 2M10 8l4 2 3-3"/></svg></div><div><h3>${escapeHtml(session.name ?? session.type ?? uiText('Workout', 'Тренировка'))}</h3><p>${escapeHtml(timeText(session.start))}–${escapeHtml(timeText(session.end))} · ${escapeHtml(dateText(session.date))}</p><p class="workout-facts">${escapeHtml(facts || uiText('Duration and metrics unavailable', 'Длительность и метрики недоступны'))}</p></div></article>`;
  }).join('');
}


function setText(selector: string, value: string): void {
  const node = document.querySelector<HTMLElement>(selector);
  if (node) node.textContent = value;
}

export function initFitnessPage(): void {
  let loadSeq = 0;
  const load = async (): Promise<void> => {
    const seq = ++loadSeq;
    const endDate = endDateForPage();
    const days = selectedRange('fitness-range', 7);
    hideApiError('fitness-api-error');
    setConnectionState('fitness-connection', false);
    try {
      const [exerciseHistory, stepHistory, day, deviceList] = await Promise.all([
        history('exercise', days, endDate),
        history('steps', days, endDate),
        summary(endDate).catch(() => null),
        devices().catch(() => []),
      ]);
      if (seq !== loadSeq) return;
      const rawSessions = Array.isArray(exerciseHistory.sessions) ? exerciseHistory.sessions as ExerciseHistorySession[] : [];
      const sessionTime = (session: ExerciseHistorySession): number => parseQualifiedInstant(session.start) ?? parseQualifiedInstant(session.end) ?? 0;
      const sessions = rawSessions
        .filter((session) => typeof session === 'object' && session !== null)
        .slice()
        .sort((a, b) => sessionTime(b) - sessionTime(a));
      const device = deviceList[0];
      const source = connectionSource(device);
      const durationAggregate = exerciseDurationAggregate(exerciseHistory.sessions);
      const durationMinutes = durationAggregate.minutes;
      const hasDistance = sessions.some((session) => parseNumber(session.metrics?.distanceMillimeters) !== null);
      const hasCalories = sessions.some((session) => parseNumber(session.metrics?.caloriesKcal) !== null);
      const distanceKm = sessions.reduce((sum, session) => sum + (kilometers(parseNumber(session.metrics?.distanceMillimeters)) ?? 0), 0);
      const calories = sessions.reduce((sum, session) => sum + (parseNumber(session.metrics?.caloriesKcal) ?? 0), 0);

      setText('[data-fitness-source]', source);
      setText('[data-fitness-count]', sessions.length ? `${numberText(sessions.length)} ${uiText('workouts', 'тренировок')}` : uiText('No workouts', 'Нет тренировок'));
      setText('[data-fitness-duration]', sessions.length && durationMinutes !== null ? minutesText(durationMinutes) : uiText('No data', 'Нет данных'));
      setText('[data-fitness-distance]', hasDistance ? numberText(distanceKm, 2) : uiText('No data', 'Нет данных'));
      setText('[data-fitness-energy]', hasCalories ? numberText(calories) : uiText('No data', 'Нет данных'));

      const stepCoverage = normalizeCivilSeries(stepHistory.points, days, endDate, 'total');
      renderTrendChart('fitness-steps', stepCoverage.rows.map((point) => ({
        label: dateText(point.date),
        value: point.value,
        status: point.conflict
          ? uiText('Conflicting source rows', 'Конфликтующие строки источника')
          : point.unavailableReason === 'invalid'
            ? uiText('Invalid source rows', 'Ошибочные строки источника')
            : undefined,
      })), { unit: uiText('steps', 'шагов'), color: 'var(--fitness-ink)' });
      const list = document.getElementById('workout-list');
      if (list) list.innerHTML = workoutRows(sessions);

      const todaySteps = deepNumber(day?.steps, ['countSum', 'count']);
      renderSummaryList('fitness-recap', [
        [uiText('Range', 'Диапазон'), `${exerciseHistory.startDate ?? '—'} – ${exerciseHistory.endDate ?? endDate}`],
        [uiText('Workouts', 'Тренировки'), sessions.length ? `${sessions.length} ${uiText('recorded', 'записано')}` : uiText('No data', 'Нет данных')],
        [uiText('Duration coverage', 'Покрытие длительности'), sessions.length ? `${durationAggregate.measuredCount}/${durationAggregate.totalCount} ${uiText('measured', 'измерено')}${durationAggregate.missingCount ? ` · ${durationAggregate.missingCount} ${uiText('missing', 'отсутствует')}` : ''}${durationAggregate.invalidCount ? ` · ${durationAggregate.invalidCount} ${uiText('invalid', 'ошибочно')}` : ''}` : uiText('No data', 'Нет данных')],
        [uiText('Selected-date steps', 'Шаги за выбранную дату'), todaySteps === null ? uiText('No data', 'Нет данных') : `${numberText(todaySteps)} steps`],
        [uiText('Distance', 'Дистанция'), hasDistance ? `${numberText(distanceKm, 2)} km` : uiText('No data', 'Нет данных')],
        [uiText('Energy', 'Энергия'), hasCalories ? `${numberText(calories)} ${uiText('kcal estimated', 'ккал оценка')}` : uiText('No data', 'Нет данных')],
        [uiText('Source', 'Источник'), source],
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (seq !== loadSeq) return;
      if (isConnectionError(message)) setConnectionState('fitness-connection', true, load);
      else showApiError('fitness-api-error', message, load);
      for (const selector of ['[data-fitness-duration]', '[data-fitness-distance]', '[data-fitness-energy]']) setText(selector, uiText('No data', 'Нет данных'));
      setText('[data-fitness-count]', uiText('Unavailable', 'Недоступно'));
      const list = document.getElementById('workout-list');
      if (list) list.innerHTML = `<div class="chart-empty" role="status"><strong>${escapeHtml(uiText('Unable to load', 'Не удалось загрузить'))}</strong><span>${escapeHtml(uiText('Workout data is temporarily unavailable.', 'Данные тренировок временно недоступны.'))}</span></div>`;
      renderTrendChart('fitness-steps', [], { unit: uiText('steps', 'шагов'), color: 'var(--fitness-ink)' });
      renderSummaryList('fitness-recap', [
        [uiText('Status', 'Статус'), uiText('Unable to load data', 'Не удалось загрузить данные')],
        [uiText('Missing measurements', 'Отсутствующие измерения'), uiText('Unavailable values remain empty rather than becoming zero', 'Недоступные значения остаются пустыми и не становятся нулём')],
      ]);
    }
  };

  initDateRange('fitness-range', () => void load());
  onPageDateChange(() => void load());
  onPageRefresh(() => void load());
  void load();
  updateSyncStatus();
}
