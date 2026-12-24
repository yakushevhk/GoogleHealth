/** Fitness page renderer: actual recorded workouts plus daily step trends. */
import {
  dateText,
  deepNumber,
  endDateForPage,
  freshness,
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
  renderSummaryList,
  renderTrendChart,
  selectedRange,
  setConnectionState,
  setMetric,
  showApiError,
  sourceName,
  summary,
  devices,
  timeText,
  updateSyncStatus,
  type ExerciseHistorySession,
} from './core';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => char === '&' ? '&amp;' : char === '<' ? '&lt;' : char === '>' ? '&gt;' : char === '"' ? '&quot;' : '&#39;');
}

function workoutRows(sessions: ExerciseHistorySession[]): string {
  if (!sessions.length) {
    return '<div class="chart-empty" role="status"><strong>No workouts</strong><span>No recorded exercise sessions in this range.</span></div>';
  }
  return sessions.map((session) => {
    const distanceKm = kilometers(parseNumber(session.metrics?.distanceMillimeters));
    const calories = parseNumber(session.metrics?.caloriesKcal);
    const steps = parseNumber(session.metrics?.steps);
    const facts = [
      session.seconds === null || session.seconds === undefined ? null : minutesText(session.seconds / 60),
      distanceKm === null ? null : `${numberText(distanceKm, 2)} km`,
      calories === null ? null : `${numberText(calories)} kcal estimated`,
      steps === null ? null : `${numberText(steps)} steps`,
    ].filter(Boolean).join(' · ');
    return `<article class="workout-item"><div class="workout-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="14" cy="4.5" r="2"/><path d="m5 20 4-6 3 2 3-5 4 2M10 8l4 2 3-3"/></svg></div><div><h3>${escapeHtml(session.name ?? session.type ?? 'Workout')}</h3><p>${escapeHtml(timeText(session.start))}–${escapeHtml(timeText(session.end))} · ${escapeHtml(session.date)}</p><p class="workout-facts">${escapeHtml(facts || 'Duration and metrics unavailable')}</p></div></article>`;
  }).join('');
}

export function initFitnessPage(): void {
  const load = async (): Promise<void> => {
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
      const sessions = ((exerciseHistory.sessions ?? []) as ExerciseHistorySession[])
        .slice()
        .sort((a, b) => (b.start ?? b.date).localeCompare(a.start ?? a.date));
      const device = deviceList[0];
      const source = `${sourceName(device)} · ${freshness(device)}`;
      const durationMinutes = sessions.reduce((sum, session) => sum + ((session.seconds ?? 0) / 60), 0);
      const hasDistance = sessions.some((session) => parseNumber(session.metrics?.distanceMillimeters) !== null);
      const hasCalories = sessions.some((session) => parseNumber(session.metrics?.caloriesKcal) !== null);
      const distanceKm = sessions.reduce((sum, session) => sum + (kilometers(parseNumber(session.metrics?.distanceMillimeters)) ?? 0), 0);
      const calories = sessions.reduce((sum, session) => sum + (parseNumber(session.metrics?.caloriesKcal) ?? 0), 0);

      setMetric('workouts', numberText(sessions.length), sessions.length ? `${days === 1 ? 'Day' : days === 7 ? 'Week' : 'Month'} total` : 'No workout sessions in range', source);
      setMetric('duration', sessions.length ? minutesText(durationMinutes) : null, sessions.length ? 'Recorded workout duration' : 'No duration data', source);
      setMetric('distance', hasDistance ? numberText(distanceKm, 2) : null, hasDistance ? 'Recorded distance' : 'No distance data', source);
      setMetric('energy', hasCalories ? numberText(calories) : null, hasCalories ? 'Estimated calories reported by source' : 'No calorie estimate', source);

      renderTrendChart('fitness-steps', (stepHistory.points ?? []).map((point) => ({ label: dateText(point.date), value: point.sum ?? point.avg ?? null })), { unit: 'steps', color: 'var(--fitness-ink)' });
      const list = document.getElementById('workout-list');
      if (list) list.innerHTML = workoutRows(sessions);

      const todaySteps = deepNumber(day?.steps, ['countSum', 'count']);
      renderSummaryList('fitness-recap', [
        ['Range', `${exerciseHistory.startDate ?? '—'} to ${exerciseHistory.endDate ?? endDate}`],
        ['Workouts', sessions.length ? `${sessions.length} recorded` : 'No data'],
        ['Selected-date steps', todaySteps === null ? 'No data' : `${numberText(todaySteps)} steps`],
        ['Distance', hasDistance ? `${numberText(distanceKm, 2)} km` : 'No data'],
        ['Energy', hasCalories ? `${numberText(calories)} kcal estimated` : 'No data'],
        ['Source', source],
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (isConnectionError(message)) setConnectionState('fitness-connection', true, load);
      else showApiError('fitness-api-error', message, load);
      for (const id of ['workouts', 'duration', 'distance', 'energy']) setMetric(id, null, 'Unable to load data');
      const list = document.getElementById('workout-list');
      if (list) list.innerHTML = '<div class="chart-empty" role="status"><strong>Unable to load</strong><span>Workout data is temporarily unavailable.</span></div>';
      renderTrendChart('fitness-steps', [], { unit: 'steps', color: 'var(--fitness-ink)' });
      renderSummaryList('fitness-recap', [
        ['Status', 'Unable to load data'],
        ['Missing measurements', 'Unavailable values remain empty rather than becoming zero'],
      ]);
    }
  };

  initDateRange('fitness-range', () => void load());
  onPageDateChange(() => void load());
  onPageRefresh(() => void load());
  void load();
  updateSyncStatus();
}
