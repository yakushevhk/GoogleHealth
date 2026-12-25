/**
 * Minimal i18n — `en` and `ru`, key-based, with `{placeholder}` interpolation.
 * Isomorphic (no DOM requirement), used both in server templates and client
 * islands. Stored language round-trips through `<html data-lang>`; falls back
 * to `document.documentElement.lang`, then a hardcoded default.
 */
export type Locale = 'en' | 'ru';

const DICT: Record<Locale, Record<string, string>> = {
  en: {
    'nav.today': 'Today',
    'nav.fitness': 'Fitness',
    'nav.sleep': 'Sleep',
    'nav.health': 'Health',
    'nav.settings': 'Settings',
    'nav.overview': 'Overview',
    'nav.trends': 'Trends',
    'nav.zones': 'HR Zones',
    'nav.raw': 'RAW',
    'top.refresh': 'Refresh data',
    'top.refreshing': 'Refreshing…',
    'top.auto': 'auto {sec}s',
    'top.auto.off': 'auto off',
    'top.live': 'LIVE',
    'top.entry': 'Entry',
    'conn.no': 'no connection to Google Health',
    'preset.today': 'Today',
    'preset.yesterday': 'Yesterday',
    'preset.last7': 'Last 7 days',
    'preset.last30': 'Last 30 days',
    'preset.last90': 'Last 90 days',
    'preset.week_prev': 'Previous week',
    'preset.month_prev': 'Previous month',
    'updated.just': 'Updated just now',
    'updated.at': 'Updated {time}',
    'error.retry': 'Retry',
    'error.no_conn': 'No connection to Google Health',
    'error.setup_required': 'Setup',
    'error.no_data': 'No data',
    'settings.title': 'Dashboard settings',
    'settings.card_visibility': 'Show cards',
    'settings.reset': 'Reset defaults',
    'settings.compact': 'Compact mode',
    'settings.card.vitals': 'Vitals',
    'settings.card.activity': 'Activity',
    'settings.card.heart': 'Heart',
    'settings.card.sleep': 'Sleep',
    'settings.card.body': 'Body',
    'settings.card.exercise': 'Exercise',
    'settings.card.misc': 'Misc',
    'page.today.subtitle': 'Recorded wellness data for the selected date.',
    'page.fitness.subtitle': 'Workouts, duration, distance and source-reported calorie estimates.',
    'page.sleep.subtitle': 'Duration and stage detail without scores, targets or medical interpretation.',
    'page.health.subtitle': 'Vitals and body measurements returned by connected sources; no diagnosis or health scoring.',
    'metric.steps': 'Steps',
    'metric.activity': 'Active energy',
    'metric.sleep': 'Sleep',
    'metric.heart': 'Heart rate',
    'metric.workouts': 'Workouts',
    'metric.duration': 'Duration',
    'metric.distance': 'Distance',
    'metric.energy': 'Energy',
    'metric.asleep': 'Asleep',
    'metric.bedtime': 'Bedtime',
    'metric.wake': 'Wake time',
    'metric.awake': 'Awake',
    'metric.nights': 'Nights',
    'metric.resting_hr': 'Resting HR',
    'metric.hrv': 'HRV',
    'metric.spo2': 'SpO₂',
    'metric.weight': 'Weight',
    'chart.steps': 'Steps trend',
    'chart.sleep_duration': 'Duration by night',
    'chart.sleep_stages': 'Latest sleep stages',
    'chart.vitals_detail': 'Metric detail',
    'details.daily': 'Daily details',
    'details.range': 'Range details',
    'chart.sleep_session': 'Latest sleep session',
    'chart.steps_trend': 'Steps',
    'chart.trend': 'Trend',
    'chart.data_table': 'Data table',
    'chart.exact_units': 'Values are shown exactly in the units returned by the source',
    'details.vitals': 'Vitals recap',
    'stage.deep': 'Deep',
    'stage.light': 'Light',
    'stage.rem': 'REM',
    'stage.awake': 'Awake',
    'stage.out_of_bed': 'Out of bed',
    'stage.unknown': 'Unknown',
    'range.day': 'Day',
    'range.week': 'Week',
    'range.month': 'Month',
    'range.7days': '7 days',
    'unit.steps': 'steps',
    'chart.hover_point': 'Hover or focus a point for the exact value.',
    'chart.hover_steps': 'Hover or focus a point for exact steps.',
    'chart.hover_stage': 'Hover or focus a stage for its exact time and duration.',
    'chart.sleep_note': 'Deep, light, REM, awake, out-of-bed and unknown stages are labeled in the chart legend.',
    'greeting.morning': 'Good morning',
    'greeting.afternoon': 'Good afternoon',
    'greeting.evening': 'Good evening',
    'greeting.day': 'Good day',
    'chart.no_data': 'No {metric} data.',
  },
  ru: {
    'nav.today': 'Сегодня',
    'nav.fitness': 'Фитнес',
    'nav.sleep': 'Сон',
    'nav.health': 'Здоровье',
    'nav.settings': 'Настройки',
    'nav.overview': 'Обзор',
    'nav.trends': 'Тренды',
    'nav.zones': 'Зоны пульса',
    'nav.raw': 'RAW',
    'top.refresh': 'Обновить данные',
    'top.refreshing': 'Обновление…',
    'top.auto': 'авто {sec}с',
    'top.auto.off': 'авто выкл',
    'top.live': 'LIVE',
    'top.entry': 'Запись',
    'conn.no': 'нет соединения с Google Health',
    'preset.today': 'Сегодня',
    'preset.yesterday': 'Вчера',
    'preset.last7': 'Последние 7 дней',
    'preset.last30': 'Последние 30 дней',
    'preset.last90': 'Последние 90 дней',
    'preset.week_prev': 'Предыдущая неделя',
    'preset.month_prev': 'Предыдущий месяц',
    'updated.just': 'Обновлено только что',
    'updated.at': 'Обновлено {time}',
    'error.retry': 'Повторить',
    'error.no_conn': 'Нет соединения с Google Health',
    'error.setup_required': 'Настройка',
    'error.no_data': 'Нет данных',
    'settings.title': 'Настройки дашборда',
    'settings.card_visibility': 'Показывать карточки',
    'settings.reset': 'Сбросить по умолчанию',
    'settings.compact': 'Компактный режим',
    'settings.card.vitals': 'Показатели',
    'settings.card.activity': 'Активность',
    'settings.card.heart': 'Сердце',
    'settings.card.sleep': 'Сон',
    'settings.card.body': 'Тело',
    'settings.card.exercise': 'Тренировки',
    'settings.card.misc': 'Разное',
    'page.today.subtitle': 'Записанные данные за выбранную дату.',
    'page.fitness.subtitle': 'Тренировки, длительность, дистанция и оценка калорий от источника.',
    'page.sleep.subtitle': 'Длительность и стадии без оценок, целей или медицинской интерпретации.',
    'page.health.subtitle': 'Показатели от подключённых источников; без диагнозов и оценки здоровья.',
    'metric.steps': 'Шаги',
    'metric.activity': 'Активная энергия',
    'metric.sleep': 'Сон',
    'metric.heart': 'Пульс',
    'metric.workouts': 'Тренировки',
    'metric.duration': 'Длительность',
    'metric.distance': 'Дистанция',
    'metric.energy': 'Энергия',
    'metric.asleep': 'Сон',
    'metric.bedtime': 'Отбой',
    'metric.wake': 'Подъём',
    'metric.awake': 'Бодрствование',
    'metric.nights': 'Ночи',
    'metric.resting_hr': 'Пульс покоя',
    'metric.hrv': 'ВСР',
    'metric.spo2': 'SpO₂',
    'metric.weight': 'Вес',
    'chart.steps': 'Тренд шагов',
    'chart.sleep_duration': 'Длительность по ночам',
    'chart.sleep_stages': 'Стадии последней ночи',
    'chart.vitals_detail': 'Детали показателя',
    'details.daily': 'Детали дня',
    'details.range': 'Детали диапазона',
    'chart.sleep_session': 'Последняя ночь сна',
    'chart.steps_trend': 'Шаги',
    'chart.trend': 'Тренд',
    'chart.data_table': 'Таблица данных',
    'chart.exact_units': 'Значения показаны точно в единицах, возвращённых источником',
    'details.vitals': 'Сводка показателей',
    'stage.deep': 'Глубокий',
    'stage.light': 'Лёгкий',
    'stage.rem': 'БДГ',
    'stage.awake': 'Бодрствование',
    'stage.out_of_bed': 'Вне кровати',
    'stage.unknown': 'Неизвестно',
    'range.day': 'День',
    'range.week': 'Неделя',
    'range.month': 'Месяц',
    'range.7days': '7 дней',
    'unit.steps': 'шаги',
    'chart.hover_point': 'Наведите указатель или сфокусируйтесь на точке для точного значения.',
    'chart.hover_steps': 'Наведите указатель или сфокусируйтесь на точке для точного числа шагов.',
    'chart.hover_stage': 'Наведите указатель или сфокусируйтесь на стадии для точного времени и длительности.',
    'chart.sleep_note': 'Глубокий, лёгкий, БДГ, бодрствование, вне кровати и неизвестные стадии подписаны в легенде графика.',
    'greeting.morning': 'Доброе утро',
    'greeting.afternoon': 'Добрый день',
    'greeting.evening': 'Добрый вечер',
    'greeting.day': 'Добрый день',
    'chart.no_data': 'Нет данных {metric}.',
  },
};

