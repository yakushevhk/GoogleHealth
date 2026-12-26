#!/usr/bin/env node
/** End-to-end derived Analytics/Insights evidence against the real mounted Astro server.
 * A local deterministic synthetic upstream stands in for Google Health; it never
 * contacts Google, OAuth, personal accounts, paid services, or real health data. */
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const astroDir = path.join(root, 'astrojs');
const outDir = process.env.DERIVED_EVIDENCE_DIR || path.join(root, 'docs/assets');
const outJson = process.env.DERIVED_EVIDENCE_JSON || path.join(outDir, 'derived-analytics-evidence.json');
mkdirSync(outDir, { recursive: true });

const state = {
  compareStepsFailureRemaining: 0,
  hrvFailureRemaining: 0,
  rhrFailureRemaining: 0,
  weightFailureRemaining: 0,
  hrvTokenLoop: false,
  comparePeriodBValue: 0,
};
const counters = {
  listPages: {},
  rollups: [],
  failures: [],
};

function addDays(date, delta) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
function dateSeries(start, endExclusive) {
  const out = [];
  for (let d = start; d < endExclusive; d = addDays(d, 1)) out.push(d);
  return out;
}
function civil(date) {
  const [year, month, day] = date.split('-').map(Number);
  return { year, month, day };
}
function rollupDay(date, field, value, extra = {}) {
  return { civilStartTime: { date: civil(date) }, [field]: value, ...extra };
}
function chunk(rows, size) {
  const out = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}
function typedDaily(type, date, value, extra = {}) {
  if (type === 'daily-heart-rate-variability') {
    return { dailyHeartRateVariability: { date, averageHeartRateVariabilityMilliseconds: value }, ...extra };
  }
  return { dailyRestingHeartRate: { date, beatsPerMinute: value }, ...extra };
}
function hrvFixture(type) {
  const dates = dateSeries('2026-03-02', '2026-04-01');
  const rows = [];
  for (let repeat = 0; repeat < 4; repeat++) {
    for (const [index, date] of dates.entries()) {
      rows.push(typedDaily(type, date, type === 'daily-heart-rate-variability' ? 40 + (index % 5) : 58 + (index % 3), {
        name: `users/me/dataTypes/${type}/dataPoints/synthetic-${repeat}-${date}`,
        dataSource: { name: repeat % 2 ? 'watch-b' : 'watch-a' },
      }));
    }
  }
  rows.push(typedDaily(type, 'not-a-date', 99));
  rows.push(typedDaily(type, '2026-03-30', 'Infinity'));
  // Deliberately reverse the multi-page order: derived output must be stable.
  return rows.reverse();
}
function temperatureFixture(count) {
  return Array.from({ length: count }, (_, index) => ({
    name: `users/me/dataTypes/core-body-temperature/dataPoints/temp-${index}`,
    coreBodyTemperature: {
      sampleTime: { physicalTime: `2026-03-${String(1 + (index % 30)).padStart(2, '0')}T08:00:00Z` },
      temperature: { celsius: 36.4 + (index % 7) / 20 },
    },
    dataSource: { name: 'synthetic-thermometer' },
  }));
}
function sleepPoint(date, minutes, recordSuffix = '') {
  const start = `${addDays(date, -1)}T23:00:00Z`;
  const endMs = Date.parse(start) + minutes * 60000;
  const end = new Date(endMs).toISOString();
  return {
    name: `users/me/dataTypes/sleep/dataPoints/sleep-${date}${recordSuffix}`,
    dataSource: { name: 'watch-a' },
    sleep: {
      interval: { startTime: start, endTime: end, startUtcOffset: 'PT0S', endUtcOffset: 'PT0S' },
      summary: { minutesAsleep: minutes },
      stages: [],
    },
  };
}
function parseBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (part) => { body += part; });
    req.on('end', () => {
      try { resolve(JSON.parse(body || '{}')); } catch { resolve({}); }
    });
  });
}
function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}
function fail(res, status, message) {
  send(res, status, { error: { code: status, message, synthetic: true } });
}

