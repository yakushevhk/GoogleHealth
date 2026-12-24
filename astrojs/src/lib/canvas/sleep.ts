/** Sleep page renderer: nightly duration chart plus detailed hypnogram. */
import {
  dateText,
  devices,
  endDateForPage,
  freshness,
  hideApiError,
  isConnectionError,
  history,
  initDateRange,
  minutesText,
  numberText,
  onPageDateChange,
  onPageRefresh,
  parseNumber,
  renderSleepStages,
  renderSummaryList,
  renderTrendChart,
  selectedRange,
  setConnectionState,
  setMetric,
  showApiError,
  sourceName,
  timeText,
  updateSyncStatus,
  type SleepHistorySession,
} from './core';


function compactStageMinutes(session: SleepHistorySession | null, stageType: string): number | null {
  if (!session) return null;
  const total = (session.stages ?? []).reduce((sum, stage) => {
    const record = stage as unknown as Record<string, unknown>;
    const type = String(record.stage ?? record.type ?? '');
    return type === stageType ? sum + (parseNumber(record.minutes) ?? 0) : sum;
  }, 0);
  return total > 0 ? total : null;
}

export function initSleepPage(): void {
  const load = async (): Promise<void> => {
    const endDate = endDateForPage();
    const days = selectedRange('sleep-range', 7);
    hideApiError('sleep-api-error');
    setConnectionState('sleep-connection', false);
    try {
      const [sleepHistory, deviceList] = await Promise.all([
        history('sleep', days, endDate),
        devices().catch(() => []),
      ]);
      const sessions = ((sleepHistory.sessions ?? []) as SleepHistorySession[])
        .slice()
        .sort((a, b) => (a.start ?? a.date).localeCompare(b.start ?? b.date));
      const latest = sessions[sessions.length - 1] ?? null;
      const device = deviceList[0];
      const source = `${sourceName(device)} · ${freshness(device)}`;
      const latestAsleep = latest ? (latest.asleepMinutes ?? parseNumber(latest.summary?.minutesAsleep)) : null;
      const latestPeriod = latest ? (latest.minutesInSleepPeriod ?? parseNumber(latest.summary?.minutesInSleepPeriod) ?? (latest.seconds ? latest.seconds / 60 : null)) : null;
      const latestAwake = latest ? (latest.awakeMinutes ?? parseNumber(latest.summary?.minutesAwake) ?? compactStageMinutes(latest, 'AWAKE')) : null;

      setMetric('sleep-duration', latestAsleep === null ? null : minutesText(latestAsleep), latestAsleep === null ? 'No sleep duration data' : `Latest recorded night · ${latest?.date ?? ''}`, source);
      setMetric('sleep-period', latestPeriod === null ? null : minutesText(latestPeriod), latestPeriod === null ? 'No sleep-period data' : 'Time in sleep period', source);
      setMetric('sleep-awake', latestAwake === null ? null : minutesText(latestAwake), latestAwake === null ? 'No awake-after-sleep data' : 'Awake time reported during the sleep period', source);
      setMetric('sleep-nights', numberText(sessions.length), sessions.length ? `${days === 1 ? 'Day' : days === 7 ? 'Week' : 'Month'} total` : 'No sessions in range', source);

      renderTrendChart('sleep-duration-chart', sessions.map((session) => ({
        label: dateText(session.date),
        value: session.asleepMinutes ?? parseNumber(session.summary?.minutesAsleep),
      })), { unit: 'minutes asleep', color: 'var(--sleep-ink)' });
      renderSleepStages('sleep-stage-detail', latest);

      renderSummaryList('sleep-recap', [
        ['Range', `${sleepHistory.startDate ?? '—'} to ${sleepHistory.endDate ?? endDate}`],
        ['Latest bedtime', latest?.start ? timeText(latest.start) : 'No data'],
        ['Latest wake time', latest?.end ? timeText(latest.end) : 'No data'],
        ['Source UTC offsets', latest ? `${latest.startUtcOffset ?? '—'} / ${latest.endUtcOffset ?? '—'}` : 'No data'],
        ['Nights with data', numberText(sessions.length)],
        ['Comparison note', 'Bars compare only recorded nights in the selected range; no target or health judgment is applied.'],
        ['Source', source],
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (isConnectionError(message)) setConnectionState('sleep-connection', true, load);
      else showApiError('sleep-api-error', message, load);
      for (const id of ['sleep-duration', 'sleep-period', 'sleep-awake', 'sleep-nights']) setMetric(id, null, 'Unable to load data');
      renderSleepStages('sleep-stage-detail', null);
      renderTrendChart('sleep-duration-chart', [], { unit: 'minutes asleep', color: 'var(--sleep-ink)' });
      renderSummaryList('sleep-recap', [
        ['Status', 'Unable to load data'],
        ['Comparison note', 'No comparison is inferred while source data is unavailable.'],
      ]);
    }
  };

  initDateRange('sleep-range', () => void load());
  onPageDateChange(() => void load());
  onPageRefresh(() => void load());
  void load();
  updateSyncStatus();
}
