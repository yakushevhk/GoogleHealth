/** Deterministic synthetic large-volume fixture shared by benchmark and browser evidence.
 * No upstream account, network, OAuth, personal data, or medical interpretation. */

export function mulberry32(seed) {
  return function random() {
    let t = seed += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function iso(ms) {
  return new Date(ms).toISOString();
}

export function civil(dayOffset, end = Date.UTC(2026, 2, 31)) {
  return new Date(end + dayOffset * 86400000).toISOString().slice(0, 10);
}

export function source(index) {
  return { name: `watch-${index % 2 ? 'b' : 'a'}`, displayName: `watch-${index % 2 ? 'b' : 'a'}` };
}

export function makeSteps(count, days, endDate) {
  const rows = [];
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  const occurrences = new Map();
  for (let i = 0; i < count; i++) {
    const rnd = mulberry32(hashString(`large-steps:${count}:${i}`));
    const previous = rows.at(-1);
    const overlapProbe = i === 1 && previous;
    const dayOffset = overlapProbe ? -Math.floor((endMs - Date.parse(`${previous.date}T00:00:00Z`)) / 86400000) : -Math.floor(rnd() * days);
    const date = overlapProbe ? previous.date : civil(dayOffset, endMs);
    const dayMs = Date.parse(`${date}T00:00:00Z`);
    const occurrence = occurrences.get(date) ?? 0;
    occurrences.set(date, occurrence + 1);
    // 240 disjoint two-minute coverage slots, spaced three minutes apart, cover a waking day. Additional rows reuse
    // the same slot and deterministic value, representing exact duplicate
    // overlapping coverage rather than additive double-counted measurements.
    const slot = occurrence % 240;
    const slotRnd = mulberry32(hashString(`large-step-slot:${date}:${slot}`));
    const edgeRnd = mulberry32(hashString(`large-step-edge:${date}:${slot}`));
    const startMinute = 6 * 60 + slot * 3;
    const durationMinute = 2;
    const slotMissing = edgeRnd() < 0.018;
    const explicitZero = !slotMissing && edgeRnd() < 0.022;
    const overlap = i === 0 || overlapProbe;
    const revised = i % 97 === 1 && previous;
    const exactDuplicate = i % 41 === 0 && previous;
    const row = exactDuplicate
      ? JSON.parse(JSON.stringify(previous))
      : {
        date,
        sum: slotMissing ? null : explicitZero ? 0 : 100 + Math.floor(slotRnd() * 900),
        start: overlap ? iso(dayMs + 8 * 3600000) : iso(dayMs + startMinute * 60000),
        end: overlap ? iso(dayMs + 9 * 3600000) : iso(dayMs + (startMinute + durationMinute) * 60000),
        recordName: `users/me/dataTypes/steps/dataPoints/large-${i}`,
        dataSource: source(i),
        updateTime: iso(dayMs + 9 * 3600000),
      };
    if (overlapProbe && !exactDuplicate) {
      row.sum = (previous.sum ?? 100) + 137;
    }
    if (revised && !exactDuplicate) {
      row.recordName = previous.recordName;
      row.updateTime = iso(Date.parse(previous.updateTime ?? `${date}T09:00:00Z`) + 3600000);
    }
    if (!exactDuplicate && i % 113 === 0) row.dataSource = 42;
    rows.push(row);
  }
  return rows;
}

export function makeSleep(count, days, endDate) {
  const rows = [];
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  const occurrences = new Map();
  for (let i = 0; i < count; i++) {
    const rnd = mulberry32(hashString(`large-sleep:${count}:${i}`));
    const previous = rows.at(-1);
    const overlapProbe = i === 1 && previous;
    const date = overlapProbe ? previous.date : civil(-Math.floor(rnd() * days), endMs);
    const dayMs = Date.parse(`${date}T00:00:00Z`);
    const occurrence = occurrences.get(date) ?? 0;
    occurrences.set(date, occurrence + 1);
    // Six non-overlapping synthetic sleep windows per civil date; repeats are
    // exact same coverage/value submissions, while rare probe pairs conflict.
    const slot = occurrence % 6;
    const slotRnd = mulberry32(hashString(`large-sleep-slot:${date}:${slot}`));
    const edgeRnd = mulberry32(hashString(`large-sleep-edge:${date}:${slot}`));
    const startHour = slot;
    const durationMinutes = 45;
    const overlap = i === 0 || overlapProbe;
    const exactDuplicate = i % 43 === 0 && previous;
    const revised = i % 101 === 1 && previous;
    const row = exactDuplicate
      ? JSON.parse(JSON.stringify(previous))
      : {
        date,
        start: overlap ? iso(dayMs - 3600000) : iso(dayMs + startHour * 3600000),
        end: overlap ? iso(dayMs + 5 * 3600000) : iso(dayMs + startHour * 3600000 + durationMinutes * 60000),
        // March 2026 includes a DST transition in the month view; offsets are
        // deliberately mixed and sometimes malformed to exercise explicit states.
        startUtcOffset: i % 11 === 0 ? (date >= '2026-03-29' ? '7200s' : '3600s') : 'PT0S',
        endUtcOffset: i % 11 === 0 ? (date >= '2026-03-29' ? '7200s' : '3600s') : i % 13 === 0 ? 'bad' : 'PT0S',
        asleepMinutes: edgeRnd() < 0.025 ? null : 30 + Math.floor(slotRnd() * 15),
        recordName: `users/me/dataTypes/sleep/dataPoints/large-${i}`,
        dataSource: source(i),
        updateTime: iso(dayMs + 10 * 3600000),
      };
    if (overlapProbe && !exactDuplicate) {
      row.asleepMinutes = (previous.asleepMinutes ?? 30) + 17;
    }
    if (revised && !exactDuplicate) {
      row.recordName = previous.recordName;
      row.updateTime = iso(Date.parse(previous.updateTime ?? `${date}T10:00:00Z`) + 3600000);
    }
    if (!exactDuplicate && i % 127 === 0) row.dataSource = 42;
    rows.push(row);
  }
  return rows;
}

export function makeVitals(count, days, endDate, type = 'daily-heart-rate-variability') {
  const rows = [];
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  for (let i = 0; i < count; i++) {
    const rnd = mulberry32(hashString(`large-${type}:${count}:${i}`));
    const date = civil(-Math.floor(rnd() * days), endMs);
    rows.push({
      date,
      avg: type === 'weight' ? 70000 + Math.floor(rnd() * 12000) : 40 + Math.floor(rnd() * 60),
      recordName: `users/me/dataTypes/${type}/dataPoints/large-${i}`,
      dataSource: source(i),
      updateTime: iso(Date.parse(`${date}T08:00:00Z`)),
    });
  }
  return rows;
}

export function makeExercise(count, days, endDate) {
  const rows = [];
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  for (let i = 0; i < count; i++) {
    const rnd = mulberry32(hashString(`large-exercise:${count}:${i}`));
    const date = civil(-Math.floor(rnd() * days), endMs);
    const startMs = Date.parse(`${date}T07:00:00Z`) + Math.floor(rnd() * 10 * 3600000);
    const seconds = 900 + Math.floor(rnd() * 2700);
    rows.push({
      date,
      start: iso(startMs),
      end: iso(startMs + seconds * 1000),
      startUtcOffset: 'PT0S',
      endUtcOffset: 'PT0S',
      seconds,
      activeDuration: `${seconds}s`,
      type: i % 3 === 0 ? 'RUNNING' : i % 3 === 1 ? 'WALKING' : 'BIKING',
      name: `synthetic-${i}`,
      metrics: { distanceMillimeters: 1000000 + Math.floor(rnd() * 5000000) },
      metadata: {},
      recordName: `users/me/dataTypes/exercise/dataPoints/large-${i}`,
      dataSource: source(i),
      updateTime: iso(startMs + seconds * 1000),
    });
  }
  return rows;
}

export function makeFixture(count, days, endDate) {
  return {
    steps: makeSteps(count, days, endDate),
    sleep: makeSleep(Math.max(100, Math.floor(count / 10)), days, endDate),
    exercise: makeExercise(Math.max(20, Math.floor(count / 100)), days, endDate),
    hrv: makeVitals(Math.max(30, Math.floor(count / 50)), days, endDate, 'daily-heart-rate-variability'),
    rhr: makeVitals(Math.max(30, Math.floor(count / 50)), days, endDate, 'daily-resting-heart-rate'),
    spo2: makeVitals(Math.max(30, Math.floor(count / 50)), days, endDate, 'daily-oxygen-saturation'),
    weight: makeVitals(Math.max(20, Math.floor(count / 100)), days, endDate, 'weight'),
    kcal: makeVitals(Math.max(30, Math.floor(count / 50)), days, endDate, 'active-energy-burned'),
    hrvSamples: Array.from({ length: Math.max(50, Math.floor(count / 100)) }, (_, i) => ({
      time: iso(Date.parse(`${endDate}T00:00:00Z`) - Math.floor((i * 997) % (days * 86400)) * 1000),
      value: 35 + (i * 17) % 70,
    })),
  };
}
