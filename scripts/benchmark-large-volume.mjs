#!/usr/bin/env node
/** Deterministic large synthetic measurement benchmark.
 * Uses only generated records; no upstream account, network, OAuth, or health data. */
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { mkdirSync, writeFileSync } from 'node:fs';

const require = createRequire(new URL('../astrojs/package.json', import.meta.url));
const { createServer } = require('vite');

const outPath = process.env.BENCH_OUT || '/tmp/googlehealth-large-volume-benchmark.json';
const sizes = (process.env.BENCH_SIZES || '1000,10000,50000').split(',').map((v) => Number(v.trim())).filter(Number.isFinite);

import { makeSteps, makeSleep } from './large-volume-fixture.mjs';

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];
}
function measure(fn, repeats) {
  const times = [];
  let result;
  let cpuMs = null;
  let rssDeltaBytes = null;
  for (let i = 0; i < repeats; i++) {
    const beforeCpu = process.cpuUsage();
    const beforeRss = process.memoryUsage().rss;
    const start = performance.now();
    result = fn();
    times.push(performance.now() - start);
    const cpu = process.cpuUsage(beforeCpu);
    cpuMs = (cpu.user + cpu.system) / 1000;
    rssDeltaBytes = process.memoryUsage().rss - beforeRss;
  }
  return {
    p50Ms: percentile(times, 0.5),
    p95Ms: percentile(times, 0.95),
    minMs: Math.min(...times),
    maxMs: Math.max(...times),
    cpuMs,
    rssDeltaBytes,
    result,
  };
}

const vite = await createServer({
  root: new URL('../astrojs', import.meta.url).pathname,
  resolve: { alias: { '@lib': new URL('../astrojs/src/lib', import.meta.url).pathname } },
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'silent',
});
try {
  const correctness = await vite.ssrLoadModule('/src/lib/canvas/measurement-correctness.ts');
  const exportsLib = await vite.ssrLoadModule('/src/lib/exports.ts');
  const runs = [];
  for (const count of sizes) {
    for (const [label, days] of [['day', 1], ['week', 7], ['month', 30]]) {
      const steps = makeSteps(count, days, '2026-03-31');
      const sleep = makeSleep(Math.max(100, Math.floor(count / 10)), days, '2026-03-31');
      const stepRun = measure(() => correctness.normalizeCivilSeries(steps, days, '2026-03-31', 'total'), count >= 50000 ? 3 : 5);
      const sleepRun = measure(() => correctness.normalizeSleepDurationSeries(sleep, days, '2026-03-31'), count >= 50000 ? 3 : 5);
      const canonicalRowsRun = measure(() => exportsLib.canonicalSeriesExportRows(steps, days, '2026-03-31', 'steps', 'total'), count >= 50000 ? 3 : 5);
      const exportRun = measure(() => exportsLib.toCsv(canonicalRowsRun.result), 3);
      const exportJsonRun = measure(() => exportsLib.toJson(canonicalRowsRun.result, false), 3);
      if (count === 1000 && label === 'month' && process.env.BENCH_ARTIFACT_DIR) {
        mkdirSync(process.env.BENCH_ARTIFACT_DIR, { recursive: true });
        writeFileSync(`${process.env.BENCH_ARTIFACT_DIR}/large-volume-steps-1000-month.csv`, exportRun.result);
        writeFileSync(`${process.env.BENCH_ARTIFACT_DIR}/large-volume-steps-1000-month.json`, `${exportJsonRun.result}\n`);
      }
      runs.push({
        count,
        view: label,
        days,
        records: steps.length,
        sleepRecords: sleep.length,
        steps: { p50Ms: stepRun.p50Ms, p95Ms: stepRun.p95Ms, cpuMs: stepRun.cpuMs, rssDeltaBytes: stepRun.rssDeltaBytes, measuredDays: stepRun.result.measuredDays, conflictDays: stepRun.result.conflictDays, invalidRows: stepRun.result.invalidRows },
        sleep: { p50Ms: sleepRun.p50Ms, p95Ms: sleepRun.p95Ms, cpuMs: sleepRun.cpuMs, rssDeltaBytes: sleepRun.rssDeltaBytes, measuredDays: sleepRun.result.measuredDays, conflictDays: sleepRun.result.conflictDays, invalidSessions: sleepRun.result.invalidSessions },
        canonicalRows: { p50Ms: canonicalRowsRun.p50Ms, p95Ms: canonicalRowsRun.p95Ms, cpuMs: canonicalRowsRun.cpuMs, rssDeltaBytes: canonicalRowsRun.rssDeltaBytes, rows: canonicalRowsRun.result.length },
        csv: { p50Ms: exportRun.p50Ms, p95Ms: exportRun.p95Ms, cpuMs: exportRun.cpuMs, rssDeltaBytes: exportRun.rssDeltaBytes, bytes: exportRun.result.length },
        json: { p50Ms: exportJsonRun.p50Ms, p95Ms: exportJsonRun.p95Ms, cpuMs: exportJsonRun.cpuMs, rssDeltaBytes: exportJsonRun.rssDeltaBytes, bytes: exportJsonRun.result.length },
      });
    }
  }
  const output = { generatedAt: new Date().toISOString(), synthetic: true, sizes, runs };
  writeFileSync(outPath, `${JSON.stringify(output, null, 2)}\n`);
  console.log(JSON.stringify(output, null, 2));
  console.log(`benchmark written: ${outPath}`);
} finally {
  await vite.close();
}
