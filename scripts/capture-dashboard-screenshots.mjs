#!/usr/bin/env node
/**
 * Capture README dashboard screenshots with deterministic synthetic data.
 *
 * The script does not touch Google credentials or the Google Health API. It
 * intercepts only same-origin `/api/*` requests through the Chrome DevTools
 * Protocol and returns deterministic fixtures in the dashboard API's already
 * normalized response shapes. Static assets and application JavaScript still
 * come from the real production build.
 *
 * Usage:
 *   node scripts/capture-dashboard-screenshots.mjs
 *
 * Optional environment:
 *   DASHBOARD_URL=http://127.0.0.1:4321  running production dashboard
 *   CHROME_CDP=http://127.0.0.1:29229    Chrome DevTools endpoint
 *   SCREENSHOT_DIR=docs/assets           output directory
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const dashboardUrl = process.env.DASHBOARD_URL ?? 'http://127.0.0.1:4321';
const cdpUrl = process.env.CHROME_CDP ?? 'http://127.0.0.1:29229';
const outDir = process.env.SCREENSHOT_DIR ?? 'docs/assets';

function hashString(input) {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function parseDay(day) {
  return new Date(`${day}T00:00:00Z`);
}

function addDays(day, delta) {
  const d = parseDay(day);
  d.setUTCDate(d.getUTCDate() + delta);
  return isoDate(d);
}

function today() {
  return isoDate(new Date());
}

function dateRange(endDay, count) {
  const days = Math.max(1, Number(count) || 1);
  return Array.from({ length: days }, (_, i) => addDays(endDay, i - days + 1));
}

function rangeStart(endDay, count) {
  return addDays(endDay, -(Math.max(1, Number(count) || 1) - 1));
}

function utcIso(day, hour, minute = 0) {
  return `${day}T${pad2(hour)}:${pad2(minute)}:00Z`;
}

function round(value, digits = 0) {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function seriesPoint(type, day, index) {
  const rnd = mulberry32(hashString(`${type}:${day}`));
  const a = rnd();
  const b = rnd();
  const c = rnd();
  switch (type) {
    case 'steps': {
      const wave = index % 7 === 5 || index % 7 === 6 ? 1700 : 0;
      return { date: day, sum: Math.round(7600 + wave + a * 4300), min: 0, max: 0 };
    }
    case 'active-energy-burned':
      return { date: day, sum: round(410 + a * 360, 1) };
    case 'weight':
      return { date: day, avg: round(79200 - index * 32 + (a - 0.5) * 260, 0) };
    case 'daily-heart-rate-variability':
      return { date: day, avg: round(47 + index * 0.12 + a * 13, 1) };
    case 'daily-resting-heart-rate':
      return { date: day, avg: round(54 + a * 5 - index * 0.03, 1) };
    case 'daily-oxygen-saturation':
      return { date: day, avg: round(96.2 + a * 1.9, 1) };
    case 'daily-respiratory-rate':
      return { date: day, avg: round(14.2 + a * 1.5, 1) };
    case 'heart-rate':
      return { date: day, avg: round(61 + a * 9, 1), min: Math.round(47 + b * 5), max: Math.round(132 + c * 42) };
    case 'time-in-heart-rate-zone':
      return {
        date: day,
        zones: {
          LIGHT: Math.round(70 + a * 55),
          MODERATE: Math.round(18 + b * 30),
          VIGOROUS: Math.round(4 + c * 16),
          PEAK: Math.round(c * 5),
        },
      };
    case 'calories-in-heart-rate-zone':
      return {
        date: day,
        zones: {
          LIGHT: round(240 + a * 210, 1),
          MODERATE: round(95 + b * 125, 1),
          VIGOROUS: round(30 + c * 80, 1),
          PEAK: round(c * 28, 1),
        },
      };
    case 'active-zone-minutes': {
      const fat = Math.round(18 + a * 30);
      const cardio = Math.round(5 + b * 18);
      const peak = Math.round(c * 5);
      return { date: day, zones: { FAT_BURN: fat, CARDIO: cardio, PEAK: peak }, sum: fat + cardio + peak };
    }
    default:
      return { date: day, avg: round(50 + a * 20, 1) };
  }
}

function sleepSessions(endDay, count) {
  return dateRange(endDay, count).map((day, index) => {
    const rnd = mulberry32(hashString(`sleep:${day}`));
    const asleep = Math.round(392 + rnd() * 88);
    const inPeriod = asleep + Math.round(18 + rnd() * 28);
    const bedMinute = 21 * 60 + 35 + Math.round(rnd() * 105);
    const bedHour = Math.floor(bedMinute / 60);
    const bedMin = bedMinute % 60;
    const previous = addDays(day, -1);
    const start = utcIso(previous, bedHour, bedMin);
    const endHour = Math.min(9, Math.floor((bedMinute + inPeriod) / 60) - 24);
    const endMinute = (bedMinute + inPeriod) % 60;
    const end = utcIso(day, endHour, endMinute);
    const deep = Math.round(asleep * (0.16 + rnd() * 0.05));
    const rem = Math.round(asleep * (0.20 + rnd() * 0.05));
    const awake = Math.max(8, inPeriod - asleep);
    const light = Math.max(0, asleep - deep - rem);
    return {
      date: day,
      start,
      end,
      startUtcOffset: 'PT0S',
      endUtcOffset: 'PT0S',
      bedTime: `${pad2(bedHour)}:${pad2(bedMin)}`,
      bedHours: bedHour + bedMin / 60,
      seconds: inPeriod * 60,
      type: 'sleep',
      asleepMinutes: asleep,
      awakeMinutes: awake,
      minutesAfterWakeUp: Math.round(4 + rnd() * 8),
      minutesInSleepPeriod: inPeriod,
      minutesToFallAsleep: Math.round(7 + rnd() * 14),
      stagesSummary: [
        { type: 'DEEP', minutes: String(deep), count: String(4 + (index % 3)) },
        { type: 'LIGHT', minutes: String(light), count: String(9 + (index % 5)) },
        { type: 'REM', minutes: String(rem), count: String(4 + (index % 4)) },
        { type: 'AWAKE', minutes: String(awake), count: String(2 + (index % 3)) },
      ],
      hasStages: true,
      stages: [
        { startTime: start, endTime: utcIso(previous, Math.min(23, bedHour + 1), bedMin), type: 'LIGHT' },
        { startTime: utcIso(previous, Math.min(23, bedHour + 1), bedMin), endTime: utcIso(day, 1, bedMin), type: 'DEEP' },
        { startTime: utcIso(day, 1, bedMin), endTime: utcIso(day, 3, bedMin), type: 'REM' },
        { startTime: utcIso(day, 3, bedMin), endTime: end, type: 'LIGHT' },
      ],
      metadata: null,
    };
  });
}

function exerciseSessions(endDay, count) {
  const types = [
    ['RUNNING', 'Morning run', 5.8, 318, 5.35],
    ['WALKING', 'Evening walk', 4.2, 132, 11.8],
    ['BIKING', 'Cycling', 18.4, 410, 0],
    ['RUNNING', 'Intervals', 6.4, 386, 4.95],
  ];
  return dateRange(endDay, count)
    .filter((_, index) => index % 3 !== 2)
    .map((day, index) => {
      const spec = types[index % types.length];
      const rnd = mulberry32(hashString(`exercise:${day}`));
      const km = round(spec[2] * (0.88 + rnd() * 0.25), 2);
      const seconds = Math.round(spec[3] * 60 * (0.9 + rnd() * 0.2));
      const hour = spec[0] === 'WALKING' ? 18 : 7;
      const start = utcIso(day, hour, Math.round(rnd() * 35));
      const endDateObj = new Date(Date.parse(start) + seconds * 1000);
      return {
        date: day,
        start,
        end: endDateObj.toISOString(),
        startUtcOffset: 'PT0S',
        endUtcOffset: 'PT0S',
        seconds,
        activeDuration: `${seconds}s`,
        type: spec[0],
        name: spec[1],
        metrics: {
          caloriesKcal: round(spec[3] * (0.9 + rnd() * 0.2), 1),
          distanceMillimeters: Math.round(km * 1_000_000),
          steps: String(Math.round(km * 1320)),
          averagePaceSecondsPerMeter: spec[4] ? round((spec[4] * 60) / 1000, 3) : undefined,
          averageHeartRateBeatsPerMinute: String(Math.round(126 + rnd() * 30)),
          activeZoneMinutes: String(Math.round(seconds / 90)),
          heartRateZoneDurations: {
            lightTime: `${Math.round(seconds * 0.25)}s`,
            moderateTime: `${Math.round(seconds * 0.42)}s`,
            vigorousTime: `${Math.round(seconds * 0.25)}s`,
            peakTime: `${Math.round(seconds * 0.08)}s`,
          },
        },
        metadata: null,
        dataSource: { type: 'watch' },
      };
    });
}

const UX_VITAL_TYPES = new Set(['daily-resting-heart-rate', 'daily-heart-rate-variability', 'daily-oxygen-saturation', 'weight']);

function uxScenarioPoints(type, days, scenario) {
  if (!UX_VITAL_TYPES.has(type)) return null;
  if (scenario === 'empty') return [];
  if (scenario === 'conflict') {
    return days.flatMap((day, index) => index === days.length - 1
      ? [{ date: day, avg: 70 }, { date: day, avg: 90 }]
      : [{ date: day, avg: null }]);
  }
  if (scenario === 'zero-missing') {
    return days.map((day, index) => {
      if (index % 4 === 0) return { date: day, avg: 0 };
      if (index % 4 === 2) return seriesPoint(type, day, index);
      return { date: day, avg: null };
    });
  }
  if (scenario === 'one-point') {
    return days.map((day, index) => index === days.length - 1 ? seriesPoint(type, day, index) : { date: day, avg: null });
  }
  if (scenario === 'sparse-multi') {
    return days.map((day, index) => {
      if (index % 9 === 0 || index % 9 === 1 || index % 9 === 5 || index % 9 === 6) return seriesPoint(type, day, index);
      return { date: day, avg: null };
    });
  }
  return null;
}

function provSource(name) {
  return { name, displayName: name };
}

function provFields(recordName, sourceName, updateTime) {
  return {
    recordName,
    dataSource: provSource(sourceName),
    createTime: updateTime,
    updateTime,
  };
}

function provenanceStepsPoints(days) {
  const sourceA = provSource('watch-a');
  const sourceB = provSource('watch-b');
  return [
    { date: days[0], sum: 600, recordName: 'steps-base', dataSource: sourceA, updateTime: `${days[0]}T08:00:00Z` },
    { date: days[1], sum: 700, recordName: 'steps-revised', dataSource: sourceA, updateTime: `${days[1]}T08:00:00Z` },
    { date: days[1], sum: 900, recordName: 'steps-revised', dataSource: sourceA, updateTime: `${days[1]}T09:00:00Z` },
    { date: days[2], sum: 800, recordName: 'steps-agree-a', dataSource: sourceA, updateTime: `${days[2]}T09:00:00Z` },
    { date: days[2], sum: 800, recordName: 'steps-agree-b', dataSource: sourceB, updateTime: `${days[2]}T09:00:00Z` },
    { date: days[3], sum: 0, recordName: 'steps-zero', dataSource: sourceA, updateTime: `${days[3]}T09:00:00Z` },
    { date: days[4], sum: 500, recordName: 'steps-bad-provenance', dataSource: 42, updateTime: `${days[4]}T09:00:00Z` },
    { date: days[6], sum: 700, start: `${days[6]}T08:00:00Z`, end: `${days[6]}T12:00:00Z`, recordName: 'steps-conflict-a', dataSource: sourceA, updateTime: `${days[6]}T09:00:00Z` },
    { date: days[6], sum: 900, start: `${days[6]}T10:00:00Z`, end: `${days[6]}T14:00:00Z`, recordName: 'steps-conflict-b', dataSource: sourceB, updateTime: `${days[6]}T09:00:00Z` },
  ];
}

function provenanceVitalPoints(type, days) {
  const unitValue = type === 'weight' ? 78000 : type === 'daily-oxygen-saturation' ? 97 : type === 'daily-heart-rate-variability' ? 58 : 62;
  return provenanceStepsPoints(days).map((point) => ({
    ...point,
    avg: point.sum === 0 ? 0 : unitValue + Math.round((point.sum - 700) / 100),
    sum: undefined,
    recordName: String(point.recordName).replace('steps', type),
  }));
}

function provenanceSleepSessions(days) {
  const latest = days[6];
  const previous = days[5];
  const boundary = days[3];
  const unknown = days[0];
  const nightStart = (day, hour = 23, minute = 0) => utcIso(addDays(day, -1), hour, minute);
  const base = {
    type: 'sleep',
    startUtcOffset: '0s',
    endUtcOffset: '0s',
    stages: null,
    stagesSummary: null,
    metadata: null,
  };
  return [
    {
      ...base,
      date: latest,
      start: nightStart(latest, 23, 0),
      end: utcIso(latest, 7, 0),
      seconds: 8 * 3600,
      asleepMinutes: 420,
      awakeMinutes: 24,
      minutesInSleepPeriod: 480,
      ...provFields('sleep-overlap-a', 'watch-a', `${latest}T08:00:00Z`),
    },
    {
      ...base,
      date: latest,
      start: nightStart(latest, 23, 30),
      end: utcIso(latest, 6, 45),
      seconds: 7.25 * 3600,
      asleepMinutes: 390,
      awakeMinutes: 18,
      minutesInSleepPeriod: 435,
      ...provFields('sleep-overlap-b', 'watch-b', `${latest}T08:00:00Z`),
    },
    {
      ...base,
      date: previous,
      start: nightStart(previous, 23, 0),
      end: utcIso(previous, 7, 0),
      seconds: 8 * 3600,
      asleepMinutes: 400,
      awakeMinutes: 20,
      minutesInSleepPeriod: 480,
      ...provFields('sleep-revised', 'watch-a', `${previous}T08:00:00Z`),
    },
    {
      ...base,
      date: previous,
      start: nightStart(previous, 23, 0),
      end: utcIso(previous, 7, 0),
      seconds: 8 * 3600,
      asleepMinutes: 420,
      awakeMinutes: 20,
      minutesInSleepPeriod: 480,
      ...provFields('sleep-revised', 'watch-a', `${previous}T09:00:00Z`),
    },
    {
      ...base,
      date: previous,
      start: utcIso(previous, 12, 0),
      end: utcIso(previous, 12, 30),
      seconds: 1800,
      asleepMinutes: 30,
      awakeMinutes: 0,
      minutesInSleepPeriod: 30,
      ...provFields('sleep-nap-a', 'watch-a', `${previous}T13:00:00Z`),
    },
    {
      ...base,
      date: addDays(boundary, -1),
      start: utcIso(addDays(boundary, -1), 22, 30),
      end: utcIso(boundary, 6, 30),
      startUtcOffset: '3600s',
      endUtcOffset: '7200s',
      seconds: 8 * 3600,
      asleepMinutes: 410,
      awakeMinutes: 22,
      minutesInSleepPeriod: 480,
      ...provFields('sleep-boundary', 'watch-a', `${boundary}T09:00:00Z`),
    },
    {
      ...base,
      date: unknown,
      start: nightStart(unknown, 23, 0),
      end: utcIso(unknown, 7, 0),
      endUtcOffset: null,
      asleepMinutes: 400,
      ...provFields('sleep-tz-missing', 'watch-a', `${unknown}T08:00:00Z`),
    },
    {
      ...base,
      date: unknown,
      start: nightStart(unknown, 23, 15),
      end: utcIso(unknown, 7, 15),
      endUtcOffset: 'bad',
      asleepMinutes: 390,
      ...provFields('sleep-tz-bad', 'watch-b', `${unknown}T08:00:00Z`),
    },
  ];
}

function provenanceExerciseSessions(days) {
  const latest = days[6];
  const baseMetrics = {
    caloriesKcal: 100,
    distanceMillimeters: 1000000,
    steps: '1200',
  };
  return [
    {
      date: latest,
      start: utcIso(latest, 7, 0),
      end: utcIso(latest, 7, 30),
      startUtcOffset: '0s',
      endUtcOffset: '0s',
      seconds: 1800,
      activeDuration: '1800s',
      type: 'RUNNING',
      name: 'Revised run',
      metrics: baseMetrics,
      metadata: null,
      ...provFields('exercise-revised', 'watch-a', `${latest}T08:00:00Z`),
    },
    {
      date: latest,
      start: utcIso(latest, 7, 0),
      end: utcIso(latest, 7, 40),
      startUtcOffset: '0s',
      endUtcOffset: '0s',
      seconds: 2400,
      activeDuration: '2400s',
      type: 'RUNNING',
      name: 'Revised run',
      metrics: { ...baseMetrics, caloriesKcal: 140, distanceMillimeters: 1400000 },
      metadata: null,
      ...provFields('exercise-revised', 'watch-a', `${latest}T09:00:00Z`),
    },
    {
      date: latest,
      start: utcIso(latest, 18, 0),
      end: utcIso(latest, 18, 20),
      startUtcOffset: '0s',
      endUtcOffset: '0s',
      seconds: 1200,
      activeDuration: '1200s',
      type: 'WALKING',
      name: 'Evening walk',
      metrics: { caloriesKcal: 60, distanceMillimeters: 1200000, steps: '1500' },
      metadata: null,
      ...provFields('exercise-walk', 'phone-a', `${latest}T19:00:00Z`),
    },
  ];
}

function historyResponse(url, scenario = 'normal') {
  const type = url.searchParams.get('type') ?? '';
  const endDay = url.searchParams.get('endDate') ?? url.searchParams.get('date') ?? today();
  const explicitStart = url.searchParams.get('startDate') ?? url.searchParams.get('start');
  const count = explicitStart
    ? Math.round((parseDay(endDay) - parseDay(explicitStart)) / 86_400_000) + 1
    : Number(url.searchParams.get('days') ?? Number(url.searchParams.get('weeks') ?? 4) * (url.searchParams.has('weeks') ? 7 : 1)) || 30;
  const days = dateRange(endDay, count);
  const startDay = explicitStart ?? rangeStart(endDay, count);
  if (scenario === 'provenance') {
    if (type === 'sleep') return { type, days: days.length, startDate: startDay, endDate: endDay, sessions: provenanceSleepSessions(days) };
    if (type === 'exercise') return { type, days: days.length, startDate: startDay, endDate: endDay, sessions: provenanceExerciseSessions(days) };
    if (type === 'steps') return { type, days: days.length, startDate: startDay, endDate: endDay, points: provenanceStepsPoints(days) };
    if (UX_VITAL_TYPES.has(type)) return { type, days: days.length, startDate: startDay, endDate: endDay, points: provenanceVitalPoints(type, days) };
  }
  if (type === 'sleep') {
    let sessions = sleepSessions(endDay, count);
    if (scenario === 'normalization') {
      sessions = sessions.filter((_, index) => index % 3 === 0);
      const latest = sessions[sessions.length - 1];
      if (latest?.stages?.[0]?.startTime && latest.stages[0].endTime) {
        const firstStart = Date.parse(latest.stages[0].startTime);
        const isoAfter = (minutes) => new Date(firstStart + minutes * 60000).toISOString();
        latest.stages = [
          { ...latest.stages[0], endTime: isoAfter(15) },
          { startTime: isoAfter(15), endTime: isoAfter(25), type: 'OUT_OF_BED' },
          { startTime: isoAfter(25), endTime: isoAfter(40), type: 'UNKNOWN' },
          ...latest.stages.slice(1),
        ];
      }
      if (sessions[0]) {
        const multiDate = sessions[0].date;
        sessions.push({
          ...sessions[0],
          start: utcIso(multiDate, 12, 0),
          end: utcIso(multiDate, 13, 30),
          seconds: 5400,
          asleepMinutes: 90,
          minutesInSleepPeriod: 90,
          stages: null,
          stagesSummary: null,
          summary: { ...sessions[0].summary, minutesAsleep: '90' },
        });
        sessions.push({
          ...sessions[0],
          start: utcIso(multiDate, 14, 0),
          end: utcIso(multiDate, 15, 0),
          seconds: 3600,
          asleepMinutes: null,
          minutesInSleepPeriod: null,
          stages: null,
          stagesSummary: null,
          summary: null,
        });
      }
      const invalidDay = days.find((day) => !sessions.some((session) => session.date === day));
      if (invalidDay) sessions.push({ date: invalidDay, start: null, end: null, seconds: null, asleepMinutes: -1, summary: null, stages: null });
      const outsideDate = addDays(endDay, 3);
      sessions.push({
        date: outsideDate,
        start: utcIso(addDays(outsideDate, -1), 23, 0),
        end: utcIso(outsideDate, 8, 0),
        seconds: null,
        asleepMinutes: -1,
        summary: null,
        stages: null,
      });
      sessions.push(null);
    }
    return { type, days: days.length, startDate: startDay, endDate: endDay, sessions };
  }
  if (type === 'exercise') {
    let sessions = exerciseSessions(endDay, count);
    if (scenario === 'normalization') {
      sessions = sessions.filter((_, index) => index % 2 === 0);
      if (sessions[0]) sessions[0] = { ...sessions[0], activeDuration: 'PT20M' };
      if (sessions[1]) sessions[1] = { ...sessions[1], activeDuration: 'bad-duration' };
      const missingDay = days.find((day) => !sessions.some((session) => session.date === day));
      if (missingDay) sessions.push({ date: missingDay, start: null, end: null, seconds: null, activeDuration: null, type: 'WALKING', name: 'Unknown duration walk', metrics: null });
      sessions.push(null);
    }
    return { type, days: days.length, startDate: startDay, endDate: endDay, sessions };
  }
  if (scenario === 'normalization' && type === 'steps') {
    const points = days
      .map((day, index) => ({ day, index }))
      .filter(({ index }) => index % 3 === 0)
      .map(({ day, index }) => {
        const sum = 1000 + index * 137;
        return { date: day, sum, avg: Math.round(sum / 10), min: sum - 100, max: sum + 100 };
      });
    if (days[1]) points.push({ date: days[1], sum: 'bad' });
    if (points[0]) points.push({ ...points[0] });
    return { type, days: days.length, startDate: startDay, endDate: endDay, points };
  }
  return {
    type,
    days: days.length,
    startDate: startDay,
    endDate: endDay,
    points: uxScenarioPoints(type, days, scenario) ?? days.map((day, index) => seriesPoint(type, day, index)),
  };
}

function intradayResponse(url) {
  const type = url.searchParams.get('type') ?? 'heart-rate';
  const day = url.searchParams.get('date') ?? today();
  const windowSize = Number((url.searchParams.get('window') ?? '3600s').replace(/s$/, '')) || 3600;
  const count = Math.max(1, Math.min(1440, Math.round(86_400 / windowSize)));
  const points = [];
  for (let i = 0; i < count; i++) {
    const minute = i * (windowSize / 60);
    const hour = minute / 60;
    const rnd = mulberry32(hashString(`${type}:${day}:${i}`));
    let value;
    if (type === 'heart-rate') {
      const circadian = hour < 6 ? 51 : hour < 8 ? 61 : hour < 18 ? 68 : hour < 22 ? 63 : 55;
      const exerciseBump = (hour >= 7 && hour < 8) || (hour >= 18 && hour < 19) ? 24 : 0;
      value = circadian + exerciseBump + (rnd() - 0.5) * 8;
    } else if (type === 'core-body-temperature') {
      value = 36.35 + Math.sin(((hour - 15) / 24) * Math.PI * 2) * 0.25 + (rnd() - 0.5) * 0.05;
    } else {
      value = 50 + rnd() * 20;
    }
    const time = new Date(Date.parse(`${day}T00:00:00Z`) + i * windowSize * 1000).toISOString();
    if (type === 'activity-level') {
      points.push({
        time,
        rollupBy: { SEDENTARY: Math.round(285 + rnd() * 90), WALKING: Math.round(65 + rnd() * 45), RUNNING: Math.round(18 + rnd() * 24) },
      });
    } else {
      points.push({ time, avg: round(value, type === 'core-body-temperature' ? 2 : 1), min: round(value - 4, 1), max: round(value + 7, 1) });
    }
  }
  return { type, date: day, window: `${windowSize}s`, points };
}

function hrvSamples(endDay, count) {
  const points = [];
  for (const day of dateRange(endDay, count)) {
    for (const [hour, minute, base] of [[0, 20, 66], [2, 40, 70], [4, 30, 68], [6, 10, 61], [12, 20, 50], [18, 15, 47]]) {
      const rnd = mulberry32(hashString(`hrv-sample:${day}:${hour}:${minute}`));
      points.push({ time: utcIso(day, hour, minute), value: round(base + (rnd() - 0.5) * 10, 1) });
    }
  }
  return points;
}

function summaryResponse(day) {
  const steps = seriesPoint('steps', day, 3).sum;
  const sleep = sleepSessions(day, 1)[0];
  const exercise = exerciseSessions(day, 3).at(-1);
  const zones = seriesPoint('time-in-heart-rate-zone', day, 3).zones;
  return {
    date: day,
    steps: { countSum: String(steps) },
    heart_rate: { beatsPerMinuteAvg: 67.4, beatsPerMinuteMax: 168, beatsPerMinuteMin: 47 },
    resting_heart_rate: { beatsPerMinute: '54' },
    heart_rate_variability: { averageHeartRateVariabilityMilliseconds: 58.4 },
    oxygen_saturation: { percentageAvg: 97.1 },
    respiratory_rate: { breathsPerMinuteAvg: 15.2 },
    core_body_temperature: { celsiusAvg: 36.55 },
    active_calories: { kcalSum: 642.8 },
    total_calories: { kcalSum: 2384.1 },
    distance: { millimetersSum: String(Math.round(steps * 780)) },
    active_minutes: {
      activeMinutesRollupByActivityLevel: [
        { activityLevel: 'SEDENTARY', activeMinutesSum: '318' },
        { activityLevel: 'WALKING', activeMinutesSum: '82' },
        { activityLevel: 'RUNNING', activeMinutesSum: '34' },
      ],
    },
    active_zone_minutes: { sumInFatBurnHeartZone: '38', sumInCardioHeartZone: '17', sumInPeakHeartZone: '3' },
    time_in_heart_rate_zone: {
      timeInHeartRateZones: Object.entries(zones).map(([heartRateZone, minutes]) => ({ heartRateZone, duration: `${minutes * 60}s` })),
    },
    floors: { countSum: '11' },
    sleep: [sleep],
    exercise: exercise ? [{ ...exercise, id: `a${hashString(`exercise:${day}`).toString(16)}`, duration: `${exercise.seconds}s` }] : [],
    weight_rollup: { weightGramsAvg: 78140 },
    body_fat: { percentageAvg: 18.4 },
    blood_glucose: { mmolPerLAvg: 5.1 },
    sedentary_period: { durationSum: '21420s' },
    hydration_log: { amountConsumed: { millilitersSum: 1750, userProvidedUnitLast: 'MILLILITER' } },
    nutrition_log: { energy: { kcalSum: 2148.6, userProvidedUnitLast: 'KILOCALORIE' }, totalCarbohydrate: { gramsSum: 221.4 }, totalFat: { gramsSum: 74.2 } },
    activity_levels: [
      { activityLevel: 'LIGHT', activeMinutesSum: '342' },
      { activityLevel: 'MODERATE', activeMinutesSum: '68' },
      { activityLevel: 'VIGOROUS', activeMinutesSum: '24' },
    ],
    daily_heart_rate_zones: {
      heartRateZones: [
        { heartRateZoneType: 'LIGHT', minBeatsPerMinute: 95, maxBeatsPerMinute: 114 },
        { heartRateZoneType: 'MODERATE', minBeatsPerMinute: 115, maxBeatsPerMinute: 133 },
        { heartRateZoneType: 'VIGOROUS', minBeatsPerMinute: 134, maxBeatsPerMinute: 152 },
        { heartRateZoneType: 'PEAK', minBeatsPerMinute: 153, maxBeatsPerMinute: 220 },
      ],
    },
  };
}

function listResponse(url) {
  const type = url.searchParams.get('type') ?? '';
  const day = url.searchParams.get('endDate') ?? url.searchParams.get('date') ?? today();
  const make = (id, body) => ({ name: `users/me/dataTypes/${type}/dataPoints/${id}`, dataType: type, ...body });
  if (type === 'hydration-log') {
    return { dataPoints: [8, 11, 14, 17, 20].map((h, i) => make(`water-${day}-${i}`, { interval: { startTime: utcIso(day, h, 12 + i * 3) }, hydrationLog: { amountConsumed: { milliliters: 250, userProvidedUnit: 'MILLILITER' } } })) };
  }
  if (type === 'nutrition-log') {
    const meals = [[8, 'BREAKFAST'], [13, 'LUNCH'], [19, 'DINNER']];
    return { dataPoints: meals.map(([h, meal], i) => make(`meal-${day}-${i}`, { interval: { startTime: utcIso(day, h, 20) }, nutritionLog: { mealType: meal, foodDisplayName: ['Greek yogurt', 'Chicken bowl', 'Salmon, rice, greens'][i] } })) };
  }
  if (type === 'electrocardiogram') {
    return { dataPoints: [make(`ecg-${day}-0`, { interval: { startTime: utcIso(day, 9, 42) }, electrocardiogram: { classification: 'SINUS_RHYTHM' } })] };
  }
  if (type === 'irregular-rhythm-notification') return { dataPoints: [] };
  if (type === 'food') {
    return {
      dataPoints: [
        make('a91f03c', { food: { displayName: 'Greek yogurt', brand: 'Protein' } }),
        make('a91f04d', { food: { displayName: 'Chicken bowl', brand: 'Homemade' } }),
        make('a91f05e', { food: { displayName: 'Salmon, rice, greens', brand: 'Homemade' } }),
      ],
    };
  }
  if (type === 'sleep') {
    const s = sleepSessions(day, 1)[0];
    return { dataPoints: [make(`a${hashString(`sleep:${day}`).toString(16)}`, { sleep: { interval: { startTime: s.start, endTime: s.end }, type: 'sleep', summary: s.stagesSummary ? { minutesAsleep: String(s.asleepMinutes), minutesInSleepPeriod: String(s.minutesInSleepPeriod), stagesSummary: s.stagesSummary } : null } })] };
  }
  if (type === 'steps' || type === 'weight' || type === 'heart-rate') {
    const value = type === 'weight' ? { weight: { weightGrams: 78140, sampleTime: { physicalTime: utcIso(day, 7, 15) } } }
      : type === 'heart-rate' ? { heartRate: { beatsPerMinute: 64, sampleTime: { physicalTime: utcIso(day, 12, 5) } } }
      : { steps: { count: 10320, interval: { startTime: utcIso(day, 0, 0), endTime: utcIso(day, 23, 59) } } };
    if (type === 'steps') {
      return {
        dataPoints: dateRange(day, 5).map((d, index) => {
          const point = seriesPoint('steps', d, index + 1);
          return make(`a${hashString(`${d}:steps`).toString(16)}`, {
            steps: {
              count: point.sum,
              interval: { startTime: utcIso(d, 0, 0), endTime: utcIso(d, 23, 59) },
            },
          });
        }),
      };
    }
    return { dataPoints: [make(`a${hashString(`${type}:${day}`).toString(16)}`, value)] };
  }
  return { dataPoints: [make(`a${hashString(`${type}:${day}:generic`).toString(16)}`, { interval: { startTime: utcIso(day, 8, 0), endTime: utcIso(day, 9, 0) } })] };
}

function compareResponse() {
  return {
    period1: { avg_daily_steps: 10320, avg_daily_active_calories: 548.2 },
    period2: { avg_daily_steps: 11874, avg_daily_active_calories: 622.5 },
    deltas: {
      avg_daily_steps: { diff: 1554, pct: '15.1%' },
      avg_daily_active_calories: { diff: 74.3, pct: '13.6%' },
    },
  };
}

function readinessResponse() {
  return {
    hrv: { count: 14, avg: 58.2, min: 45.8, max: 70.3 },
    restingHr: { count: 14, avg: 54.1, min: 52, max: 57 },
    readiness: 'HIGH — recovery looks good',
  };
}

function headerValue(headers, name) {
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers ?? {})) {
    if (key.toLowerCase() === wanted) return String(value);
  }
  return '';
}

const fixtureCounts = new Map();
function fixtureCount(fixture, key) {
  const id = `${fixture}:${key}`;
  const count = fixtureCounts.get(id) ?? 0;
  fixtureCounts.set(id, count + 1);
  return count;
}

function syntheticHttpFailure(status) {
  return { __status: status, __rawBody: JSON.stringify({ error: `synthetic HTTP ${status}` }) };
}

function malformedJson200() {
  return { __status: 200, __rawBody: '{ malformed-json' };
}

function delayedBody(body, delayMs) {
  return { ...body, __delayMs: delayMs };
}

function mockApi(rawUrl, scenario = 'normal', headers = {}) {

  const url = new URL(rawUrl);
  const pathName = url.pathname;
  const day = url.searchParams.get('endDate') ?? url.searchParams.get('date') ?? today();
  const fixture = headerValue(headers, 'x-fixture-id') || 'default';
  const historyType = url.searchParams.get('type') ?? '';
  if (pathName === '/api/history' && scenario === 'partial-health') {
    if (historyType === 'daily-resting-heart-rate') return syntheticHttpFailure(503);
    if (historyType === 'daily-heart-rate-variability') return malformedJson200();
    if (historyType === 'daily-oxygen-saturation') {
      const days = dateRange(day, Number(url.searchParams.get('days') ?? 7) || 7);
      return { type: historyType, days: days.length, startDate: days[0], endDate: day, points: days.map((date, index) => index === days.length - 1 ? { date, avg: 0 } : { date, avg: null }) };
    }
  }
  if (scenario === 'partial-today') {
    if (pathName === '/api/summary') return { ...syntheticHttpFailure(503), __delayMs: 1200 };
    if (pathName === '/api/devices') return malformedJson200();
  }
  if (scenario === 'partial-fitness') {
    if (pathName === '/api/history' && historyType === 'exercise') return syntheticHttpFailure(503);
    if (pathName === '/api/summary') return syntheticHttpFailure(503);
    if (pathName === '/api/devices') return malformedJson200();
  }
  if (scenario === 'partial-fitness-steps' && pathName === '/api/history' && historyType === 'steps') return { type: historyType };
  if (scenario === 'fitness-retry' && pathName === '/api/history' && historyType === 'exercise') {
    const count = fixtureCount(fixture, 'fitness-exercise');
    if (count === 0) return syntheticHttpFailure(429);
    return { type: historyType, days: Number(url.searchParams.get('days') ?? 7) || 7, startDate: dateRange(day, Number(url.searchParams.get('days') ?? 7) || 7)[0], endDate: day, sessions: [] };
  }
  if (scenario === 'fitness-step-retry' && pathName === '/api/history' && historyType === 'steps') {
    const count = fixtureCount(fixture, 'fitness-step-retry');
    if (count === 0) return { type: historyType };
    const days = dateRange(day, Number(url.searchParams.get('days') ?? 7) || 7);
    return { type: historyType, days: days.length, startDate: days[0], endDate: day, points: days.map((date, index) => index === days.length - 1 ? { date, sum: 0 } : { date, sum: null }) };
  }
  if (scenario === 'fitness-retry' && pathName === '/api/summary') {
    const body = summaryResponse(day);
    return { ...body, steps: { countSum: '0' }, exercise: [] };
  }
  if (scenario === 'fitness-stale-race' && pathName === '/api/history' && historyType === 'steps') {
    const count = fixtureCount(fixture, 'fitness-stale-steps');
    if (count === 0) return { type: historyType };
    const body = historyResponse(url, scenario);
    return count === 1 ? delayedBody(body, 3200) : body;
  }
  if (scenario === 'retry-zero' && pathName === '/api/summary') {
    const count = fixtureCount(fixture, 'summary');
    if (count < 2) return syntheticHttpFailure(503);
    const body = summaryResponse(day);
    return { ...body, steps: { countSum: '0' }, active_calories: { kcalSum: 0 }, distance: { millimetersSum: '0' }, exercise: [], sleep: [] };
  }
  if (scenario === 'retry-health' && pathName === '/api/history' && historyType === 'daily-resting-heart-rate') {
    const count = fixtureCount(fixture, 'resting-hr');
    if (count === 0) return { type: historyType };
    const days = dateRange(day, Number(url.searchParams.get('days') ?? 7) || 7);
    return { type: historyType, days: days.length, startDate: days[0], endDate: day, points: days.map((date, index) => index === days.length - 1 ? { date, avg: 0 } : { date, avg: null }) };
  }
  if (scenario === 'wrong-date' && pathName === '/api/summary') {
    const body = summaryResponse(day);
    body.date = dateRange(day, 2)[0];
    body.steps = { countSum: '999999' };
    return delayedBody(body, 1500);
  }
  if (scenario === 'stale-race' && pathName === '/api/summary') {
    const count = fixtureCount(fixture, 'stale-summary');
    const body = summaryResponse(day);
    return count === 0 ? delayedBody(body, 3200) : body;
  }
  if (scenario === 'rate-limited' && pathName === '/api/history' && historyType === 'daily-resting-heart-rate') return syntheticHttpFailure(429);
  if (pathName === '/api/history') return historyResponse(url, scenario);
  if (pathName === '/api/intraday') return intradayResponse(url);
  if (pathName === '/api/samples') {
    const type = url.searchParams.get('type') ?? '';
    const count = Number(url.searchParams.get('days') ?? 1) || 1;
    if (type === 'heart-rate-variability') return { type, date: day, days: count, points: hrvSamples(day, count) };
    if (type === 'oxygen-saturation') return { type, date: day, days: count, points: hrvSamples(day, Math.min(count, 1)).map((p, i) => ({ ...p, value: round(95.8 + (i % 5) * 0.55, 1) })) };
    if (type === 'weight') return { type, date: day, days: count, points: dateRange(day, count).filter((_, i) => i % 3 === 0).map((d, i) => ({ time: utcIso(d, 7, 12), value: 78.4 - i * 0.04 })) };
    return { type, date: day, days: count, points: [] };
  }
  if (pathName === '/api/list') return { ...listResponse(url), startDate: rangeStart(day, Number(url.searchParams.get('days') ?? 1) || 1), endDate: day, days: Number(url.searchParams.get('days') ?? 1) || 1 };
  if (scenario === 'provenance' && pathName === '/api/summary') {
    const body = summaryResponse(day);
    // The selected civil day intentionally has conflicting step and sleep
    // history. The summary endpoint therefore has no canonical total/session
    // to display; omitting those fields keeps this synthetic fixture coherent
    // instead of inventing a preferred source-side aggregate.
    delete body.steps;
    body.sleep = [];
    body.provenance = {};
    if (body.exercise?.[0]) body.exercise[0] = { ...body.exercise[0], ...provFields('exercise-summary', 'watch-a', `${day}T09:00:00Z`) };
    return body;
  }
  if (pathName === '/api/summary') return summaryResponse(day);
  if (pathName === '/api/dashboard') return { date: day, takenAt: new Date().toISOString(), summary: summaryResponse(day), sections: { vitals: true, activity: true, heart: true, sleep: true, body: true, exercise: true, misc: true } };
  if (pathName === '/api/insights') {
    return {
      days: Number(url.searchParams.get('days') ?? 30) || 30,
      insights: [
        { key: 'sleep_stable', severity: 'good', title: 'Stable sleep schedule', detail: 'bedtime varies by less than 30 minutes' },
        { key: 'hrv_up', severity: 'good', title: 'Recovery is improving', detail: 'HRV is 8% above the prior week' },
        { key: 'steps_goal', severity: 'info', title: 'Step volume is above goal', detail: 'average 11.8k steps per day' },
      ],
    };
  }
  if (pathName === '/api/analytics') {
    return (url.searchParams.get('mode') ?? '') === 'compare' ? compareResponse() : readinessResponse();
  }
  if (pathName === '/api/status') {
    return { status: 'ok', configured: true, oauth: { hasClientId: true, hasClientSecret: true, hasRefreshToken: true, refreshSource: 'env' } };
  }
  if (pathName === '/api/devices') {
    return { pairedDevices: [{ manufacturer: 'Nothing', model: 'Watch OS 5', deviceVersion: 'Watch OS 5', deviceType: 'WATCH', batteryLevel: 82, lastSyncTime: new Date(Date.now() - 8 * 60_000).toISOString() }] };
  }
  if (pathName === '/api/settings') return { ok: true };
  if (pathName === '/api/metrics') return { counters: {}, cache: {} };
  if (pathName === '/api/healthz' || pathName === '/api/readyz') return { ok: true };
  return {};
}

class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result ?? {});
        return;
      }
      if (msg.method) {
        for (const fn of this.listeners.get(msg.method) ?? []) fn(msg.params ?? {});
      }
    });
  }

  open() {
    return new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  close() {
    this.ws.close();
  }
}

async function createTab() {
  const response = await fetch(`${cdpUrl}/json/new?about:blank`, { method: 'PUT' });
  if (!response.ok) throw new Error(`CDP target creation failed: ${response.status}`);
  return response.json();
}

async function closeTab(id) {
  await fetch(`${cdpUrl}/json/close/${id}`).catch(() => undefined);
}

async function pressTab(cdp) {
  for (const type of ['keyDown', 'keyUp']) {
    await cdp.send('Input.dispatchKeyEvent', {
      type,
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9,
    });
  }
  await new Promise((resolve) => setTimeout(resolve, 35));
}

async function capture(page, file, viewport, actions = '') {
  const target = await createTab();
  const cdp = new Cdp(target.webSocketDebuggerUrl);
  await cdp.open();
  const browserIssues = [];
  cdp.on('Runtime.exceptionThrown', (params) => {
    browserIssues.push(`exception: ${params.exceptionDetails?.text ?? 'unknown'}`);
  });
  cdp.on('Runtime.consoleAPICalled', (params) => {
    if (params.type === 'error') {
      const text = (params.args ?? []).map((arg) => arg.value ?? arg.description ?? '').join(' ');
      browserIssues.push(`console error: ${text}`);
    }
  });
  cdp.on('Network.responseReceived', (params) => {
    const status = params.response?.status ?? 0;
    if (status >= 400 && !viewport.expectHttpErrors) browserIssues.push(`HTTP ${status}: ${params.response?.url ?? ''}`);
  });
  cdp.on('Fetch.requestPaused', async (params) => {
    try {
      if (!params.request.url.includes('/api/')) {
        await cdp.send('Fetch.continueRequest', { requestId: params.requestId });
        return;
      }
      const body = mockApi(params.request.url, viewport.scenario, params.request.headers);
      if (body?.__delayMs) await new Promise((resolve) => setTimeout(resolve, body.__delayMs));
      const status = body?.__status ?? 200;
      const rawBody = body?.__rawBody ?? JSON.stringify((() => {
        if (!body || typeof body !== 'object') return body;
        const { __status, __rawBody, __delayMs, ...clean } = body;
        return clean;
      })());
      await cdp.send('Fetch.fulfillRequest', {
        requestId: params.requestId,
        responseCode: status,
        responseHeaders: [
          { name: 'content-type', value: 'application/json; charset=utf-8' },
          { name: 'cache-control', value: 'no-store' },
        ],
        body: Buffer.from(rawBody, 'utf8').toString('base64'),
      });
    } catch {
      // The target may already be closing; screenshot failure is handled below.
    }
  });
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*://*/api/*' }] });
  // The production UI intentionally skips Google-backed fetches when OAuth is
  // absent. Screenshot fixtures need those fetches so they can be intercepted,
  // therefore this capture-only patch makes the browser OAuth guard report
  // configured. It never changes the server or real user behavior.
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try{window.localStorage.setItem('gh:lang',${JSON.stringify(viewport.lang ?? 'en')});const originalGetItem=Storage.prototype.getItem;Storage.prototype.getItem=function(key){if(key==='gh:lang')return ${JSON.stringify(viewport.lang ?? 'en')};return originalGetItem.call(this,key)};window.__ghCls=0;window.__ghClsSources=[];${viewport.largeText ? "document.documentElement.style.fontSize='20px';" : ''}const originalFetch=window.fetch.bind(window);window.fetch=(input,init={})=>{const headers=new Headers(input?.headers??init?.headers??{});headers.set('x-fixture-id',${JSON.stringify(file)});return originalFetch(input,{...init,headers})};${viewport.scenario === 'stale-race' ? "const fmtRace=(d)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;const nowRace=new Date();const oldRace=new Date(nowRace.getTime()-2*86400000);window.__raceNewDate=fmtRace(nowRace);setTimeout(()=>{document.documentElement.dataset.ghDate=window.__raceNewDate;window.dispatchEvent(new CustomEvent('gh:date',{detail:{date:window.__raceNewDate}}))},500);" : ''}new PerformanceObserver((list)=>{for(const entry of list.getEntries()){if(entry.hadRecentInput)continue;window.__ghCls+=entry.value;if(window.__ghClsSources.length<12)window.__ghClsSources.push({value:entry.value,sources:(entry.sources??[]).map((source)=>{const node=source.node;if(!(node instanceof Element))return 'unknown';const cls=typeof node.className==='string'?node.className.trim().split(/\s+/).filter(Boolean).slice(0,3).join('.'):'';return node.tagName.toLowerCase()+(node.id?'#'+node.id:'')+(cls?'.'+cls:'')})})}}).observe({type:'layout-shift',buffered:true});const originalGetAttribute=Element.prototype.getAttribute;Element.prototype.getAttribute=function(name){if(name==='data-oauth-configured'&&this.classList?.contains('topbar'))return 'true';return originalGetAttribute.call(this,name)}}catch{}`,
  });
  const zoom = viewport.zoom ?? 1;
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: Math.max(1, Math.round(viewport.width / zoom)),
    height: viewport.height,
    deviceScaleFactor: 1,
    mobile: viewport.mobile,
  });
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-color-scheme', value: viewport.theme ?? 'light' },
      ...(viewport.reducedMotion ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : []),
    ],
  });
  await cdp.send('Page.navigate', { url: `${dashboardUrl}${page}` });
  await new Promise((resolve) => setTimeout(resolve, 5200));
  if (actions) {
    await cdp.send('Runtime.evaluate', { expression: actions, awaitPromise: true });
    await new Promise((resolve) => setTimeout(resolve, Number(process.env.CAPTURE_ACTION_WAIT_MS ?? 1800) || 1800));
  }
  const layout = await cdp.send('Runtime.evaluate', {
    expression: "JSON.stringify({ready:document.readyState,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2,scrollWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth,wideElements:[...document.querySelectorAll('body *')].filter((el)=>el.getBoundingClientRect().right>document.documentElement.clientWidth+2||el.getBoundingClientRect().left<-2).slice(0,10).map((el)=>{const r=el.getBoundingClientRect();const cls=typeof el.className==='string'?el.className.trim().split(/\s+/).slice(0,2).join('.'):'';return `${el.tagName.toLowerCase()}${el.id?`#${el.id}`:''}${cls?`.${cls}`:''}:${Math.round(r.left)}..${Math.round(r.right)}`}),text:document.body.innerText.length,cls:window.__ghCls??0,shiftSources:window.__ghClsSources??[]})",
    returnByValue: true,
  });
  const layoutState = JSON.parse(layout.result?.value ?? '{}');
  if (layoutState.ready !== 'complete') browserIssues.push(`document not complete: ${layoutState.ready}`);
  if (layoutState.overflow) browserIssues.push(`horizontal overflow: scroll ${layoutState.scrollWidth} client ${layoutState.clientWidth} wide ${JSON.stringify(layoutState.wideElements ?? [])}`);
  if ((layoutState.text ?? 0) < 100) browserIssues.push('page rendered without meaningful text');
  if ((layoutState.cls ?? 0) > 0.1) browserIssues.push(`layout shift too high: ${Number(layoutState.cls).toFixed(3)} ${JSON.stringify(layoutState.shiftSources ?? [])}`);
  const visibleText = await cdp.send('Runtime.evaluate', {
    expression: 'document.body.innerText.toLowerCase()',
    returnByValue: true,
  });
  if (String(visibleText.result?.value ?? '').includes('no connection to google health')) {
    browserIssues.push('browser OAuth guard remained active during fixture capture');
  }

  const accessibility = await cdp.send('Runtime.evaluate', {
    expression: `JSON.stringify((() => {
      const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
      const controls = [...document.querySelectorAll('button,a,input,select,textarea')].filter(visible);
      const unlabeled = controls.filter((el) => {
        const label = el.id ? document.querySelector('label[for="' + CSS.escape(el.id) + '"]')?.textContent?.trim() : '';
        return !(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || label || el.textContent?.trim() || el.getAttribute('title') || el.getAttribute('placeholder') || (el instanceof HTMLInputElement && ['hidden','submit','button','date','checkbox','radio'].includes(el.type)));
      }).map((el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className ? '.' + String(el.className).split(/\s+/)[0] : ''));
      const badTabIndex = [...document.querySelectorAll('[tabindex]')].filter((el) => Number(el.getAttribute('tabindex')) > 0).length;
      return { unlabeled, badTabIndex };
    })())`,
    returnByValue: true,
  });
  const accessibilityState = JSON.parse(accessibility.result?.value ?? '{}');
  if ((accessibilityState.unlabeled ?? []).length > 0) browserIssues.push(`unlabeled controls: ${accessibilityState.unlabeled.join(', ')}`);
  if ((accessibilityState.badTabIndex ?? 0) > 0) browserIssues.push(`positive tabindex count: ${accessibilityState.badTabIndex}`);

  let axeViolations = [];
  if (viewport.axeAudit) {
    try {
      const axeSource = readFileSync(new URL('../astrojs/node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
      await cdp.send('Runtime.evaluate', { expression: axeSource, returnByValue: true });
      const axeRun = await cdp.send('Runtime.evaluate', {
        expression: `axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } }).then((result) => result.violations.map((violation) => ({ id: violation.id, impact: violation.impact ?? '', nodes: violation.nodes.length, summary: violation.help ?? '' })))`,
        awaitPromise: true,
        returnByValue: true,
      });
      axeViolations = Array.isArray(axeRun.result?.value) ? axeRun.result.value : [{ id: 'axe-run', impact: 'critical', nodes: 0, summary: 'axe did not return violations' }];
    } catch (error) {
      axeViolations = [{ id: 'axe-run', impact: 'critical', nodes: 0, summary: error instanceof Error ? error.message : String(error) }];
    }
  }

  let uxAudit = null;
  if (viewport.uxAudit) {
    const auditExpression = `JSON.stringify((() => {
      const chart = document.getElementById('chart-health-detail-chart');
      const details = document.getElementById('chart-data-health-detail-chart');
      if (details && !details.hidden) details.open = true;
      const points = [...(chart?.querySelectorAll('.chart-point') ?? [])];
      const path = chart?.querySelector('.chart-line');
      const tableRows = [...(details?.querySelectorAll('tbody tr') ?? [])].map((row) => row.innerText);
      return {
        chartAria: chart?.getAttribute('aria-label') ?? '',
        chartTabIndex: chart?.getAttribute('tabindex') ?? '',
        emptyText: chart?.querySelector('.chart-empty')?.innerText ?? '',
        pointCount: points.length,
        pointTabIndexes: points.map((point) => point.getAttribute('tabindex') ?? ''),
        pointLabels: points.map((point) => point.getAttribute('aria-label') ?? ''),
        pointCx: points.map((point) => Number(point.getAttribute('cx'))),
        pathSegments: (path?.getAttribute('d')?.match(/M/g) ?? []).length,
        xLabels: [...(chart?.querySelectorAll('.chart-axis-label') ?? [])].map((label) => label.textContent ?? ''),
        detailsHidden: details?.hidden ?? true,
        tableRows,
        coverageText: document.getElementById('health-detail-list')?.innerText ?? '',
        exactOutput: document.querySelector('.chart-exact-value')?.textContent ?? '',
        unitChip: document.querySelector('#chart-card-health-detail-chart .unit-chip')?.textContent?.trim() ?? '',
        firstPointTitle: chart?.querySelector('.chart-point title')?.textContent?.trim() ?? '',
        missingValueFontSizes: [...document.querySelectorAll('.metric-value[data-state="missing"]')].map((el) => Number.parseFloat(getComputedStyle(el).fontSize) || 0),
      };
    })())`;
    const initial = await cdp.send('Runtime.evaluate', { expression: auditExpression, returnByValue: true });
    uxAudit = JSON.parse(initial.result?.value ?? '{}');
    uxAudit.keyboardFocusPoint = false;
    uxAudit.focusExactOutput = '';
    uxAudit.focusStrokeWidth = 0;
    uxAudit.focusStroke = '';
    uxAudit.surfaceColor = '';
    uxAudit.focusAria = '';
    uxAudit.hostFocusOutlineWidth = 0;
    uxAudit.hoverExactOutput = '';
    uxAudit.pointerExactOutput = '';
    if ((uxAudit.pointCount ?? 0) > 0) {
      const hover = await cdp.send('Runtime.evaluate', {
        expression: `(() => { const point = document.querySelector('#chart-health-detail-chart .chart-point'); point?.dispatchEvent(new MouseEvent('mouseenter', { cancelable: true, view: window })); return document.querySelector('.chart-exact-value')?.textContent ?? ''; })()`,
        returnByValue: true,
      });
      uxAudit.hoverExactOutput = hover.result?.value ?? '';
      const pointer = await cdp.send('Runtime.evaluate', {
        expression: `(() => { const point = document.querySelector('#chart-health-detail-chart .chart-point'); point?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, view: window })); return document.querySelector('.chart-exact-value')?.textContent ?? ''; })()`,
        returnByValue: true,
      });
      uxAudit.pointerExactOutput = pointer.result?.value ?? '';
      for (let attempt = 0; attempt < 90 && !uxAudit.keyboardFocusPoint; attempt += 1) {
        await pressTab(cdp);
        const focus = await cdp.send('Runtime.evaluate', {
          expression: `JSON.stringify((() => {
            const initialActive = document.activeElement;
            const hostStyle = initialActive?.id === 'chart-health-detail-chart' ? getComputedStyle(initialActive) : null;
            if (initialActive?.id === 'chart-health-detail-chart') {
              initialActive.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
            }
            const active = document.activeElement;
            const isPoint = active?.classList?.contains('chart-point') ?? false;
            const style = isPoint ? getComputedStyle(active) : null;
            return {
              isPoint,
              exact: document.querySelector('.chart-exact-value')?.textContent ?? '',
              strokeWidth: style ? Number.parseFloat(style.strokeWidth) || 0 : 0,
              stroke: style?.stroke ?? '',
              surface: (() => {
                const probe = document.createElement('span');
                probe.style.color = 'var(--surface)';
                document.body.appendChild(probe);
                const color = getComputedStyle(probe).color;
                probe.remove();
                return color;
              })(),
              aria: isPoint ? active.getAttribute('aria-label') ?? '' : '',
              hostOutlineWidth: hostStyle ? Number.parseFloat(hostStyle.outlineWidth) || 0 : 0,
            };
          })())`,
          returnByValue: true,
        });
        const focusState = JSON.parse(focus.result?.value ?? '{}');
        if (focusState.isPoint) {
          uxAudit.keyboardFocusPoint = true;
          uxAudit.focusExactOutput = focusState.exact ?? '';
          uxAudit.focusStrokeWidth = focusState.strokeWidth ?? 0;
          uxAudit.focusStroke = focusState.stroke ?? '';
          uxAudit.surfaceColor = focusState.surface ?? '';
          uxAudit.focusAria = focusState.aria ?? '';
          uxAudit.hostFocusOutlineWidth = Math.max(uxAudit.hostFocusOutlineWidth ?? 0, focusState.hostOutlineWidth ?? 0);
        }
      }
      if (uxAudit.keyboardFocusPoint && (uxAudit.pointCount ?? 0) > 1) {
        const arrow = await cdp.send('Runtime.evaluate', {
          expression: `JSON.stringify((() => {
            const chart = document.getElementById('chart-health-detail-chart');
            const points = [...chart.querySelectorAll('.chart-point')];
            const before = points.indexOf(document.activeElement);
            document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
            const after = points.indexOf(document.activeElement);
            document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
            const end = points.indexOf(document.activeElement);
            document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
            const home = points.indexOf(document.activeElement);
            return { before, after, end, home, exact: document.querySelector('.chart-exact-value')?.textContent ?? '' };
          })())`,
          returnByValue: true,
        });
        uxAudit.arrowNavigation = JSON.parse(arrow.result?.value ?? '{}');
      }
    }
  }

  let resilienceAudit = null;
  if (viewport.resilienceAudit) {
    const auditExpression = `JSON.stringify((() => {
      const cards = [...document.querySelectorAll('[data-metric-card]')].map((card) => ({
        id: card.getAttribute('data-metric-card') ?? '',
        value: card.querySelector('.metric-value')?.textContent?.trim() ?? '',
        meta: card.querySelector('.metric-meta')?.textContent?.trim() ?? '',
        retryVisible: !!(card.querySelector('[data-card-retry]') && !card.querySelector('[data-card-retry]').hidden),
      }));
      const detailChart = document.getElementById('chart-health-detail-chart');
      const detailData = document.getElementById('chart-data-health-detail-chart');
      if (detailData && !detailData.hidden) detailData.open = true;
      const sync = document.querySelector('.sync-status');
      const syncStyle = sync ? getComputedStyle(sync) : null;
      return {
        cards,
        detailStatus: document.getElementById('health-detail-list')?.innerText ?? '',
        detailChartText: detailChart?.innerText ?? '',
        detailChartAria: detailChart?.getAttribute('aria-label') ?? '',
        detailRows: [...(detailData?.querySelectorAll('tbody tr') ?? [])].map((row) => row.textContent?.trim() ?? ''),
        fitnessCount: document.querySelector('[data-fitness-count]')?.textContent?.trim() ?? '',
        fitnessDuration: document.querySelector('[data-fitness-duration]')?.textContent?.trim() ?? '',
        fitnessDistance: document.querySelector('[data-fitness-distance]')?.textContent?.trim() ?? '',
        fitnessEnergy: document.querySelector('[data-fitness-energy]')?.textContent?.trim() ?? '',
        fitnessSource: document.querySelector('[data-fitness-source]')?.textContent?.trim() ?? '',
        fitnessWorkoutText: document.getElementById('workout-list')?.textContent ?? '',
        fitnessRecap: document.getElementById('fitness-recap')?.textContent ?? '',
        fitnessExerciseRetryVisible: !!(document.querySelector('[data-exercise-history-retry]') && !document.querySelector('[data-exercise-history-retry]').hidden),
        fitnessStepRetryVisible: !!(document.querySelector('[data-chart-retry="fitness-steps"]') && !document.querySelector('[data-chart-retry="fitness-steps"]').hidden),
        fitnessStepPointCount: document.getElementById('chart-fitness-steps')?.querySelectorAll('.chart-point').length ?? 0,
        fitnessStepChartText: document.getElementById('chart-fitness-steps')?.innerText ?? '',
        fitnessStepTableRows: [...(document.getElementById('chart-data-fitness-steps')?.querySelectorAll('tbody tr') ?? [])].map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent?.trim() ?? '')),
        fitnessErrorVisible: !!document.getElementById('fitness-api-error') && !document.getElementById('fitness-api-error').hidden,
        stepSparkline: document.getElementById('today-step-sparkline')?.innerText ?? '',
        stepPointCount: document.getElementById('today-step-sparkline')?.querySelectorAll('.chart-point').length ?? 0,
        stepSparklineAria: document.getElementById('today-step-sparkline')?.getAttribute('aria-label') ?? '',
        stepRetryVisible: !!(document.querySelector('[data-step-history-retry]') && !document.querySelector('[data-step-history-retry]').hidden),
        todayRecap: document.getElementById('today-recap')?.textContent ?? '',
        motionTransition: getComputedStyle(document.querySelector('.quick-add-btn') ?? document.body).transitionDuration,
        healthRecap: document.getElementById('health-recap')?.textContent ?? '',
        errorVisible: !!document.getElementById('canvas-error') && !document.getElementById('canvas-error').hidden,
        errorText: document.getElementById('canvas-error-text')?.textContent ?? '',
        syncText: sync?.textContent?.trim() ?? '',
        syncWhiteSpace: syncStyle?.whiteSpace ?? '',
        syncOverflow: syncStyle?.overflow ?? '',
        before: window.__resilienceBefore ?? null,
        raceNewDate: window.__raceNewDate ?? '',
      };
    })())`;
    const audit = await cdp.send('Runtime.evaluate', { expression: auditExpression, returnByValue: true });
    resilienceAudit = JSON.parse(audit.result?.value ?? '{}');
  }

  let provenanceAudit = null;
  let normAudit = null;
  if (viewport.normAudit) {
    const auditExpression = `JSON.stringify((() => {
      const trend = (hostId, detailsId) => {
        const chart = document.getElementById(hostId);
        const details = document.getElementById(detailsId);
        if (details && !details.hidden) details.open = true;
        return {
          aria: chart?.getAttribute('aria-label') ?? '',
          pointCount: chart?.querySelectorAll('.chart-point').length ?? 0,
          pointCx: [...(chart?.querySelectorAll('.chart-point') ?? [])].map((point) => Number(point.getAttribute('cx'))),
          pathSegments: (chart?.querySelector('.chart-line')?.getAttribute('d')?.match(/M/g) ?? []).length,
          viewBoxWidth: Number((chart?.querySelector('svg')?.getAttribute('viewBox') ?? '').split(/\s+/)[2] ?? 0),
          tableRows: [...(details?.querySelectorAll('tbody tr') ?? [])].map((row) => row.textContent?.trim() ?? ''),
        };
      };
      const todayChart = document.getElementById('today-step-sparkline');
      return {
        today: {
          aria: todayChart?.getAttribute('aria-label') ?? '',
          pointCount: todayChart?.querySelectorAll('.chart-point').length ?? 0,
          pointCx: [...(todayChart?.querySelectorAll('.chart-point') ?? [])].map((point) => Number(point.getAttribute('cx'))),
          pathSegments: (todayChart?.querySelector('.chart-line')?.getAttribute('d')?.match(/M/g) ?? []).length,
        },
        fitness: trend('chart-fitness-steps', 'chart-data-fitness-steps'),
        sleep: trend('chart-sleep-duration-chart', 'chart-data-sleep-duration-chart'),
        fitnessRecap: document.getElementById('fitness-recap')?.textContent ?? '',
        sleepRecap: document.getElementById('sleep-recap')?.textContent ?? '',
        sleepHero: document.querySelector('[data-sleep-duration]')?.parentElement?.textContent ?? '',
        sleepNights: document.querySelector('[data-sleep-nights]')?.textContent ?? '',
        hypnogramSegmentCount: document.querySelectorAll('.hypno-segment').length,
        hypnogramHostTabIndex: document.getElementById('sleep-stage-detail')?.getAttribute('tabindex') ?? '',
        hypnogramSegmentTabIndexes: [...document.querySelectorAll('.hypno-segment')].map((segment) => segment.getAttribute('tabindex') ?? ''),
        hypnogramText: [...document.querySelectorAll('.hypnogram-svg text')].map((node) => node.textContent ?? '').join(' '),
      };
    })())`;
    const audit = await cdp.send('Runtime.evaluate', { expression: auditExpression, returnByValue: true });
    normAudit = JSON.parse(audit.result?.value ?? '{}');
    if ((normAudit.hypnogramSegmentCount ?? 0) > 1) {
      const keyboard = await cdp.send('Runtime.evaluate', {
        expression: `JSON.stringify((() => {
          const host = document.getElementById('sleep-stage-detail');
          const segments = [...host.querySelectorAll('.hypno-segment')];
          host.focus();
          host.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
          const first = segments.indexOf(document.activeElement);
          const firstExact = host.closest('section')?.querySelector('.chart-exact-value')?.textContent ?? '';
          document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
          const end = segments.indexOf(document.activeElement);
          document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
          const home = segments.indexOf(document.activeElement);
          const probeOut = host.closest('section')?.querySelector('.chart-exact-value');
          segments[0]?.dispatchEvent(new FocusEvent('focus', { bubbles: false, cancelable: true }));
          const directEventExact = probeOut?.textContent ?? '';
          return { first, firstExact, directEventExact, end, home, activeIsSegment: document.activeElement?.classList?.contains('hypno-segment') ?? false };
        })())`,
        returnByValue: true,
      });
      normAudit.hypnogramKeyboard = JSON.parse(keyboard.result?.value ?? '{}');
    }
  }

  if (viewport.provenanceAudit) {
    const auditExpression = `JSON.stringify((() => {
      const openDetails = (id) => { const details = document.getElementById(id); if (details) details.open = true; };
      openDetails('chart-data-fitness-steps');
      openDetails('chart-data-sleep-duration-chart');
      openDetails('chart-data-health-detail-chart');
      const rows = (id) => [...(document.getElementById(id)?.querySelectorAll('tbody tr') ?? [])].map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent?.trim() ?? ''));
      const labels = (id) => [...(document.getElementById(id)?.querySelectorAll('.chart-point') ?? [])].map((point) => point.getAttribute('aria-label') ?? '');
      const keyboardAudit = (id) => {
        const host = document.getElementById(id);
        if (!host) return null;
        const points = [...host.querySelectorAll('.chart-point')];
        const dateBefore = document.documentElement.dataset.ghDate ?? '';
        host.focus();
        host.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        const first = points.indexOf(document.activeElement);
        const exactAfterArrow = host.closest('section')?.querySelector('.chart-exact-value')?.textContent?.trim() ?? '';
        document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
        const end = points.indexOf(document.activeElement);
        document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
        const home = points.indexOf(document.activeElement);
        return {
          hostTabIndex: host.getAttribute('tabindex'),
          pointTabIndexes: [...new Set(points.map((point) => point.getAttribute('tabindex')))],
          pointCount: points.length,
          first,
          end,
          home,
          exactAfterArrow,
          dateBefore,
          dateAfter: document.documentElement.dataset.ghDate ?? '',
        };
      };
      return {
        todayRecap: document.getElementById('today-recap')?.textContent ?? '',
        todayPointLabels: labels('today-step-sparkline'),
        fitnessStepRows: rows('chart-data-fitness-steps'),
        fitnessPointLabels: labels('chart-fitness-steps'),
        fitnessCount: document.querySelector('[data-fitness-count]')?.textContent?.trim() ?? '',
        fitnessDuration: document.querySelector('[data-fitness-duration]')?.textContent?.trim() ?? '',
        workoutText: document.getElementById('workout-list')?.textContent ?? '',
        fitnessRecap: document.getElementById('fitness-recap')?.textContent ?? '',
        sleepRows: rows('chart-data-sleep-duration-chart'),
        sleepPointLabels: labels('chart-sleep-duration-chart'),
        sleepRecap: document.getElementById('sleep-recap')?.textContent ?? '',
        sleepEmptyText: document.getElementById('sleep-stage-detail')?.textContent?.trim() ?? '',
        hypnogramSegmentCount: document.querySelectorAll('.hypno-segment').length,
        sleepNights: document.querySelector('[data-sleep-nights]')?.textContent?.trim() ?? '',
        healthRows: rows('chart-data-health-detail-chart'),
        healthPointLabels: labels('chart-health-detail-chart'),
        healthCoverage: document.getElementById('health-detail-list')?.textContent ?? '',
        healthChartAria: document.getElementById('chart-health-detail-chart')?.getAttribute('aria-label') ?? '',
        keyboard: keyboardAudit(
          document.getElementById('today-step-sparkline') ? 'today-step-sparkline'
            : document.getElementById('chart-fitness-steps') ? 'chart-fitness-steps'
              : document.getElementById('chart-sleep-duration-chart') ? 'chart-sleep-duration-chart'
                : 'chart-health-detail-chart',
        ),
      };
    })())`;
    const audit = await cdp.send('Runtime.evaluate', { expression: auditExpression, returnByValue: true });
    provenanceAudit = JSON.parse(audit.result?.value ?? '{}');
  }

  const shot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(path.join(outDir, file), Buffer.from(shot.data, 'base64'));
  cdp.close();
  await closeTab(target.id);
  if (browserIssues.length > 0) {
    throw new Error(`${file}: browser smoke failed\n${browserIssues.join('\n')}`);
  }
  console.log(`captured ${file}`);
  return { file, scenario: viewport.scenario ?? 'normal', width: viewport.width, theme: viewport.theme ?? 'light', lang: viewport.lang ?? 'en', uxAudit, normAudit, resilienceAudit, provenanceAudit, axeViolations };
}

mkdirSync(outDir, { recursive: true });

let captures = [
  ['/', 'dashboard-overview-desktop.png', { width: 1440, height: 1100, mobile: false }, ''],
  ['/', 'dashboard-overview-mobile.png', { width: 390, height: 1000, mobile: true }, ''],
  ['/trends', 'dashboard-trends-desktop.png', { width: 1440, height: 1100, mobile: false }, "document.getElementById('run-compare-btn')?.click()"],
  ['/zones', 'dashboard-zones-desktop.png', { width: 1440, height: 1100, mobile: false }, ''],
  ['/inspector', 'dashboard-inspector-desktop.png', { width: 1440, height: 1100, mobile: false }, "document.getElementById('start-filter').value=new Date(Date.now()-6*864e5).toISOString().slice(0,10);document.getElementById('end-filter').value=new Date().toISOString().slice(0,10);document.getElementById('fetch-btn')?.click()"],
];

if (process.env.AUDIT_EXTRA) {
  captures.push(
    ['/', 'audit-overview-320.png', { width: 320, height: 900, mobile: true }, ''],
    ['/', 'audit-overview-768.png', { width: 768, height: 1000, mobile: false }, ''],
    ['/trends', 'audit-trends-mobile.png', { width: 390, height: 1000, mobile: true }, "document.getElementById('run-compare-btn')?.click()"],
    ['/trends', 'audit-trends-768.png', { width: 768, height: 1000, mobile: false }, "document.getElementById('run-compare-btn')?.click()"],
    ['/zones', 'audit-zones-mobile.png', { width: 390, height: 1000, mobile: true }, ''],
    ['/zones', 'audit-zones-768.png', { width: 768, height: 1000, mobile: false }, ''],
    ['/inspector', 'audit-inspector-mobile.png', { width: 390, height: 1000, mobile: true }, "document.getElementById('fetch-btn')?.click()"],
    ['/inspector', 'audit-inspector-768.png', { width: 768, height: 1000, mobile: false }, "document.getElementById('fetch-btn')?.click()"],
  );
}

if (process.env.CANVAS_CORRECTNESS) {
  captures = [];
  const pages = [
    ['/', 'today'],
    ['/sleep', 'sleep'],
    ['/health', 'health'],
  ];
  const widths = [
    ['320', { width: 320, height: 900, mobile: true }],
    ['390', { width: 390, height: 1000, mobile: true }],
    ['768', { width: 768, height: 1000, mobile: false }],
    ['1440', { width: 1440, height: 1100, mobile: false }],
  ];
  for (const [page, pageName] of pages) {
    for (const [widthName, viewport] of widths) {
      for (const theme of ['light', 'dark']) {
        for (const lang of (process.env.CAPTURE_LANGS ?? 'en,ru').split(',').map((value) => value.trim()).filter(Boolean)) {
          captures.push([
            page,
            `canvas-correctness-${pageName}-${widthName}-${theme}-${lang}.png`,
            { ...viewport, theme, lang },
            '',
          ]);
        }
      }
    }
  }
}

if (process.env.CANVAS_NORMALIZATION) {
  captures = [];
  const pages = [
    ['/', 'today'],
    ['/fitness', 'fitness'],
    ['/sleep', 'sleep'],
  ];
  const widths = [
    ['320', { width: 320, height: 900, mobile: true }],
    ['1440', { width: 1440, height: 1100, mobile: false }],
  ];
  for (const [page, pageName] of pages) {
    for (const [widthName, viewport] of widths) {
      for (const theme of ['light', 'dark']) {
        captures.push([
          page,
          `normalization-${pageName}-${widthName}-${theme}.png`,
          { ...viewport, theme, scenario: 'normalization', normAudit: true, lang: 'en' },
          viewport.mobile ? "document.documentElement.style.fontSize='20px'" : '',
        ]);
      }
    }
  }
}

if (process.env.CANVAS_UX_MATRIX) {
  captures = [];
  const scenarios = (process.env.CANVAS_UX_SCENARIOS ?? 'empty,conflict,zero-missing,one-point,sparse-multi').split(',').map((value) => value.trim()).filter(Boolean);
  const widths = [
    ['320', { width: 320, height: 900, mobile: true }],
    ['360', { width: 360, height: 940, mobile: true }],
    ['390', { width: 390, height: 1000, mobile: true }],
    ['1440', { width: 1440, height: 1100, mobile: false }],
  ];
  for (const scenario of scenarios) {
    for (const [widthName, viewport] of widths) {
      for (const theme of ['light', 'dark']) {
        const actions = [
          viewport.mobile ? "document.documentElement.style.fontSize='20px'" : '',
          scenario === 'sparse-multi' ? "document.querySelector('#health-range [data-days=\"30\"]')?.click()" : '',
        ].filter(Boolean).join(';');
        captures.push([
          '/health',
          `ux-${scenario}-${widthName}-${theme}.png`,
          { ...viewport, theme, scenario, uxAudit: true, lang: 'en' },
          actions,
        ]);
      }
    }
  }
}

if (process.env.CANVAS_PROVENANCE) {
  captures = [];
  const pages = [
    ['/', 'today'],
    ['/fitness', 'fitness'],
    ['/sleep', 'sleep'],
    ['/health', 'health'],
  ];
  for (const [page, pageName] of pages) {
    for (const [widthName, viewport] of [
      ['390', { width: 390, height: 1000, mobile: true }],
      ['1440', { width: 1440, height: 1100, mobile: false }],
    ]) {
      for (const theme of ['light', 'dark']) {
        for (const lang of ['en', 'ru']) {
          captures.push([
            page,
            `provenance-${pageName}-${widthName}-${theme}-${lang}.png`,
            { ...viewport, theme, lang, scenario: 'provenance', provenanceAudit: true },
            '',
          ]);
        }
      }
    }
  }
}

function daysAgoCivil(count) {
  const date = new Date();
  date.setDate(date.getDate() - count);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

if (process.env.CANVAS_RESILIENCE) {
  captures = [];
  const resilienceSnapshot = `window.__resilienceBefore={cards:[...document.querySelectorAll('[data-metric-card]')].map((card)=>({id:card.getAttribute('data-metric-card')||'',value:card.querySelector('.metric-value')?.textContent?.trim()||'',meta:card.querySelector('.metric-meta')?.textContent?.trim()||'',retryVisible:!!(card.querySelector('[data-card-retry]')&&!card.querySelector('[data-card-retry]').hidden)})),todayRecap:document.getElementById('today-recap')?.textContent||'',healthRecap:document.getElementById('health-recap')?.textContent||'',fitnessCount:document.querySelector('[data-fitness-count]')?.textContent||'',fitnessWorkoutText:document.getElementById('workout-list')?.textContent||'',fitnessExerciseRetryVisible:!!(document.querySelector('[data-exercise-history-retry]')&&!document.querySelector('[data-exercise-history-retry]').hidden),fitnessStepRetryVisible:!!(document.querySelector('[data-chart-retry="fitness-steps"]')&&!document.querySelector('[data-chart-retry="fitness-steps"]').hidden)};`;
  const retryAction = (selector) => `${resilienceSnapshot}document.querySelector(${JSON.stringify(selector)})?.click()`;
  const fitnessStaleRaceAction = `(()=>{${resilienceSnapshot}document.querySelector('[data-chart-retry="fitness-steps"]')?.click();const fmtRace=(d)=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');window.__raceNewDate=fmtRace(new Date());setTimeout(()=>{window.__ghCls=0;window.__ghClsSources=[];document.documentElement.dataset.ghDate=window.__raceNewDate;window.dispatchEvent(new CustomEvent('gh:date',{detail:{date:window.__raceNewDate}}))},100);return new Promise((resolve)=>setTimeout(resolve,3600))})()`;
  const sizes = [
    ['320', { width: 320, height: 900, mobile: true }],
    ['390', { width: 390, height: 1000, mobile: true }],
    ['768', { width: 768, height: 1000, mobile: false }],
    ['1440', { width: 1440, height: 1100, mobile: false }],
  ];
  const combos = [
    ['320', 'light', 'en'],
    ['390', 'dark', 'ru'],
    ['768', 'light', 'ru'],
    ['1440', 'dark', 'en'],
  ];
  const sizeMap = new Map(sizes);
  for (const [widthName, theme, lang] of combos) {
    captures.push(['/health', `resilience-partial-health-${widthName}-${theme}-${lang}.png`, { ...sizeMap.get(widthName), theme, lang, scenario: 'partial-health', resilienceAudit: true, expectHttpErrors: true }, '']);
  }
  captures.push(
    ['/', 'resilience-partial-today-320-light-en.png', { width: 320, height: 900, mobile: true, theme: 'light', lang: 'en', scenario: 'partial-today', resilienceAudit: true, expectHttpErrors: true }, ''],
    ['/', 'resilience-partial-today-390-dark-ru.png', { width: 390, height: 1000, mobile: true, theme: 'dark', lang: 'ru', scenario: 'partial-today', resilienceAudit: true, expectHttpErrors: true }, ''],
    ['/', 'resilience-retry-zero-390-light-en.png', { width: 390, height: 1000, mobile: true, theme: 'light', lang: 'en', scenario: 'retry-zero', resilienceAudit: true, expectHttpErrors: true }, retryAction('[data-metric-card="activity"] [data-card-retry]')],
    ['/', 'resilience-wrong-date-390-light-en.png', { width: 390, height: 1000, mobile: true, theme: 'light', lang: 'en', scenario: 'wrong-date', resilienceAudit: true }, ''],
    ['/fitness', 'resilience-partial-fitness-390-light-en.png', { width: 390, height: 1000, mobile: true, theme: 'light', lang: 'en', scenario: 'partial-fitness', resilienceAudit: true, expectHttpErrors: true }, ''],
    ['/fitness', 'resilience-partial-fitness-steps-390-dark-ru.png', { width: 390, height: 1000, mobile: true, theme: 'dark', lang: 'ru', scenario: 'partial-fitness-steps', resilienceAudit: true, expectHttpErrors: true }, ''],
    ['/fitness', 'resilience-fitness-retry-390-light-en.png', { width: 390, height: 1000, mobile: true, theme: 'light', lang: 'en', scenario: 'fitness-retry', resilienceAudit: true, expectHttpErrors: true }, retryAction('[data-exercise-history-retry]')],
    ['/fitness', 'resilience-fitness-step-retry-390-light-en.png', { width: 390, height: 1000, mobile: true, theme: 'light', lang: 'en', scenario: 'fitness-step-retry', resilienceAudit: true }, retryAction('[data-chart-retry="fitness-steps"]')],
    [`/fitness?date=${daysAgoCivil(2)}`, 'resilience-fitness-stale-race-1440-light-en.png', { width: 1440, height: 1100, mobile: false, theme: 'light', lang: 'en', scenario: 'fitness-stale-race', resilienceAudit: true, expectHttpErrors: true }, fitnessStaleRaceAction],
    ['/health', 'resilience-retry-health-390-dark-ru.png', { width: 390, height: 1000, mobile: true, theme: 'dark', lang: 'ru', scenario: 'retry-health', resilienceAudit: true, expectHttpErrors: true, reducedMotion: true }, retryAction('[data-metric-card="resting-hr"] [data-card-retry]')],
    [`/?date=${daysAgoCivil(2)}`, 'resilience-stale-race-768-light-en.png', { width: 768, height: 1000, mobile: false, theme: 'light', lang: 'en', scenario: 'stale-race', resilienceAudit: true }, ''],
    ['/health', 'resilience-rate-limited-1440-dark-en.png', { width: 1440, height: 1100, mobile: false, theme: 'dark', lang: 'en', scenario: 'rate-limited', resilienceAudit: true, expectHttpErrors: true }, ''],
    ['/health', 'resilience-zoom200-1440-light-en.png', { width: 1440, height: 1000, mobile: false, theme: 'light', lang: 'en', scenario: 'partial-health', resilienceAudit: true, expectHttpErrors: true, zoom: 2 }, ''],
  );
  captures = captures.map(([page, file, viewport, actions]) => [page, file, { ...viewport, axeAudit: true }, actions]);
}

function evaluateProvenanceResult(result) {
  const audit = result.provenanceAudit ?? {};
  const failures = [];
  const rowsText = (rows) => (rows ?? []).map((row) => row.join(' | ')).join('\n');
  const hasConflictWord = (text) => /conflict|конфликт/i.test(String(text ?? ''));
  const expectRowValue = (rows, index, expected, label) => {
    if ((rows?.[index]?.[1] ?? '') !== expected) failures.push(`${label} row ${index + 1} is ${rows?.[index]?.[1] ?? 'missing'} instead of ${expected}`);
  };
  const keyboard = audit.keyboard;
  if (!keyboard || keyboard.hostTabIndex !== '0' || keyboard.first !== 0 || keyboard.end !== keyboard.pointCount - 1 || keyboard.home !== 0 || !keyboard.exactAfterArrow) {
    failures.push('provenance chart is not one keyboard tab stop with Arrow/Home/End exact-value navigation');
  }
  if ((keyboard?.pointTabIndexes ?? []).some((tabIndex) => tabIndex !== '-1')) failures.push('provenance chart points create extra tab stops');
  if (keyboard?.dateBefore !== keyboard?.dateAfter) failures.push(`chart keyboard navigation changed the selected date from ${keyboard?.dateBefore ?? 'unknown'} to ${keyboard?.dateAfter ?? 'unknown'}`);
  if (result.file.includes('provenance-today')) {
    const recap = String(audit.todayRecap ?? '');
    const labels = (audit.todayPointLabels ?? []).join('\n');
    if (!recap.includes('watch-a') || !recap.includes('watch-b')) failures.push('today recap hides measurement provenance');
    if (!hasConflictWord(recap)) failures.push('today recap does not expose conflicting step provenance');
    if (!labels.includes('watch-a') || !labels.includes('watch-b')) failures.push('today accessible step points omit source provenance');
    if (!labels.includes(': 0 ')) failures.push('today accessible step points do not preserve explicit zero');
    if (/1[,.\s]?600/.test(labels)) failures.push('today appears to sum equal step totals from two sources');
  }
  if (result.file.includes('provenance-fitness')) {
    const rows = audit.fitnessStepRows ?? [];
    const text = rowsText(rows);
    if (rows.length !== 7) failures.push('fitness provenance exact table does not cover seven civil days');
    if (rows.some((row) => row.length !== 3)) failures.push('fitness provenance exact table lacks an accessible source column');
    expectRowValue(rows, 1, '900', 'fitness revised-step');
    expectRowValue(rows, 2, '800', 'fitness equal-source-step');
    expectRowValue(rows, 3, '0', 'fitness explicit-zero-step');
    if ((rows[4]?.[1] ?? '').includes('500')) failures.push('fitness renders malformed provenance as a measurement');
    if (/700|900/.test(rows[6]?.[1] ?? '')) failures.push('fitness chooses one side of conflicting step sources');
    if (!String(rows[6]?.[2] ?? '').includes('watch-a') || !String(rows[6]?.[2] ?? '').includes('watch-b')) failures.push('fitness conflict row hides either source');
    if (/1[,.\s]?600|1[,.\s]?400/.test(text)) failures.push('fitness appears to sum duplicate or conflicting step rows');
    if (!String(audit.fitnessCount ?? '').trim().startsWith('2')) failures.push('fitness revised exercise record is counted twice');
    if (/10/.test(String(audit.fitnessDuration ?? ''))) failures.push('fitness duration appears to double-count the superseded exercise revision');
    if (!String(audit.workoutText ?? '').includes('watch-a') || !String(audit.workoutText ?? '').includes('phone-a')) failures.push('fitness workout list hides exact exercise provenance');
    if (!String(audit.fitnessRecap ?? '').includes('watch-a') || !String(audit.fitnessRecap ?? '').includes('phone-a')) failures.push('fitness recap hides measurement provenance');
  }
  if (result.file.includes('provenance-sleep')) {
    const rows = audit.sleepRows ?? [];
    const text = rowsText(rows);
    if (rows.length !== 7) failures.push('sleep provenance exact table does not cover seven civil days');
    if (rows.some((row) => row.length !== 3)) failures.push('sleep provenance exact table lacks an accessible source column');
    expectRowValue(rows, 5, '450', 'sleep revised-plus-nap');
    expectRowValue(rows, 3, '410', 'sleep offset-boundary');
    if (/400|390/.test(rows[0]?.[1] ?? '')) failures.push('sleep unknown-timezone rows are shown as measurements');
    if (/420|390|810/.test(rows[6]?.[1] ?? '')) failures.push('sleep overlapping sources are summed or one side is preferred');
    if (!String(rows[6]?.[2] ?? '').includes('watch-a') || !String(rows[6]?.[2] ?? '').includes('watch-b')) failures.push('sleep conflict row hides either overlapping source');
    if (/810|840/.test(text)) failures.push('sleep duration appears to double-count overlapping or revised records');
    if ((audit.hypnogramSegmentCount ?? -1) !== 0) failures.push('sleep conflict still renders one source as detailed truth');
    if (!hasConflictWord(audit.sleepEmptyText) && !hasConflictWord(audit.sleepRecap) && !hasConflictWord(audit.sleepHero)) failures.push('sleep overlapping conflict is not explicit');
    if (/no sleep duration data in this range/i.test(String(audit.sleepHero ?? ''))) failures.push('sleep conflict is mislabeled as an empty range');
    if ((audit.sleepNights ?? '') !== '2/7') failures.push('sleep measured-night count does not exclude conflict and unknown-timezone coverage');
    if (!String(audit.sleepRecap ?? '').includes('watch-a') || !String(audit.sleepRecap ?? '').includes('watch-b')) failures.push('sleep recap hides conflicting source provenance');
  }
  if (result.file.includes('provenance-health')) {
    const rows = audit.healthRows ?? [];
    if (rows.length !== 7) failures.push('health provenance exact table does not cover seven civil days');
    if (rows.some((row) => row.length !== 3)) failures.push('health provenance exact table lacks an accessible source column');
    expectRowValue(rows, 1, '64', 'health revised pulse');
    expectRowValue(rows, 2, '63', 'health equal-source pulse');
    expectRowValue(rows, 3, '0', 'health explicit-zero pulse');
    if ((rows[4]?.[1] ?? '').includes('500')) failures.push('health renders malformed provenance as a measurement');
    if (/62|64/.test(rows[6]?.[1] ?? '')) failures.push('health chooses one side of conflicting pulse sources');
    if (!String(rows[6]?.[2] ?? '').includes('watch-a') || !String(rows[6]?.[2] ?? '').includes('watch-b')) failures.push('health conflict row hides either source');
    if (!(audit.healthPointLabels ?? []).join('\n').includes('watch-a')) failures.push('health accessible chart points omit provenance');
  }
  return failures;
}

function evaluateNormalizationResult(result) {
  const audit = result.normAudit ?? {};
  const failures = [];
  const closeEnough = (actual, expected) => Math.abs((actual ?? 0) - expected) <= 2;
  const checkSparseTrend = (name, trend) => {
    if ((trend?.pointCount ?? 0) !== 3) failures.push(`${name} sparse fixture did not render exactly three measured days`);
    if ((trend?.pathSegments ?? 0) !== 3) failures.push(`${name} sparse fixture does not break the line at missing gaps`);
    const viewBoxWidth = trend?.viewBoxWidth || 380;
    const trendXs = [48, 48 + (viewBoxWidth - 64) / 2, viewBoxWidth - 16];
    const xs = trend?.pointCx ?? [];
    for (let index = 0; index < trendXs.length; index += 1) {
      if (!closeEnough(xs[index], trendXs[index])) failures.push(`${name} point ${index + 1} is compressed away from its civil-date position`);
    }
  };
  if (result.file.includes('normalization-today')) {
    const today = audit.today ?? {};
    if ((today.pointCount ?? 0) !== 3) failures.push('today sparse steps did not render exactly three measured days');
    if ((today.pathSegments ?? 0) !== 3) failures.push('today sparkline does not break at missing gaps');
    for (const [index, expected] of [[0, 14], [1, 152], [2, 288]]) {
      if (!closeEnough((today.pointCx ?? [])[index], expected)) failures.push(`today point ${index + 1} is compressed away from its civil-date position`);
    }
    if (!String(today.aria ?? '').includes('3 measurements')) failures.push('today sparkline aria omits measured-day count');
    if (!String(today.aria ?? '').includes('3 missing') || !String(today.aria ?? '').includes('1 unavailable')) failures.push('today sparkline aria omits missing or invalid-day counts');
  }
  if (result.file.includes('normalization-fitness')) {
    checkSparseTrend('fitness steps', audit.fitness);
    const rows = audit.fitness?.tableRows ?? [];
    const text = rows.join('\n').toLowerCase();
    if (rows.length !== 7) failures.push('fitness exact table does not cover the full week');
    if (!text.includes('invalid source rows')) failures.push('fitness exact table omits invalid-day reason');
    if (!text.includes('no data')) failures.push('fitness exact table omits missing days');
    for (const expected of ['1,000', '1,411', '1,822']) {
      if (!text.includes(expected)) failures.push(`fitness exact table does not prefer total step sum ${expected}`);
    }
    for (const wrongAverage of ['100', '141', '182']) {
      if (text.includes(` ${wrongAverage}`)) failures.push(`fitness exact table uses step average ${wrongAverage} instead of total sum`);
    }
    const recap = String(audit.fitnessRecap ?? '').toLowerCase();
    if (!recap.includes('measured') || !recap.includes('missing') || !recap.includes('invalid')) failures.push('fitness duration coverage omits measured/missing/invalid counts');
  }
  if (result.file.includes('normalization-sleep')) {
    checkSparseTrend('sleep duration', audit.sleep);
    const rows = audit.sleep?.tableRows ?? [];
    const text = rows.join('\n').toLowerCase();
    if (rows.length !== 7) failures.push('sleep exact table does not cover the full week');
    if (!text.includes('partial coverage')) failures.push('sleep exact table omits partial multi-session coverage');
    if (!text.includes('invalid sleep duration rows')) failures.push('sleep exact table omits invalid-day reason');
    if (!text.includes('no data')) failures.push('sleep exact table omits missing days');
    const recap = String(audit.sleepRecap ?? '').toLowerCase();
    if ((audit.sleepNights ?? '') !== '3/7') failures.push('sleep hero night count does not reflect measured civil-day coverage');
    if (!recap.includes('multi-session days aggregated')) failures.push('sleep recap omits documented multi-session aggregation');
    if (!recap.includes('partial') || !recap.includes('invalid')) failures.push('sleep recap omits partial/invalid coverage');
    if ((audit.hypnogramSegmentCount ?? 0) < 6) failures.push('sleep hypnogram did not render valid neighboring and unknown/out-of-bed stages');
    if (audit.hypnogramHostTabIndex !== '0') failures.push('sleep hypnogram container is not the single keyboard entry stop');
    if ((audit.hypnogramSegmentTabIndexes ?? []).some((value) => value !== '-1')) failures.push('sleep hypnogram segments remain individual tab stops');
    const hypnoNav = audit.hypnogramKeyboard ?? {};
    if (hypnoNav.first !== 0 || hypnoNav.end !== (audit.hypnogramSegmentCount ?? 0) - 1 || hypnoNav.home !== 0 || !hypnoNav.activeIsSegment) failures.push('sleep hypnogram Arrow/Home/End navigation failed');
    const hypnoExact = String(hypnoNav.firstExact ?? '');
    if (!hypnoExact.includes('·') || hypnoExact.includes('Hover or focus')) failures.push('sleep hypnogram keyboard focus lacks exact announcement');
    if (!String(audit.hypnogramText ?? '').toLowerCase().includes('out of bed') || !String(audit.hypnogramText ?? '').toLowerCase().includes('unknown')) failures.push('sleep hypnogram omits explicit out-of-bed or unknown rows');
  }
  return failures;
}

function evaluateUxResult(result) {
  const audit = result.uxAudit ?? {};
  const failures = [];
  const tableText = (audit.tableRows ?? []).join('\n').toLowerCase();
  const emptyText = String(audit.emptyText ?? '').toLowerCase();
  const coverage = String(audit.coverageText ?? '').toLowerCase();
  const exact = String(audit.focusExactOutput ?? '');
  if (audit.unitChip !== 'bpm') failures.push('unit chip is not bpm');
  if (!String(audit.chartAria ?? '').includes('bpm')) failures.push('chart aria does not include unit');
  if ((audit.pointCount ?? 0) > 0) {
    if (audit.chartTabIndex !== '0') failures.push('chart container is not the single keyboard entry stop');
    if ((audit.pointTabIndexes ?? []).some((value) => value !== '-1')) failures.push('chart points remain individual tab stops');
    if (!audit.keyboardFocusPoint) failures.push('keyboard focus did not reach a chart point');
    if (!exact.includes('bpm') || !exact.includes(':')) failures.push('focused exact value lacks date/unit');
    if ((audit.focusStrokeWidth ?? 0) < 2 || audit.focusStroke === audit.surfaceColor) failures.push('keyboard focus ring is not visible');
    if ((audit.hostFocusOutlineWidth ?? 0) < 2) failures.push('chart container keyboard focus outline is not visible');
    if (!(audit.hoverExactOutput ?? '').includes(audit.unitChip ?? '\u0000')) failures.push('hover exact value lacks unit');
    if ((audit.pointerExactOutput ?? '') !== (audit.hoverExactOutput ?? '')) failures.push('pointer exact value differs from hover parity output');
    if ((audit.firstPointTitle ?? '') !== (audit.hoverExactOutput ?? '')) failures.push('hover tooltip title differs from exact output');
    if ((audit.focusAria ?? '') !== (audit.focusExactOutput ?? '')) failures.push('point accessible name differs from exact output');
    if ((audit.pointCount ?? 0) > 1) {
      const nav = audit.arrowNavigation ?? {};
      if (!((nav.before ?? -1) === 0 && (nav.after ?? -1) === 1)) failures.push('ArrowRight does not move chart focus to the next point');
      if ((nav.end ?? -1) !== (audit.pointCount - 1) || (nav.home ?? -1) !== 0) failures.push('Home/End do not move chart focus to boundary points');
    }
  }
  if (result.scenario === 'empty') {
    if (audit.pointCount !== 0) failures.push('empty scenario rendered points');
    if (!emptyText.includes('no measurements')) failures.push('empty scenario lacks explicit empty copy');
    if ((audit.tableRows ?? []).length !== 7) failures.push('empty exact table does not cover the full week');
    if (!tableText.includes('no data')) failures.push('empty exact table omits missing-day reasons');
    if (String(audit.chartAria ?? '').includes('0 measurements') === false) failures.push('empty chart aria omits zero measurement count');
    if (Math.max(...(audit.missingValueFontSizes ?? [0])) > 21) failures.push('empty metric value typography is oversized');
  }
  if (result.scenario === 'conflict') {
    if (audit.pointCount !== 0) failures.push('conflict-only scenario rendered points');
    if (!coverage.includes('conflicting rows')) failures.push('conflict coverage missing');
    if (!emptyText.includes('conflict')) failures.push('conflict empty state is indistinguishable from missing');
    if ((audit.tableRows ?? []).length !== 7) failures.push('conflict exact table does not cover the full week');
    if (!tableText.includes('conflicting source rows')) failures.push('conflict exact table omits conflict reason');
    if (!tableText.includes('no data')) failures.push('conflict exact table omits missing-day reasons');
    if (!String(audit.chartAria ?? '').includes('1 unavailable')) failures.push('conflict chart aria omits unavailable-day count');
    if (Math.max(...(audit.missingValueFontSizes ?? [0])) > 21) failures.push('conflict metric value typography is oversized');
  }
  if (result.scenario === 'zero-missing') {
    if (!tableText.includes('0')) failures.push('true zero missing from exact table');
    if (!tableText.includes('no data')) failures.push('missing rows missing from exact table');
    if ((audit.pathSegments ?? 0) < 1) failures.push('missing-aware path absent');
  }
  if (result.scenario === 'one-point') {
    if (audit.pointCount !== 1) failures.push('one-point scenario did not render exactly one point');
    if (!tableText.includes('no data')) failures.push('one-point exact table omits missing calendar days');
    if ((audit.tableRows ?? []).length !== 7) failures.push('one-point exact table does not cover the full week');
    if (!String(audit.chartAria ?? '').includes('6 missing')) failures.push('one-point chart aria omits missing-day count');
    const expectedRightX = result.width >= 1000 ? 624 : 364;
    if (Math.abs((audit.pointCx?.[0] ?? 0) - expectedRightX) > 2) failures.push('one-point latest measurement is not positioned at the latest date');
  }
  if (result.scenario === 'sparse-multi') {
    if ((audit.pathSegments ?? 0) < 2) failures.push('multi-period sparse series does not break at gaps');
    if (!tableText.includes('no data')) failures.push('multi-period exact table omits missing calendar days');
    if ((audit.tableRows ?? []).length !== 30) failures.push('multi-period exact table does not cover the full month');
    if (!String(audit.chartAria ?? '').includes('16 missing')) failures.push('multi-period chart aria omits missing-day count');
  }
  return failures;
}

function evaluateResilienceResult(result) {
  const audit = result.resilienceAudit ?? {};
  const failures = [];
  const cards = new Map((audit.cards ?? []).map((card) => [card.id, card]));
  const lower = (value) => String(value ?? '').toLowerCase();
  const hasFailureLanguage = (value) => /request failed|failed|запрос|не удался|недоступ/.test(lower(value));
  const axeViolations = result.axeViolations ?? [];
  if (axeViolations.length) failures.push(`axe violations: ${axeViolations.map((violation) => `${violation.id}(${violation.impact}:${violation.nodes})`).join(', ')}`);
  const validNumber = (value) => /^[\d\s,.]+/.test(String(value ?? '').trim()) && !String(value ?? '').includes('—');
  if (result.width <= 820) {
    if (audit.syncWhiteSpace !== 'normal') failures.push('mobile sync status still truncates instead of wrapping');
  }
  if (result.scenario === 'partial-health' || result.scenario === 'rate-limited') {
    const resting = cards.get('resting-hr') ?? {};
    const hrv = cards.get('hrv') ?? {};
    const spo2 = cards.get('spo2') ?? {};
    const weight = cards.get('weight') ?? {};
    if (!resting.retryVisible) failures.push('failed resting-heart card lacks visible retry');
    if (!hasFailureLanguage(resting.meta)) failures.push('failed resting-heart card lacks explicit error state');
    if (weight.retryVisible || !validNumber(weight.value)) failures.push('valid neighboring weight card was not preserved');
    if (!validNumber(spo2.value)) failures.push('valid neighboring oxygen card was not preserved');
    if ((audit.detailRows ?? []).length !== 7) failures.push('failed detail chart does not expose all civil-day rows');
    if (!hasFailureLanguage(audit.detailStatus)) failures.push('detail status does not distinguish request failure from missing data');
    if (!hasFailureLanguage(audit.detailChartText)) failures.push('detail chart empty state is ordinary no-data rather than request failure');
    if (result.scenario === 'partial-health' && !hrv.retryVisible) failures.push('malformed-200 HRV card lacks visible retry');
  }
  if (result.scenario === 'partial-today') {
    for (const id of ['activity', 'heart', 'distance', 'workouts']) {
      if (!cards.get(id)?.retryVisible) failures.push(`summary failure did not expose retry on ${id}`);
    }
    if ((audit.stepPointCount ?? 0) < 1) failures.push('valid step-history neighbor was not preserved during summary failure');
    if (audit.errorVisible) failures.push('partial failure incorrectly replaced the whole page with global error state');
    if (!/step history|история шагов/.test(lower(audit.todayRecap))) failures.push('today recap omits independent step-history status');
    if (!/summary|дн/.test(lower(audit.todayRecap))) failures.push('today recap omits selected-day summary status');
  }
  if (result.scenario === 'retry-zero') {
    const before = new Map((audit.before?.cards ?? []).map((card) => [card.id, card]));
    const activity = cards.get('activity') ?? {};
    if (!before.get('activity')?.retryVisible) failures.push('initial summary failure did not expose activity retry');
    if (activity.retryVisible) failures.push('successful retry leaves retry visible');
    if (String(activity.value).trim() !== '0') failures.push('successful retry does not preserve known zero as zero');
    if ((audit.stepPointCount ?? 0) < 1) failures.push('retry-zero scenario lost valid step history');
  }
  if (result.scenario === 'retry-health') {
    const before = new Map((audit.before?.cards ?? []).map((card) => [card.id, card]));
    const resting = cards.get('resting-hr') ?? {};
    if (!before.get('resting-hr')?.retryVisible) failures.push('initial metric failure did not expose card retry');
    if (resting.retryVisible) failures.push('successful metric retry leaves retry visible');
    if (String(resting.value).trim() !== '0') failures.push('successful metric retry does not preserve known zero as zero');
    if ((audit.detailRows ?? []).length !== 7) failures.push('successful metric retry lacks exact civil-day table');
    const motionText = String(audit.motionTransition ?? '');
    const motionSeconds = motionText.endsWith('ms') ? Number.parseFloat(motionText) / 1000 : Number.parseFloat(motionText);
    if (motionText !== 'none' && !(Number.isFinite(motionSeconds) && motionSeconds <= 0.001001)) failures.push(`reduced motion transition is not suppressed: ${audit.motionTransition}`);
  }
  if (result.scenario === 'wrong-date') {
    const activity = cards.get('activity') ?? {};
    if (!activity.retryVisible) failures.push('wrong-date summary did not expose card retry');
    if ((audit.stepPointCount ?? 0) < 1) failures.push('wrong-date summary failure lost valid neighboring step history');
    if (!String(audit.todayRecap ?? '').includes('summary request failed')) failures.push('wrong-date summary is not explicit in the recap');
    if (String(audit.todayRecap ?? '').includes('999,999') || String(audit.todayRecap ?? '').includes('999999')) failures.push('wrong-date summary data was rendered for the selected day');
    if (audit.errorVisible) failures.push('wrong-date partial failure incorrectly shows global error');
  }
  if (result.scenario === 'partial-fitness') {
    if (!audit.fitnessExerciseRetryVisible) failures.push('fitness exercise failure lacks visible section retry');
    if (!hasFailureLanguage(audit.fitnessWorkoutText)) failures.push('fitness exercise failure is not explicit in workout list');
    if ((audit.fitnessStepPointCount ?? 0) < 1) failures.push('fitness exercise failure wiped valid neighboring step history');
    if (audit.fitnessErrorVisible) failures.push('single fitness exercise failure incorrectly shows global page error');
    if (!hasFailureLanguage(audit.fitnessRecap)) failures.push('fitness recap omits explicit exercise/summary failure state');
    if (!/sync status unavailable|статус синхронизации/i.test(String(audit.fitnessSource ?? ''))) failures.push('fitness device failure is indistinguishable from source freshness');
  }
  if (result.scenario === 'partial-fitness-steps') {
    if (!audit.fitnessStepRetryVisible) failures.push('fitness step-history failure lacks visible chart retry');
    if (!hasFailureLanguage(audit.fitnessStepChartText)) failures.push('fitness step failure is not explicit in chart');
    if (!/workout|трениров/i.test(lower(audit.fitnessCount))) failures.push('fitness step failure wiped valid neighboring workout list');
    if (hasFailureLanguage(audit.fitnessWorkoutText)) failures.push('valid workout list incorrectly shows exercise failure');
    if (audit.fitnessErrorVisible) failures.push('single fitness step failure incorrectly shows global page error');
  }
  if (result.scenario === 'fitness-retry') {
    if (!audit.before?.fitnessExerciseRetryVisible) failures.push('initial fitness exercise failure did not expose retry');
    if (audit.fitnessExerciseRetryVisible) failures.push('successful fitness exercise retry leaves retry visible');
    if (!/No workouts|Нет тренировок/i.test(String(audit.fitnessCount ?? ''))) failures.push('successful empty exercise retry is not distinguished as valid empty');
    if (!/Selected-date steps[\s\S]*0 steps|Шаги за выбранную дату[\s\S]*0 steps/i.test(String(audit.fitnessRecap ?? ''))) failures.push('fitness retry scenario does not preserve selected-date true zero steps');
  }
  if (result.scenario === 'fitness-step-retry') {
    if (!audit.before?.fitnessStepRetryVisible) failures.push('initial fitness bad200 step failure did not expose chart retry');
    if (audit.fitnessStepRetryVisible) failures.push('successful fitness step retry leaves retry visible');
    if ((audit.fitnessStepPointCount ?? 0) !== 1) failures.push('successful fitness step retry does not render the single measured zero day');
    const stepRows = audit.fitnessStepTableRows ?? [];
    if (!stepRows.some((row) => row[1] === '0')) failures.push('successful fitness step retry does not preserve known zero in the exact table');
    if (!/workout|трениров/i.test(lower(audit.fitnessCount))) failures.push('fitness step retry lost valid neighboring workout list');
  }
  if (result.scenario === 'fitness-stale-race') {
    if (!audit.before?.fitnessStepRetryVisible) failures.push('initial fitness bad200 step failure did not expose chart retry');
    if (!audit.raceNewDate) failures.push('fitness stale-race fixture did not record the newer date');
    if (!String(audit.fitnessRecap ?? '').includes(audit.raceNewDate ?? '\u0000')) failures.push('delayed stale fitness response overwrote the newer selected date');
    if ((audit.fitnessStepPointCount ?? 0) < 1) failures.push('fitness stale-race lost newer step history');
  }
  if (result.scenario === 'stale-race') {
    if (!audit.raceNewDate) failures.push('stale-race fixture did not record the newer date');
    if (!String(audit.todayRecap ?? '').includes(audit.raceNewDate ?? '\u0000')) failures.push('delayed stale summary overwrote the newer selected date');
    if (audit.errorVisible) failures.push('stale-race valid newer state incorrectly shows global error');
  }
  return failures;
}

const captureOnly = process.env.CAPTURE_ONLY;
const selectedCaptures = captureOnly ? captures.filter((capture) => capture[1].includes(captureOnly)) : captures;
if (!selectedCaptures.length) throw new Error(`CAPTURE_ONLY matched no captures: ${captureOnly}`);
const concurrency = Math.max(1, Number(process.env.CAPTURE_CONCURRENCY ?? 1) || 1);
const results = [];
for (let index = 0; index < selectedCaptures.length; index += concurrency) {
  results.push(...await Promise.all(selectedCaptures.slice(index, index + concurrency).map(([page, file, viewport, actions]) => capture(page, file, viewport, actions))));
}

if (process.env.CANVAS_PROVENANCE) {
  const matrix = results.map((result) => ({ ...result, failures: evaluateProvenanceResult(result) }));
  const passed = matrix.filter((result) => result.failures.length === 0).length;
  writeFileSync(path.join(outDir, 'provenance-matrix.json'), `${JSON.stringify({ passed, total: matrix.length, results: matrix }, null, 2)}\n`);
  console.log(`Provenance matrix ${passed}/${matrix.length} passed`);
  if (passed !== matrix.length) {
    for (const result of matrix.filter((entry) => entry.failures.length > 0).slice(0, 12)) {
      console.log(`${result.file}: ${result.failures.join('; ')}`);
    }
    process.exitCode = 1;
  }
}

if (process.env.CANVAS_NORMALIZATION) {
  const matrix = results.map((result) => ({ ...result, failures: evaluateNormalizationResult(result) }));
  const passed = matrix.filter((result) => result.failures.length === 0).length;
  writeFileSync(path.join(outDir, 'normalization-matrix.json'), `${JSON.stringify({ passed, total: matrix.length, results: matrix }, null, 2)}\n`);
  console.log(`Normalization matrix ${passed}/${matrix.length} passed`);
  if (passed !== matrix.length) {
    for (const result of matrix.filter((entry) => entry.failures.length > 0).slice(0, 12)) {
      console.log(`${result.file}: ${result.failures.join('; ')}`);
    }
    process.exitCode = 1;
  }
}

if (process.env.CANVAS_UX_MATRIX) {
  const matrix = results.map((result) => ({ ...result, failures: evaluateUxResult(result) }));
  const passed = matrix.filter((result) => result.failures.length === 0).length;
  writeFileSync(path.join(outDir, 'ux-matrix.json'), `${JSON.stringify({ passed, total: matrix.length, results: matrix }, null, 2)}\n`);
  console.log(`UX matrix ${passed}/${matrix.length} passed`);
  if (passed !== matrix.length) {
    for (const result of matrix.filter((entry) => entry.failures.length > 0).slice(0, 12)) {
      console.log(`${result.file}: ${result.failures.join('; ')}`);
    }
    process.exitCode = 1;
  }
}

if (process.env.CANVAS_RESILIENCE) {
  const matrix = results.map((result) => ({ ...result, failures: evaluateResilienceResult(result) }));
  const passed = matrix.filter((result) => result.failures.length === 0).length;
  writeFileSync(path.join(outDir, 'resilience-matrix.json'), `${JSON.stringify({ passed, total: matrix.length, results: matrix }, null, 2)}\n`);
  console.log(`Resilience matrix ${passed}/${matrix.length} passed`);
  if (passed !== matrix.length) {
    for (const result of matrix.filter((entry) => entry.failures.length > 0).slice(0, 12)) {
      console.log(`${result.file}: ${result.failures.join('; ')}`);
    }
    process.exitCode = 1;
  }
}