export const LOCALES: Locale[] = ['en', 'ru'];

function normalizeLang(lang?: string): Locale {
  const l = (lang ?? '').toLowerCase();
  if (l.startsWith('ru')) return 'ru';
  return 'en';
}

/** Current locale, preferring the stored preference over the document lang. */
export function currentLocale(stored?: string | null, docLang?: string): Locale {
  if (stored) return normalizeLang(stored);
  return normalizeLang(docLang);
}

/** Simple `{name}` interpolation over a template string. */
export function tPluralize(
  template: string,
  params?: Record<string, string | number>,
): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, k: string) =>
    params[k] !== undefined ? String(params[k]) : `{${k}}`,
  );
}

/** Translate a key for a locale, interpolating `{params}`. */
export function t(
  key: string,
  locale: Locale,
  params?: Record<string, string | number>,
): string {
  const table = DICT[locale];
  const template = table?.[key] ?? DICT.en[key] ?? key;
  return tPluralize(template, params);
}

/** Whether a key exists for a locale (for testing vocab completeness). */
export function hasKey(key: string, locale: Locale): boolean {
  return (DICT[locale]?.[key] ?? DICT.en[key]) !== undefined;
}

/** All keys (for a test that en ↔ ru cover the same set). */
export function keysFor(locale: Locale): string[] {
  return Object.keys(DICT[locale]);
}
