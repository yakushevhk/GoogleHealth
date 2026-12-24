import type { APIRoute } from 'astro';
import { confirmationError, invalidateReadCache, json, jsonError, readJson } from '@lib/api-utils';
import { ghCreate } from '@lib/gh-client';
import { isDataType } from '@lib/gh-types';

/** Valid RFC3339 timestamp (client normally sends the result of toISOString). */
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const validIso = (v: unknown): v is string => {
  if (typeof v !== 'string') return false;
  const m = ISO_RE.exec(v);
  if (!m) return false;
  const [, ys, ms, ds, hh, mm, ss] = m;
  if (Number(hh) > 23 || Number(mm) > 59 || Number(ss) > 59) return false;
  const year = Number(ys), month = Number(ms), day = Number(ds);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day >= 1 && day <= daysInMonth && !Number.isNaN(Date.parse(v));
};

const UTC_OFFSET_RE = /^[+-]?\d+(?:\.\d{1,9})?s$/;

export const POST: APIRoute = async ({ request }) => {
  try {
    const payload = await readJson<{
      action?: string;
      dataType?: string;
      body?: unknown;
      weightKg?: unknown;
      startTime?: string;
      endTime?: string;
      exerciseType?: string;
      mealType?: string;
      foodDisplayName?: string;
      energyKcal?: unknown;
      amountMilliliters?: unknown;
      timestamp?: string;
      utcOffset?: string;
    }>(request);
    const confirmation = confirmationError(payload as Record<string, unknown>);
    if (confirmation) return confirmation;
    const { action, dataType, body, weightKg, startTime, endTime, exerciseType, mealType, foodDisplayName, energyKcal, amountMilliliters, timestamp, utcOffset } = payload;

    const offset = utcOffset || '0s';
    if (!UTC_OFFSET_RE.test(offset)) {
      return json({ error: 'utcOffset must be a duration string like "0s", "3600s", or "-10800s"' }, 400);
    }

    if (action === 'raw_create') {
      if (!dataType || !body) {
        return json({ error: 'Missing dataType or body' }, 400);
      }
      if (!isDataType(dataType)) {
        return json({ error: `Unknown data type: ${dataType}` }, 400);
      }
      const res = await ghCreate(dataType, body);
      invalidateReadCache();
      return json({ success: true, response: res });
    }

    if (action === 'add_weight') {
      if (!weightKg) return json({ error: 'Missing weightKg' }, 400);
      const kg = Number(weightKg);
      if (!Number.isFinite(kg) || kg <= 0 || kg > 500) {
        return json({ error: 'weightKg must be a number between 0 and 500' }, 400);
      }
      if (timestamp !== undefined && !validIso(timestamp)) {
        return json({ error: 'timestamp must be a valid date' }, 400);
      }
      const time = timestamp || new Date().toISOString();
      const createBody = {
        weight: {
          sampleTime: { physicalTime: time, utcOffset: offset },
          weightGrams: Math.round(kg * 1000)
        }
      };
      const res = await ghCreate('weight', createBody);
      invalidateReadCache();
      return json({ success: true, response: res });
    }

    if (action === 'add_hydration') {
      if (startTime !== undefined && startTime !== '' && !validIso(startTime)) {
        return json({ error: 'startTime must be a valid date' }, 400);
      }
      if (endTime !== undefined && endTime !== '' && !validIso(endTime)) {
        return json({ error: 'endTime must be a valid date' }, 400);
      }
      const start = startTime || new Date().toISOString();
      let end = endTime || start;
      if (start === end) {
        end = new Date(new Date(start).getTime() + 60000).toISOString();
      }
      if (new Date(start) >= new Date(end)) {
        return json({ error: 'endTime must be after startTime' }, 400);
      }
      const amount = amountMilliliters === undefined || amountMilliliters === null || amountMilliliters === '' ? 250 : Number(amountMilliliters);
      if (!Number.isFinite(amount) || amount < 0 || amount > 100000) {
        return json({ error: 'amountMilliliters must be a finite number between 0 and 100000' }, 400);
      }
      const createBody = {
        hydrationLog: {
          amountConsumed: { milliliters: amount },
          interval: { startTime: start, startUtcOffset: offset, endTime: end, endUtcOffset: offset }
        }
      };
      const res = await ghCreate('hydration-log', createBody);
      invalidateReadCache();
      return json({ success: true, response: res });
    }

    if (action === 'add_sleep') {
      if (!startTime || !endTime) return json({ error: 'Missing startTime or endTime' }, 400);
      if (!validIso(startTime) || !validIso(endTime)) {
        return json({ error: 'startTime/endTime must be valid dates' }, 400);
      }
      if (new Date(startTime) >= new Date(endTime)) {
        return json({ error: 'endTime must be after startTime' }, 400);
      }
      // Note: the API rejects a `title` field on sleep — intentionally not sent.
      const sleepObj: Record<string, unknown> = {
        interval: { startTime, startUtcOffset: offset, endTime, endUtcOffset: offset }
      };
      const res = await ghCreate('sleep', { sleep: sleepObj });
      invalidateReadCache();
      return json({ success: true, response: res });
    }

    if (action === 'add_exercise') {
      if (!exerciseType || !startTime || !endTime) return json({ error: 'Missing exerciseType, startTime or endTime' }, 400);
      if (!validIso(startTime) || !validIso(endTime)) {
        return json({ error: 'startTime/endTime must be valid dates' }, 400);
      }
      if (new Date(startTime) >= new Date(endTime)) {
        return json({ error: 'endTime must be after startTime' }, 400);
      }
      const upperExerciseType = String(exerciseType).toUpperCase();
      const displayName = upperExerciseType.split('_').filter(Boolean).map((part) => part[0] + part.slice(1).toLowerCase()).join(' ');
      // Note: the API rejects a legacy `title` field; current schema marks displayName/metricsSummary required.
      const exerciseObj: Record<string, unknown> = {
        exerciseType: upperExerciseType,
        displayName,
        metricsSummary: {},
        interval: { startTime, startUtcOffset: offset, endTime, endUtcOffset: offset }
      };
      const res = await ghCreate('exercise', { exercise: exerciseObj });
      invalidateReadCache();
      return json({ success: true, response: res });
    }

    if (action === 'add_nutrition') {
      const validMeals = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'];
      // String(): a non-string mealType (number/object) must not cause a 500 error.
      const meal = String(mealType || '').toUpperCase();
      if (!validMeals.includes(meal)) {
        return json({ error: 'mealType must be BREAKFAST, LUNCH, DINNER, or SNACK' }, 400);
      }
      if (startTime !== undefined && startTime !== '' && !validIso(startTime)) {
        return json({ error: 'startTime must be a valid date' }, 400);
      }
      if (endTime !== undefined && endTime !== '' && !validIso(endTime)) {
        return json({ error: 'endTime must be a valid date' }, 400);
      }
      const start = startTime || new Date().toISOString();
      let end = endTime || start;
      if (start === end) {
        end = new Date(new Date(start).getTime() + 1800000).toISOString();
      }
      if (new Date(start) >= new Date(end)) {
        return json({ error: 'endTime must be after startTime' }, 400);
      }
      if (!foodDisplayName || !foodDisplayName.trim()) {
        return json({ error: 'foodDisplayName is required for a nutrition log' }, 400);
      }
      const nutritionLog: Record<string, unknown> = {
        interval: { startTime: start, startUtcOffset: offset, endTime: end, endUtcOffset: offset },
        mealType: meal,
        foodDisplayName: foodDisplayName.trim()
      };
      if (energyKcal !== undefined && energyKcal !== null && energyKcal !== '') {
        const kcal = Number(energyKcal);
        if (!Number.isFinite(kcal) || kcal < 0 || kcal > 100000) {
          return json({ error: 'energyKcal must be a finite number between 0 and 100000' }, 400);
        }
        nutritionLog.energy = { kcal };
      }
      const createBody = { nutritionLog };
      const res = await ghCreate('nutrition-log', createBody);
      invalidateReadCache();
      return json({ success: true, response: res });
    }

    return json({ error: `Unknown action: ${action}` }, 400);
  } catch (e) {
    return jsonError(e);
  }
};