function listFixture(type, pageToken, pageSize) {
  if (type === 'daily-heart-rate-variability') {
    if (state.hrvTokenLoop) return { dataPoints: [typedDaily(type, '2026-03-31', 42)], nextPageToken: 'same-token' };
    return paginate(hrvFixture(type), pageToken, pageSize);
  }
  if (type === 'daily-resting-heart-rate') return paginate(hrvFixture(type), pageToken, pageSize);
  if (type === 'core-body-temperature') return paginate(temperatureFixture(1001), pageToken, pageSize);
  if (type === 'daily-sleep-temperature-derivations') {
    return { dataPoints: [{ dailySleepTemperatureDerivations: { date: '2026-03-31', temperatureDeviation: { celsius: 0.2 } } }] };
  }
  if (type === 'sleep') {
    return {
      dataPoints: [
        sleepPoint('2026-03-24', 0, '-zero'),
        sleepPoint('2026-03-30', 390),
        sleepPoint('2026-03-31', 420),
      ],
    };
  }
  return { dataPoints: [] };
}
function paginate(rows, pageToken, pageSize) {
  const pages = chunk(rows, Math.max(1, pageSize || 1000));
  const index = pageToken ? Number(pageToken) : 0;
  const safeIndex = Number.isFinite(index) ? index : 0;
  return {
    dataPoints: pages[safeIndex] ?? [],
    ...(safeIndex + 1 < pages.length ? { nextPageToken: String(safeIndex + 1) } : {}),
  };
}
function rollupFixture(type, start, endExclusive) {
  if (type === 'steps') {
    // Compare period A is an explicit measured zero after recovery; period B is nonzero.
    if (start === '2026-03-11') {
      return dateSeries(start, endExclusive).map((date) => rollupDay(date, 'steps', { countSum: '0' }, { name: `steps-zero-${date}`, dataSource: { name: 'watch-a' } }));
    }
    if (start === '2026-03-18') {
      return dateSeries(start, endExclusive).map((date) => rollupDay(date, 'steps', { countSum: String(state.comparePeriodBValue) }, { name: `steps-b-${date}`, dataSource: { name: 'watch-a' } }));
    }
    // Insights range: sparse, revised, duplicated and deliberately reversed.
    return [
      rollupDay('2026-03-30', 'steps', { countSum: '7000' }, { name: 'steps-insight-a', dataSource: { name: 'watch-a' } }),
      rollupDay('2026-03-28', 'steps', { countSum: '6000' }, { name: 'steps-insight-rev', updateTime: '2026-03-28T08:00:00Z' }),
      rollupDay('2026-03-28', 'steps', { countSum: '7000' }, { name: 'steps-insight-rev', updateTime: '2026-03-28T09:00:00Z' }),
    ].reverse();
  }
  if (type === 'active-energy-burned' && start === '2026-03-18') {
    return [
      rollupDay('2026-03-18', 'activeEnergyBurned', { kcalSum: '400' }, { name: 'kcal-a', dataSource: { name: 'watch-a' } }),
      rollupDay('2026-03-20', 'activeEnergyBurned', { kcalSum: '500' }, { name: 'kcal-b', dataSource: { name: 'watch-a' } }),
    ];
  }
  if (type === 'weight') {
    return [
      rollupDay('2026-03-31', 'weight', { weightGramsAvg: '80400' }, { name: 'weight-rev', updateTime: '2026-03-31T09:00:00Z' }),
      rollupDay('2026-03-31', 'weight', { weightGramsAvg: '81000' }, { name: 'weight-rev', updateTime: '2026-03-31T08:00:00Z' }),
      rollupDay('2026-03-20', 'weight', { weightGramsAvg: '80600' }, { name: 'weight-base' }),
    ].reverse();
  }
  return [];
}

