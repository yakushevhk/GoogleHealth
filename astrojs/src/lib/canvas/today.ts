/** Today page renderer: concise daily overview backed by /api/summary and /api/history. */
import {
  dateText,
  deepNumber,
  endDateForPage,
  freshness,
  hideApiError,
  isConnectionError,
  history,
  kilometers,
  minutesText,
  numberText,
  onPageDateChange,
  onPageRefresh,
  parseNumber,
  renderSleepStages,
  renderSummaryList,
  renderTrendChart,
  setConnectionState,
  setMetric,
  showApiError,
  sourceName,
  summary,
  devices,
  updateSyncStatus,
} from './core';

export function initTodayPage(): void {
  const load = async (): Promise<void> => {
    const date = endDateForPage();
    hideApiError('today-api-error');
    setConnectionState('today-connection', false);
    try {
      const [day, deviceList, stepHistory] = await Promise.all([
        summary(date),
        devices().catch(() => []),
        history('steps', 7, date).catch(() => ({ points: [] })),
      ]);
      const device = deviceList[0];
      const source = `${sourceName(device)} · ${freshness(device)}`;
      const steps = deepNumber(day.steps, ['countSum', 'count']);
      const activeCalories = deepNumber(day.active_calories, ['kcalSum', 'kcal']);
      const totalCalories = deepNumber(day.total_calories, ['kcalSum', 'kcal']);
      const sleep = day.sleep?.[0] ?? null;
      const asleepMinutes = sleep?.summary?.minutesAsleep ? parseNumber(sleep.summary.minutesAsleep) : null;
      const heartAverage = deepNumber(day.heart_rate, ['beatsPerMinuteAvg', 'average', 'avg']);
      const hrv = deepNumber(day.heart_rate_variability, ['averageHeartRateVariabilityMilliseconds', 'rmssdMillis', 'avg', 'average']);
      const distanceKm = kilometers(deepNumber(day.distance, ['millimetersSum', 'millimeters']));

      setMetric('steps', steps === null ? null : numberText(steps), steps === null ? 'No step measurement for this date' : `${dateText(date)} · source reported daily total`, source);
      setMetric('activity', activeCalories === null ? null : numberText(activeCalories), activeCalories === null ? 'No active-energy measurement' : `Active energy · total ${totalCalories === null ? '—' : numberText(totalCalories)} kcal`, source);
      setMetric('sleep', asleepMinutes === null ? null : minutesText(asleepMinutes), asleepMinutes === null ? 'No sleep session for this night' : `${sleep?.start ? 'session recorded' : 'sleep period recorded'} · not a quality score`, source);
      setMetric('heart', heartAverage === null ? null : numberText(heartAverage), heartAverage === null ? 'No heart-rate average' : `Average heart rate${hrv === null ? '' : ` · HRV ${numberText(hrv, 0)} ms`}`, source);

      renderTrendChart('today-steps', (stepHistory.points ?? []).map((point) => ({ label: dateText(point.date), value: point.sum ?? point.avg ?? null })), { unit: 'steps', color: 'var(--activity-ink)' });
      renderSleepStages('today-sleep-stages', sleep ? { ...sleep, date } : null);

      const exerciseCount = day.exercise?.length ?? 0;
      const exerciseMinutes = Math.round((day.exercise ?? []).reduce((sum, item) => {
        if (!item.start || !item.end) return sum;
        return sum + Math.max(0, Date.parse(item.end) - Date.parse(item.start)) / 1000;
      }, 0) / 60);
      renderSummaryList('today-recap', [
        ['Date', `${dateText(date)} (${date})`],
        ['Steps', steps === null ? 'No data' : `${numberText(steps)} steps`],
        ['Distance', distanceKm === null ? 'No data' : `${numberText(distanceKm, 2)} km`],
        ['Sleep', asleepMinutes === null ? 'No data' : minutesText(asleepMinutes)],
        ['Workouts', exerciseCount ? `${exerciseCount} · ${minutesText(exerciseMinutes)}` : 'No workouts'],
        ['Data freshness', source],
        ['Time zone', 'Times are shown in the browser local time zone; source UTC offsets remain visible in raw data.'],
        ['Privacy', 'Dashboard data stays in this local deployment; demo screenshots use synthetic data.'],
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (isConnectionError(message)) {
        setConnectionState('today-connection', true, load);
      } else {
        showApiError('today-api-error', message, load);
      }
      for (const id of ['steps', 'activity', 'sleep', 'heart']) setMetric(id, null, 'Unable to load data');
      renderTrendChart('today-steps', [], { unit: 'steps', color: 'var(--activity-ink)' });
      renderSleepStages('today-sleep-stages', null);
      renderSummaryList('today-recap', [
        ['Status', 'Unable to load data'],
        ['Privacy', 'No measurements are synthesized or inferred while the source is unavailable.'],
      ]);
    }
  };

  onPageRefresh(() => void load());
  void load();
  updateSyncStatus();
  onPageDateChange(() => {
    void load();
  });
}
