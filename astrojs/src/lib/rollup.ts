/**
 * Google dailyRollUp helper which respects upstream range limits.
 * Heart-rate-like types are capped at 14 days and the rest at 90; arbitrary
 * dashboard ranges are split into independent chunks and concatenated in order.
 */
import { addDays } from './filters';
import { ghDailyRollUp } from './gh-client';
import { ROLLUP_14DAY_TYPES } from './gh-types';

export async function ghDailyRollUpRange(type: string, startDate: string, endExclusive: string) {
  const chunkDays = ROLLUP_14DAY_TYPES.includes(type) ? 14 : 90;
  const chunks: { startDate: string; endDate: string }[] = [];
  let cursor = startDate;
  while (cursor < endExclusive) {
    let chunkEnd = addDays(cursor, chunkDays);
    if (chunkEnd > endExclusive) chunkEnd = endExclusive;
    chunks.push({ startDate: cursor, endDate: chunkEnd });
    cursor = chunkEnd;
  }

  // Long flexible ranges can otherwise fan out into dozens of simultaneous
  // upstream requests (especially inside compare/insights). Three workers keep
  // latency reasonable without turning one UI action into a quota burst.
  const responses: Awaited<ReturnType<typeof ghDailyRollUp>>[] = new Array(chunks.length);
  let next = 0;
  const workerCount = Math.min(3, chunks.length);
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (next < chunks.length) {
      const index = next++;
      const chunk = chunks[index];
      responses[index] = await ghDailyRollUp(type, {
        startDate: chunk.startDate,
        endDate: chunk.endDate,
        windowSizeDays: 1,
      });
    }
  }));
  return responses.flatMap((resp) => resp.rollupDataPoints ?? []);
}