async function upstreamHandler(req, res) {
  const url = new URL(req.url ?? '/', 'http://upstream.local');
  if (url.pathname === '/token') {
    send(res, 200, { access_token: 'synthetic-access-token', expires_in: 3600, token_type: 'Bearer' });
    return;
  }
  const list = /^\/v4(?:beta)?\/users\/me\/dataTypes\/([^/]+)\/dataPoints$/.exec(url.pathname);
  if (list) {
    const type = decodeURIComponent(list[1]);
    const pageToken = url.searchParams.get('pageToken') ?? '';
    const pageSize = Number(url.searchParams.get('pageSize') ?? 1000);
    counters.listPages[type] = (counters.listPages[type] ?? 0) + 1;
    if ((type === 'daily-heart-rate-variability') && state.hrvFailureRemaining > 0) {
      state.hrvFailureRemaining -= 1;
      counters.failures.push(`list:${type}:503`);
      fail(res, 503, 'synthetic HRV outage');
      return;
    }
    if ((type === 'daily-resting-heart-rate') && state.rhrFailureRemaining > 0) {
      state.rhrFailureRemaining -= 1;
      counters.failures.push(`list:${type}:503`);
      fail(res, 503, 'synthetic resting-heart-rate outage');
      return;
    }
    send(res, 200, listFixture(type, pageToken, pageSize));
    return;
  }
  const rollup = /^\/v4(?:beta)?\/users\/me\/dataTypes\/([^/]+)\/dataPoints:(?:dailyRollUp|rollUp)$/.exec(url.pathname);
  if (rollup) {
    const type = decodeURIComponent(rollup[1]);
    const body = await parseBody(req);
    const start = body?.range?.start?.date;
    const end = body?.range?.end?.date;
    const startDate = start ? `${String(start.year).padStart(4, '0')}-${String(start.month).padStart(2, '0')}-${String(start.day).padStart(2, '0')}` : '';
    const endDate = end ? `${String(end.year).padStart(4, '0')}-${String(end.month).padStart(2, '0')}-${String(end.day).padStart(2, '0')}` : '';
    counters.rollups.push(`${type}:${startDate}:${endDate}`);
    if (type === 'steps' && startDate === '2026-03-11' && state.compareStepsFailureRemaining > 0) {
      state.compareStepsFailureRemaining -= 1;
      counters.failures.push(`rollup:${type}:503`);
      fail(res, 503, 'synthetic compare steps outage');
      return;
    }
    if (type === 'weight' && state.weightFailureRemaining > 0) {
      state.weightFailureRemaining -= 1;
      counters.failures.push(`rollup:${type}:503`);
      fail(res, 503, 'synthetic weight outage');
      return;
    }
    send(res, 200, { rollupDataPoints: rollupFixture(type, startDate, endDate) });
    return;
  }
  if (url.pathname.endsWith('/profile')) return send(res, 200, { resource: 'users/me/profile' });
  send(res, 200, {});
}

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server.address().port;
}
async function waitForServer(url, child, timeoutMs = 10000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.status < 500) return;
    } catch {}
    if (child.exitCode !== null) throw new Error(`dashboard server exited with ${child.exitCode}`);
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('dashboard server did not start');
}
async function api(base, path, init) {
  const response = await fetch(`${base}${path}`, init);
  let body = null;
  try { body = await response.json(); } catch {}
  return { status: response.status, body };
}
function assert(condition, message, details) {
  if (!condition) {
    const suffix = details === undefined ? '' : ` :: ${JSON.stringify(details)}`;
    throw new Error(`derived evidence assertion failed: ${message}${suffix}`);
  }
}
function summarizeCoverage(value) {
  if (!value || typeof value !== 'object') return value;
  const { state, sourceAvailable, expectedDays, measuredDays, missingDays, conflictDays, invalidRows, duplicateRows, revisedRows, sources, partial } = value;
  return { state, sourceAvailable, expectedDays, measuredDays, missingDays, conflictDays, invalidRows, duplicateRows, revisedRows, sources, partial };
}

