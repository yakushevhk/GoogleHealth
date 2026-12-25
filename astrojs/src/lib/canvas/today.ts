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
  setMetric,
  showApiError,
  summary,
  timeText,
  uiText,
  updateSyncStatus,
} from './core';
import { exerciseDurationAggregate, normalizeCivilSeries } from './measurement-correctness';

function setText(selector: string, value: string): void {
  const el = document.querySelector<HTMLElement>(selector);
  if (el) el.textContent = value;
}

export function initTodayPage(): void {
  let loadSeq = 0;
  const load = async (): Promise<void> => {
    const seq = ++loadSeq;
    const date = endDateForPage();
    hideApiError('today-api-error');
    setConnectionState('today-connection', false);
    try {
      const [day, deviceList, stepHistory] = await Promise.all([
        summary(date),
        devices().catch(() => []),
        history('steps', 7, date).catch(() => ({ points: [] })),
      ]);
      if (seq !== loadSeq) return;
      const source = connectionSource(deviceList[0]);
      const steps = deepNumber(day.steps, ['countSum', 'count']);
      const activeCalories = deepNumber(day.active_calories, ['kcalSum', 'kcal']);
      const totalCalories = deepNumber(day.total_calories, ['kcalSum', 'kcal']);
      const sleep = day.sleep?.[0] ?? null;
      const asleepMinutes = sleep?.summary?.minutesAsleep === null || sleep?.summary?.minutesAsleep === undefined
        ? null
        : parseNumber(sleep.summary.minutesAsleep);
      const heartAverage = deepNumber(day.heart_rate, ['beatsPerMinuteAvg', 'average', 'avg']);
      const hrv = deepNumber(day.heart_rate_variability, ['averageHeartRateVariabilityMilliseconds', 'rmssdMillis', 'avg', 'average']);
      const distanceKm = kilometers(deepNumber(day.distance, ['millimetersSum', 'millimeters']));
      const exerciseListMeasured = Array.isArray(day.exercise);
      const exerciseCount = exerciseListMeasured ? (day.exercise?.length ?? 0) : null;
      const exerciseDurations = exerciseDurationAggregate(day.exercise);
      const exerciseDurationText = exerciseDurations.minutes === null ? null : minutesText(exerciseDurations.minutes);
      const exerciseCoverage = exerciseCount === null
        ? uiText('Exercise list absent', 'Список тренировок отсутствует')
        : exerciseCount === 0
          ? uiText('Recorded exercise list: zero entries', 'Записанный список тренировок: 0 записей')
          : `${exerciseDurations.measuredCount}/${exerciseDurations.totalCount} ${uiText('durations measured', 'длительностей измерено')}${exerciseDurations.missingCount ? ` · ${exerciseDurations.missingCount} ${uiText('missing', 'отсутствует')}` : ''}${exerciseDurations.invalidCount ? ` · ${exerciseDurations.invalidCount} ${uiText('invalid', 'ошибочно')}` : ''}`;
      const stepCoverage = normalizeCivilSeries(stepHistory.points, 7, date, 'total');
      const stepRows = stepCoverage.rows.map((point) => ({
        label: dateText(point.date),
        value: point.value,
        status: point.conflict
          ? uiText('Conflicting source rows', 'Конфликтующие строки источника')
          : point.unavailableReason === 'invalid'
            ? uiText('Invalid source rows', 'Ошибочные строки источника')
            : undefined,
      }));

      setText('[data-today-source]', source);
      setText('[data-today-sleep-source]', source);
      setText('[data-hero-steps]', steps === null ? uiText('No data', 'Нет данных') : numberText(steps));
      setText('[data-hero-distance]', steps === null
        ? uiText('No step measurement for this date', 'Нет измерения шагов за эту дату')
        : distanceKm === null
          ? `${dateText(date)} · ${uiText('distance unavailable', 'дистанция недоступна')}`
          : `${dateText(date)} · ${numberText(distanceKm, 2)} ${uiText('km recorded', 'км записано')}`);
      setText('[data-hero-sleep]', asleepMinutes === null ? uiText('No data', 'Нет данных') : minutesText(asleepMinutes));
      setText('[data-hero-bedtime]', sleep?.start ? timeText(sleep.start) : uiText('No data', 'Нет данных'));
      setText('[data-hero-wake]', sleep?.end ? timeText(sleep.end) : uiText('No data', 'Нет данных'));
      setText('[data-hero-sleep-meta]', asleepMinutes === null
        ? uiText('No sleep session for this night', 'Нет записи сна за эту ночь')
        : `${sleep?.start && sleep?.end ? `${timeText(sleep.start)}–${timeText(sleep.end)} · ` : ''}${uiText('recorded duration, not a quality score', 'записанная длительность, не оценка качества')}`);
      renderSparkline('today-step-sparkline', stepRows, { unit: uiText('steps', 'шагов'), color: 'var(--activity-ink)' });

      setMetric('activity', activeCalories === null ? null : numberText(activeCalories), activeCalories === null ? uiText('No active-energy measurement', 'Нет измерения активной энергии') : `${uiText('Total', 'Всего')} ${totalCalories === null ? '—' : numberText(totalCalories)} kcal`);
      setMetric('distance', distanceKm === null ? null : numberText(distanceKm, 2), distanceKm === null ? uiText('No distance measurement', 'Нет измерения дистанции') : uiText('Recorded distance', 'Записанная дистанция'));
      setMetric('heart', heartAverage === null ? null : numberText(heartAverage), heartAverage === null ? uiText('No heart-rate average', 'Нет среднего пульса') : `${uiText('Average', 'Среднее')}${hrv === null ? ` ${uiText('heart rate', 'пульс')}` : ` · HRV ${numberText(hrv, 0)} ms`}`);
      setMetric(
        'workouts',
        exerciseCount === null ? null : numberText(exerciseCount),
        exerciseCount === null
          ? uiText('No exercise measurement', 'Нет измерения тренировок')
          : exerciseCount === 0
            ? exerciseCoverage
            : `${exerciseDurationText ?? uiText('Duration unavailable', 'Длительность недоступна')} · ${exerciseCoverage}`,
      );
      renderSleepStages('today-sleep-stages', sleep ? { ...sleep, date } : null);

      renderSummaryList('today-recap', [
        [uiText('Date', 'Дата'), `${dateText(date)} (${date})`],
        [uiText('Steps', 'Шаги'), steps === null ? uiText('No data', 'Нет данных') : `${numberText(steps)} steps`],
        [uiText('Distance', 'Дистанция'), distanceKm === null ? uiText('No data', 'Нет данных') : `${numberText(distanceKm, 2)} km`],
        [uiText('Sleep', 'Сон'), asleepMinutes === null ? uiText('No data', 'Нет данных') : minutesText(asleepMinutes)],
        [uiText('Workouts', 'Тренировки'), exerciseCount === null
          ? uiText('No exercise measurement', 'Нет измерения тренировок')
          : exerciseCount === 0
            ? uiText('Zero recorded workouts', 'Записано 0 тренировок')
            : `${exerciseCount} · ${exerciseDurationText ?? uiText('duration unavailable', 'длительность недоступна')} · ${exerciseCoverage}`],
        [uiText('Data freshness', 'Свежесть данных'), source],
        [uiText('Time zone', 'Часовой пояс'), uiText('Times are shown in the browser local time zone; source UTC offsets remain visible in raw data.', 'Время показано в локальном часовом поясе браузера; исходные UTC-смещения видны в raw-данных.')],
        [uiText('Privacy', 'Конфиденциальность'), uiText('Dashboard data stays in this local deployment; demo screenshots use synthetic data.', 'Данные остаются в этом локальном развёртывании; демонстрационные снимки используют синтетические данные.')],
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (seq !== loadSeq) return;
      if (isConnectionError(message)) {
        setConnectionState('today-connection', true, load);
      } else {
        showApiError('today-api-error', message, load);
      }
      setText('[data-hero-steps]', uiText('No data', 'Нет данных'));
      setText('[data-hero-distance]', uiText('Unable to load data', 'Не удалось загрузить данные'));
      setText('[data-hero-sleep]', uiText('No data', 'Нет данных'));
      setText('[data-hero-bedtime]', uiText('No data', 'Нет данных'));
      setText('[data-hero-wake]', uiText('No data', 'Нет данных'));
      setText('[data-hero-sleep-meta]', uiText('Unable to load data', 'Не удалось загрузить данные'));
      renderSparkline('today-step-sparkline', [], { unit: uiText('steps', 'шагов'), color: 'var(--activity-ink)' });
      for (const id of ['activity', 'distance', 'heart', 'workouts']) setMetric(id, null, uiText('Unable to load data', 'Не удалось загрузить данные'));
      renderSleepStages('today-sleep-stages', null);
      renderSummaryList('today-recap', [
        [uiText('Status', 'Статус'), uiText('Unable to load data', 'Не удалось загрузить данные')],
        [uiText('Privacy', 'Конфиденциальность'), uiText('No measurements are synthesized or inferred while the source is unavailable.', 'Пока источник недоступен, измерения не синтезируются и не выводятся.')],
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