class Cdp {
  constructor(webSocketUrl) {
    this.ws = new WebSocket(webSocketUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result ?? {});
      } else if (message.method) {
        for (const listener of this.listeners.get(message.method) ?? []) listener(message.params ?? {});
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
  close() { this.ws.close(); }
}
async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(`browser evaluation failed: ${result.exceptionDetails.text}`);
  return result.result?.value;
}
async function createTab(cdpUrl) {
  const response = await fetch(`${cdpUrl}/json/new?about:blank`, { method: 'PUT' });
  if (!response.ok) throw new Error(`CDP target creation failed: ${response.status}`);
  return response.json();
}
async function closeTab(cdpUrl, id) {
  await fetch(`${cdpUrl}/json/close/${id}`).catch(() => undefined);
}
async function browserEvidence(dashboardBase) {
  const cdpUrl = process.env.CDP_URL || 'http://127.0.0.1:29229';
  const axeSource = readFileSync(path.join(astroDir, 'node_modules/axe-core/axe.min.js'), 'utf8');
  const matrix = [];
  for (const item of [
    { width: 320, height: 900, lang: 'en', scheme: 'dark', name: 'derived-trends-320-en-dark.png' },
    { width: 390, height: 900, lang: 'ru', scheme: 'light', name: 'derived-trends-390-ru-light.png' },
    { width: 390, height: 900, lang: 'en', scheme: 'light', name: 'derived-trends-390-en-light.png' },
    { width: 1440, height: 1000, lang: 'ru', scheme: 'dark', name: 'derived-trends-1440-ru-dark.png' },
    { width: 1440, height: 1000, lang: 'en', scheme: 'light', name: 'derived-trends-1440-en-light.png' },
  ]) {
    const target = await createTab(cdpUrl);
    const cdp = new Cdp(target.webSocketDebuggerUrl);
    await cdp.open();
    const issues = [];
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: item.width, height: item.height, deviceScaleFactor: 1, mobile: item.width < 500 });
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: item.scheme }] });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('gh:lang', ${JSON.stringify(item.lang)});` });
    await cdp.send('Page.navigate', { url: `${dashboardBase}/trends` });
    await new Promise((resolve) => setTimeout(resolve, 1800));
    await evaluate(cdp, `(() => {
      const set=(id,v)=>{const el=document.getElementById(id); el.value=v; el.dispatchEvent(new Event('change',{bubbles:true}));};
      set('trend-start','2026-03-02'); set('trend-end','2026-03-31');
      document.getElementById('trend-apply')?.click();
      set('comp-a-start','2026-03-11'); set('comp-a-end','2026-03-17');
      set('comp-b-start','2026-03-18'); set('comp-b-end','2026-03-24');
      document.getElementById('run-compare-btn')?.click();
      return true;
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 2400));
    const dom = await evaluate(cdp, `(() => ({
      stepsA: document.getElementById('comp-steps-a')?.textContent ?? '',
      stepsB: document.getElementById('comp-steps-b')?.textContent ?? '',
      stepsDelta: document.getElementById('comp-steps-delta')?.textContent ?? '',
      compareCoverage: document.getElementById('comp-coverage')?.textContent ?? '',
      compareCoverageVisible: !document.getElementById('comp-coverage')?.hidden,
      insightsCoverage: document.getElementById('insights-coverage')?.textContent ?? '',
      insightsCoverageVisible: !document.getElementById('insights-coverage')?.hidden,
      compareButtonLabel: document.getElementById('run-compare-btn')?.textContent?.trim() ?? '',
      dateInputLabels: [...document.querySelectorAll('.compare-controls input[type=date]')].map((el) => el.getAttribute('aria-label')),
      statusRoles: [...document.querySelectorAll('[role=status]')].length,
      unlabeledCompareInputs: [...document.querySelectorAll('.compare-controls input')].filter((el) => !el.getAttribute('aria-label') && !el.labels?.length).length,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    }))()`);
    // Keyboard focus visibility/order smoke for the actual compare control. A
    // real Tab key event establishes keyboard modality before moving focus to
    // the control, so :focus-visible is measured rather than inferred.
    await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await evaluate(cdp, `document.getElementById('run-compare-btn').focus()`);
    const focus = await evaluate(cdp, `(() => {
      const el=document.activeElement;
      const style=getComputedStyle(el);
      return { id: el.id, focusVisible: el.matches(':focus-visible'), outline: style.outlineStyle + ' ' + style.outlineWidth, tabIndex: el.tabIndex };
    })()`);
    await evaluate(cdp, axeSource);
    const axe = await evaluate(cdp, `axe.run(document.querySelector('main') || document.body, { resultTypes: ['violations'] }).then((r) => ({ violations: r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })) }))`);
    await evaluate(cdp, `document.getElementById('comp-coverage')?.closest('section')?.scrollIntoView({ block: 'center' })`);
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    writeFileSync(path.join(outDir, item.name), Buffer.from(shot.data, 'base64'));
    matrix.push({ ...item, dom, focus, axeViolations: axe.violations, screenshot: `docs/assets/${item.name}` });
    cdp.close();
    await closeTab(cdpUrl, target.id);
    assert(dom.stepsB === '700', 'compare card preserves measured zero/null distinction and period B value', dom);
    assert(dom.stepsDelta.includes('baseline zero'), 'compare card suppresses meaningless zero-baseline percent', dom);
    assert(dom.compareCoverageVisible && dom.compareCoverage.includes('active calories'), 'compare coverage states sparse partial source coverage', dom);
    assert(dom.insightsCoverageVisible && dom.insightsCoverage.includes('steps'), 'insights card exposes sparse typed coverage', dom);
    assert(dom.unlabeledCompareInputs === 0, 'compare date inputs are labelled', dom);
    assert(focus.id === 'run-compare-btn', 'compare button receives keyboard focus', focus);
    assert(focus.focusVisible === true && !focus.outline.startsWith('none'), 'compare button keyboard focus is visible', focus);
    assert(!dom.overflowX, `no horizontal overflow at ${item.width}`, dom);
    assert(axe.violations.length === 0, `axe violations at ${item.width}/${item.lang}/${item.scheme}`, axe.violations);
  }
  return matrix;
}

async function main() {
  const upstream = http.createServer((req, res) => { void upstreamHandler(req, res); });
  const upstreamPort = await listen(upstream);
  const dashboardPort = 4300 + Math.floor(Math.random() * 300);
  const nodeBin = process.execPath;
  const child = spawn(nodeBin, ['server.mjs'], {
    cwd: astroDir,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(dashboardPort),
      NODE_ENV: 'production',
      GOOGLE_CLIENT_ID: 'synthetic-client',
      GOOGLE_CLIENT_SECRET: 'synthetic-secret',
      GOOGLE_REFRESH_TOKEN: 'synthetic-refresh',
      GOOGLE_HEALTH_API_BASE: `http://127.0.0.1:${upstreamPort}`,
      GOOGLE_OAUTH_TOKEN_URL: `http://127.0.0.1:${upstreamPort}/token`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  child.stdout.on('data', (part) => { serverLog += part; });
  child.stderr.on('data', (part) => { serverLog += part; });
  const base = `http://127.0.0.1:${dashboardPort}`;
  const evidence = {
    generatedAt: new Date().toISOString(),
    syntheticOnly: true,
    dashboardBase: base,
    assertions: [],
    endpoints: {},
    upstreamCounters: counters,
    browser: [],
    limitations: [
      'Deterministic local synthetic upstream; no Google/OAuth/real health records/external network.',
      'Browser accessibility evidence is DOM/axe/keyboard smoke, not assistive-technology certification.',
      'Derived endpoints do not own print/CSV export controls; existing canonical export matrix remains the export evidence.',
    ],
  };
  const record = (name, details) => evidence.assertions.push({ name, ...details });
  try {
    await waitForServer(`${base}/trends`, child);

    // 1. Compare: source failure is unavailable, measured zero remains zero, and
    // the partial failure is not cached as success after upstream recovery.
    state.compareStepsFailureRemaining = 4;
    const compareFailed = await api(base, '/api/analytics?mode=compare&p1Start=2026-03-11&p1End=2026-03-17&p2Start=2026-03-18&p2End=2026-03-24');
    assert(compareFailed.status === 200, 'partial compare remains a bounded 200', compareFailed);
    assert(compareFailed.body.period1.avg_daily_steps === null, 'failed compare period A steps is null', compareFailed.body.period1);
    assert(compareFailed.body.period2.avg_daily_steps === 0, 'measured zero comparison period B remains zero', compareFailed.body.period2);
    assert(compareFailed.body.coverage.period1.steps.state === 'error', 'failed steps coverage is explicit error', compareFailed.body.coverage.period1.steps);
    assert(compareFailed.body.unavailableSources.includes('period1:steps'), 'unavailable source is enumerated', compareFailed.body.unavailableSources);
    record('compare-error-vs-measured-zero', { pass: true, first: { period1Steps: compareFailed.body.period1.avg_daily_steps, period2Steps: compareFailed.body.period2.avg_daily_steps, coverage: summarizeCoverage(compareFailed.body.coverage.period1.steps), unavailableSources: compareFailed.body.unavailableSources } });

    state.comparePeriodBValue = 700;
    const compareRecovered = await api(base, '/api/analytics?mode=compare&p1Start=2026-03-11&p1End=2026-03-17&p2Start=2026-03-18&p2End=2026-03-24');
    assert(compareRecovered.status === 200, 'recovered compare is 200', compareRecovered);
    assert(compareRecovered.body.period1.avg_daily_steps === 0, 'recovered zero baseline remains measured zero', compareRecovered.body.period1);
    assert(compareRecovered.body.period2.avg_daily_steps === 700, 'recovered period B aggregate is exact', compareRecovered.body.period2);
    assert(compareRecovered.body.deltas.avg_daily_steps.pct === null && compareRecovered.body.deltas.avg_daily_steps.state === 'baseline-zero', 'zero baseline suppresses percent', compareRecovered.body.deltas.avg_daily_steps);
    assert(!compareRecovered.body.unavailableSources.includes('period1:steps'), 'recovered response is not cache-poisoned by prior failure', compareRecovered.body.unavailableSources);
    record('compare-cache-recovery-and-zero-baseline', { pass: true, delta: compareRecovered.body.deltas.avg_daily_steps, unavailableSources: compareRecovered.body.unavailableSources });

    // 2. Multi-page HRV/RHR: bounded ghListAll proves >100 rows, stable ordering,
    // malformed rows are invalid coverage rather than zero, readiness is heuristic.
    const hrv = await api(base, '/api/analytics?mode=hrv_trend&startDate=2026-03-02&endDate=2026-03-31');
    assert(hrv.status === 200, 'hrv trend partial-success response is 200', hrv);
    assert(hrv.body.hrv.count === 30, 'multi-page HRV canonical count is calendar coverage, not first page truncation', hrv.body.hrv);
    assert((counters.listPages['daily-heart-rate-variability'] ?? 0) >= 2, 'HRV used multiple bounded pages', counters.listPages);
    assert(hrv.body.coverage.hrv.measuredDays === 30 && hrv.body.coverage.hrv.invalidRows >= 1, 'HRV malformed rows are invalid coverage', hrv.body.coverage.hrv);
    assert(hrv.body.dailyHrv[0].date === '2026-03-02' && hrv.body.dailyHrv.at(-1).date === '2026-03-31', 'HRV output is sorted calendar order', { first: hrv.body.dailyHrv[0], last: hrv.body.dailyHrv.at(-1) });
    assert(hrv.body.readiness !== null && hrv.body.readinessState === 'heuristic', 'readiness appears only when HRV and RHR inputs exist', hrv.body);
    record('hrv-multipage-strict-coverage', { pass: true, hrv: hrv.body.hrv, coverage: summarizeCoverage(hrv.body.coverage.hrv), listPages: counters.listPages['daily-heart-rate-variability'] });

    // 3. Partial HRV outage is not cached; recovery exposes a valid heuristic.
    state.hrvFailureRemaining = 4;
    const hrvPartial = await api(base, '/api/analytics?mode=hrv_trend&startDate=2026-03-01&endDate=2026-03-30');
    assert(hrvPartial.status === 200 && hrvPartial.body.readiness === null, 'one-channel outage makes readiness unavailable', hrvPartial.body);
    assert(hrvPartial.body.unavailableSources.includes('hrv'), 'one-channel outage is explicit', hrvPartial.body.unavailableSources);
    const hrvRecovered = await api(base, '/api/analytics?mode=hrv_trend&startDate=2026-03-01&endDate=2026-03-30');
    assert(hrvRecovered.status === 200 && !hrvRecovered.body.unavailableSources.includes('hrv'), 'HRV retry after recovery is fresh', hrvRecovered.body.unavailableSources);
    record('hrv-partial-recovery-cache', { pass: true, partial: hrvPartial.body.unavailableSources, recovered: hrvRecovered.body.unavailableSources });

    // 4a. Total channel failure returns 502 rather than a successful empty body.
    state.hrvFailureRemaining = 4;
    state.rhrFailureRemaining = 4;
    const hrvTotalFailure = await api(base, '/api/analytics?mode=hrv_trend&startDate=2026-03-04&endDate=2026-03-28');
    assert(hrvTotalFailure.status === 502, 'all-channel HRV/RHR outage returns 502', hrvTotalFailure);
    record('hrv-all-channel-502', { pass: true, status: hrvTotalFailure.status });

    // 4b. A duplicate/looping page token is bounded by the page cap and surfaces
    // explicitly instead of silent truncation or an infinite loop.
    state.hrvTokenLoop = true;
    const hrvCap = await api(base, '/api/analytics?mode=hrv_trend&startDate=2026-03-03&endDate=2026-03-29');
    state.hrvTokenLoop = false;
    assert(hrvCap.status === 200 && hrvCap.body.unavailableSources.includes('hrv'), 'bounded token loop becomes explicit HRV source failure', hrvCap.body);
    assert(hrvCap.body.coverage.hrv.state === 'error', 'cap overflow does not become false zero', hrvCap.body.coverage.hrv);
    record('bounded-pagination-cap-error', { pass: true, unavailableSources: hrvCap.body.unavailableSources, coverage: summarizeCoverage(hrvCap.body.coverage.hrv) });

    // 5. Temperature proves the >1000 bounded path and preserves rows.
    const temp = await api(base, '/api/analytics?mode=temperature&startDate=2026-03-02&endDate=2026-03-31');
    assert(temp.status === 200, 'temperature response is 200', temp);
    assert(temp.body.coreBodyTemperature.length === 1001, 'temperature preserves >1000 rows across pages', { count: temp.body.coreBodyTemperature.length });
    assert((counters.listPages['core-body-temperature'] ?? 0) >= 2, 'temperature used multiple bounded pages', counters.listPages);
    record('temperature-multipage-1001', { pass: true, rowCount: temp.body.coreBodyTemperature.length, listPages: counters.listPages['core-body-temperature'] });

    // 6. Insights: typed envelope dates, stable sorting/revision dedupe, sparse
    // coverage, bedtime nights and cache recovery after one weight outage.
    state.weightFailureRemaining = 4;
    const insightsPartial = await api(base, '/api/insights?days=30&endDate=2026-03-31');
    assert(insightsPartial.status === 200, 'partial insights response is bounded 200', insightsPartial);
    assert(insightsPartial.body.unavailableSources.includes('weight'), 'weight outage is explicit in insights', insightsPartial.body.unavailableSources);
    assert(insightsPartial.body.coverage.steps.state === 'partial' && insightsPartial.body.coverage.steps.measuredDays === 2, 'insights sparse steps coverage uses measured denominator truth', insightsPartial.body.coverage.steps);
    assert(insightsPartial.body.coverage.sleep.bedtimeNights === 2, 'bedtime uses positive canonical measured nights only', insightsPartial.body.coverage.sleep);
    const insightsRecovered = await api(base, '/api/insights?days=30&endDate=2026-03-31');
    assert(insightsRecovered.status === 200 && !insightsRecovered.body.unavailableSources.includes('weight'), 'insights retry after recovery is fresh', insightsRecovered.body.unavailableSources);
    assert(insightsRecovered.body.coverage.weight.measuredDays === 2 && insightsRecovered.body.coverage.weight.revisedRows === 1, 'weight revision is newest-qualified and deduplicated', insightsRecovered.body.coverage.weight);
    record('insights-sparse-revision-cache-recovery', { pass: true, partialUnavailable: insightsPartial.body.unavailableSources, coverage: { steps: summarizeCoverage(insightsRecovered.body.coverage.steps), sleep: insightsRecovered.body.coverage.sleep, weight: summarizeCoverage(insightsRecovered.body.coverage.weight) }, insightCount: insightsRecovered.body.insights.length });

    // 7. Range acceptance edges through the mounted route.
    const ranges = {};
    ranges.zero = await api(base, '/api/analytics?mode=hrv_trend&days=0&endDate=2026-03-31');
    assert(ranges.zero.status === 400, 'zero-day range is rejected rather than normalized silently', ranges.zero);
    for (const days of [1, 7, 180]) {
      const result = await api(base, `/api/insights?days=${days}&endDate=2026-03-31`);
      ranges[`days${days}`] = { status: result.status, expectedDays: result.body?.coverage?.steps?.expectedDays };
      assert(result.status === 200 && result.body.coverage.steps.expectedDays === days, `insights ${days}-day range coverage exact`, result.body.coverage?.steps);
    }
    record('range-edges-0-1-7-180', { pass: true, ranges: Object.fromEntries(Object.entries(ranges).map(([key, value]) => [key, { status: value.status, expectedDays: value.expectedDays }])) });

    // 8. Actual mounted dashboard controls + responsive/accessibility screenshots.
    evidence.browser = await browserEvidence(base);
    record('mounted-dashboard-controls-and-accessibility', { pass: true, screenshots: evidence.browser.map((item) => item.screenshot) });

    evidence.upstreamCounters = counters;
    evidence.pass = true;
    writeFileSync(outJson, `${JSON.stringify(evidence, null, 2)}\n`);
    console.log(JSON.stringify({ pass: true, outJson, assertions: evidence.assertions.length, screenshots: evidence.browser.length }, null, 2));
  } catch (error) {
    evidence.pass = false;
    evidence.error = error instanceof Error ? error.message : String(error);
    evidence.serverLog = serverLog.slice(-4000);
    writeFileSync(outJson, `${JSON.stringify(evidence, null, 2)}\n`);
    console.error(error);
    process.exitCode = 1;
  } finally {
    child.kill('SIGTERM');
    upstream.close();
  }
}

await main();
