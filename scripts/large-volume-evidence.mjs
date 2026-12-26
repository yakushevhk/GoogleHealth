#!/usr/bin/env node
/** Browser-facing large-volume consistency, concurrency, performance and accessibility evidence.
 * All API responses are deterministic synthetic fixtures intercepted inside the local browser.
 * No upstream account, network, OAuth, personal health data, or medical interpretation. */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { makeFixture } from './large-volume-fixture.mjs';

const require = createRequire(new URL('../astrojs/package.json', import.meta.url));
const { createServer } = require('vite');

const dashboardUrl = process.env.DASHBOARD_URL || 'http://127.0.0.1:4333';
const cdpUrl = process.env.CDP_URL || 'http://127.0.0.1:29229';
const outDir = process.env.LARGE_EVIDENCE_DIR || 'docs/assets';
const outJson = process.env.LARGE_EVIDENCE_JSON || `${outDir}/large-volume-browser-evidence.json`;
const repeats = Number(process.env.LARGE_REPEATS || 3);
const browserSizes = (process.env.LARGE_BROWSER_SIZES || '1000,10000,50000').split(',').map(Number).filter(Number.isFinite);
const endDate = '2026-03-31';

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
  on(method, listener) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(listener);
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
async function closeSession(session) {
  session.cdp.close();
  await closeTab(session.target.id);
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];
}
function stats(values) {
  return { p50Ms: percentile(values, 0.5), p95Ms: percentile(values, 0.95), minMs: Math.min(...values), maxMs: Math.max(...values), runs: values.length };
}
function roundMetrics(value) {
  if (!value || typeof value !== 'object') return value;
  const out = Array.isArray(value) ? [] : {};
  for (const [key, item] of Object.entries(value)) {
    out[key] = typeof item === 'number' ? Math.round(item * 100) / 100 : roundMetrics(item);
  }
  return out;
}

function fixtureCacheKey(count, days) {
  return `${count}:${days}`;
}
const fixtureCache = new Map();
function fixtureFor(count, days) {
  const key = fixtureCacheKey(count, days);
  if (!fixtureCache.has(key)) fixtureCache.set(key, makeFixture(count, days, endDate));
  return fixtureCache.get(key);
}

function consistencyFixture() {
  const dates = [];
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  for (let i = 6; i >= 0; i--) dates.push(new Date(endMs - i * 86400000).toISOString().slice(0, 10));
  return {
    steps: [
      { date: dates[0], sum: 1000, recordName: 'steps-base', dataSource: { name: 'watch-a' } },
      { date: dates[1], sum: 700, recordName: 'steps-rev', dataSource: { name: 'watch-a' }, updateTime: `${dates[1]}T08:00:00Z` },
      { date: dates[1], sum: 900, recordName: 'steps-rev', dataSource: { name: 'watch-a' }, updateTime: `${dates[1]}T09:00:00Z` },
      { date: dates[2], sum: 300, start: `${dates[2]}T08:00:00Z`, end: `${dates[2]}T10:00:00Z`, recordName: 'steps-a', dataSource: { name: 'watch-a' } },
      { date: dates[2], sum: 200, start: `${dates[2]}T09:00:00Z`, end: `${dates[2]}T11:00:00Z`, recordName: 'steps-b', dataSource: { name: 'watch-b' } },
      { date: dates[3], sum: 0, recordName: 'steps-zero', dataSource: { name: 'watch-a' } },
      { date: dates[4], sum: 500, recordName: 'steps-bad', dataSource: 42 },
      { date: dates[5], sum: 300, start: `${dates[5]}T08:00:00Z`, end: `${dates[5]}T09:00:00Z`, recordName: 'steps-c', dataSource: { name: 'watch-a' } },
      { date: dates[5], sum: 200, start: `${dates[5]}T10:00:00Z`, end: `${dates[5]}T11:00:00Z`, recordName: 'steps-d', dataSource: { name: 'watch-b' } },
      { date: dates[6], sum: 800, recordName: 'steps-e', dataSource: { name: 'watch-a' } },
      { date: dates[6], sum: 800, recordName: 'steps-f', dataSource: { name: 'watch-b' } },
    ],
    sleep: [
      { date: dates[0], start: `${dates[0]}T00:00:00Z`, end: `${dates[0]}T06:00:00Z`, startUtcOffset: 'PT0S', endUtcOffset: 'PT0S', asleepMinutes: 360, bedHours: 23.5, recordName: 'sleep-base', dataSource: { name: 'watch-a' } },
      { date: dates[1], start: `${dates[1]}T00:00:00Z`, end: `${dates[1]}T05:00:00Z`, startUtcOffset: 'PT0S', endUtcOffset: 'PT0S', asleepMinutes: 280, bedHours: 23.2, recordName: 'sleep-rev', dataSource: { name: 'watch-a' }, updateTime: `${dates[1]}T08:00:00Z` },
      { date: dates[1], start: `${dates[1]}T00:00:00Z`, end: `${dates[1]}T06:30:00Z`, startUtcOffset: 'PT0S', endUtcOffset: 'PT0S', asleepMinutes: 390, bedHours: 23.2, recordName: 'sleep-rev', dataSource: { name: 'watch-a' }, updateTime: `${dates[1]}T09:00:00Z` },
    ],
    exercise: [
      { date: dates[0], start: `${dates[0]}T07:00:00Z`, end: `${dates[0]}T07:30:00Z`, startUtcOffset: 'PT0S', endUtcOffset: 'PT0S', seconds: 1800, activeDuration: '1800s', type: 'WALKING', name: 'synthetic-walk', metrics: {}, metadata: {}, recordName: 'exercise-a', dataSource: { name: 'watch-a' } },
      { date: dates[0], start: `${dates[0]}T07:00:00Z`, end: `${dates[0]}T07:30:00Z`, startUtcOffset: 'PT0S', endUtcOffset: 'PT0S', seconds: 1800, activeDuration: '1800s', type: 'WALKING', name: 'synthetic-walk', metrics: {}, metadata: {}, recordName: 'exercise-a', dataSource: { name: 'watch-a' } },
    ],
  };
}

function emptySeries(type, days) {
  return { type, days, points: [] };
}

function mockApi(rawUrl, context) {
  const url = new URL(rawUrl);
  const type = url.searchParams.get('type') ?? '';
  const days = Number(url.searchParams.get('days') ?? 30) || 30;
  const pathname = url.pathname;
  if (pathname === '/api/status') return { status: 'ok', configured: true, oauth: { hasClientId: true, hasClientSecret: true, hasRefreshToken: true } };
  if (pathname === '/api/devices') return { pairedDevices: [] };
  if (pathname === '/api/insights') return { days, insights: [] };
  if (pathname === '/api/analytics') return { period1: {}, period2: {}, deltas: {} };
  if (pathname === '/api/samples') return { type, days, points: context.mode === 'large' ? fixtureFor(context.count, days).hrvSamples : [] };
  if (pathname !== '/api/history') return {};

  if (context.mode === 'consistency') {
    const fixture = consistencyFixture();
    if (type === 'steps') return { type, days, points: fixture.steps };
    if (type === 'sleep') return { type, days, sessions: fixture.sleep };
    if (type === 'exercise') return { type, days, sessions: fixture.exercise };
    return emptySeries(type, days);
  }

  const fixture = fixtureFor(context.count, days);
  if (type === 'steps') {
    if (context.failStepsOnce && !context.stepFailureUsed) {
      context.stepFailureUsed = true;
      return { __status: 503, error: 'synthetic steps outage' };
    }
    const response = { type, days, points: fixture.steps };
    if (context.delayInitial30 && days === 30 && !context.delayUsed) {
      context.delayUsed = true;
      return { ...response, __delayMs: 1400 };
    }
    return response;
  }
  if (type === 'sleep') return { type, days, sessions: fixture.sleep };
  if (type === 'exercise') return { type, days, sessions: fixture.exercise };
  if (type === 'daily-heart-rate-variability') {
    if (context.failHrvOnce && !context.hrvFailureUsed) {
      context.hrvFailureUsed = true;
      return { __status: 503, error: 'synthetic HRV outage' };
    }
    return { type, days, points: fixture.hrv };
  }
  if (type === 'daily-resting-heart-rate') return { type, days, points: fixture.rhr };
  if (type === 'daily-oxygen-saturation') return { type, days, points: fixture.spo2 };
  if (type === 'weight') return { type, days, points: fixture.weight };
  if (type === 'active-energy-burned') {
    // Vitals fixture uses avg; active energy is a total metric in the dashboard contract.
    return { type, days, points: fixture.kcal.map((row) => ({ ...row, sum: row.avg, avg: undefined })) };
  }
  return emptySeries(type, days);
}

async function browserProcessSnapshot() {
  const version = await (await fetch(`${cdpUrl}/json/version`)).json();
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const id = 1;
  ws.send(JSON.stringify({ id, method: 'SystemInfo.getProcessInfo' }));
  const result = await new Promise((resolve) => {
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id === id) resolve(message.result ?? {});
    }, { once: true });
  });
  ws.close();
  return result.processInfo ?? [];
}
function rssBytes(pid) {
  try {
    const status = readFileSync(`/proc/${pid}/status`, 'utf8');
    const match = /VmRSS:\s+(\d+)\s+kB/.exec(status);
    return match ? Number(match[1]) * 1024 : null;
  } catch {
    return null;
  }
}

async function openTrends(context, viewport = {}) {
  const beforeProcesses = await browserProcessSnapshot();
  const target = await createTab();
  const cdp = new Cdp(target.webSocketDebuggerUrl);
  await cdp.open();
  const issues = [];
  const requestCounts = {};
  cdp.on('Runtime.exceptionThrown', (params) => issues.push(`exception: ${params.exceptionDetails?.text ?? 'unknown'}`));
  cdp.on('Runtime.consoleAPICalled', (params) => {
    if (params.type === 'error') issues.push(`console error: ${(params.args ?? []).map((arg) => arg.value ?? arg.description ?? '').join(' ')}`);
  });
  cdp.on('Network.requestWillBeSent', (params) => {
    try {
      const url = new URL(params.request?.url ?? '');
      if (url.pathname === '/api/history') {
        const key = `${url.searchParams.get('type') ?? ''}:${url.searchParams.get('days') ?? ''}`;
        requestCounts[key] = (requestCounts[key] ?? 0) + 1;
      }
    } catch {}
  });
  cdp.on('Fetch.requestPaused', async (params) => {
    try {
      if (!params.request.url.includes('/api/')) {
        await cdp.send('Fetch.continueRequest', { requestId: params.requestId });
        return;
      }
      const body = mockApi(params.request.url, context);
      if (body?.__delayMs) await sleep(body.__delayMs);
      const status = body?.__status ?? 200;
      const clean = body && typeof body === 'object' ? Object.fromEntries(Object.entries(body).filter(([key]) => !key.startsWith('__'))) : body;
      await cdp.send('Fetch.fulfillRequest', {
        requestId: params.requestId,
        responseCode: status,
        responseHeaders: [
          { name: 'content-type', value: 'application/json; charset=utf-8' },
          { name: 'cache-control', value: 'no-store' },
        ],
        body: Buffer.from(JSON.stringify(clean), 'utf8').toString('base64'),
      });
    } catch {
      // Target may close while a delayed synthetic response is pending.
    }
  });
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*://*/api/*' }] });
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try{const FixedNow=Date.parse('2026-03-31T12:00:00Z');const NativeDate=Date;class FixtureDate extends NativeDate{constructor(...args){if(args.length===0)super(FixedNow);else super(...args)}static now(){return FixedNow}};window.Date=FixtureDate}catch{};try{window.localStorage.setItem('gh:lang',${JSON.stringify(viewport.lang ?? 'en')})}catch{};try{const originalGetAttribute=Element.prototype.getAttribute;Element.prototype.getAttribute=function(name){if(name==='data-oauth-configured'&&this.classList?.contains('topbar'))return 'true';return originalGetAttribute.call(this,name)}}catch{}`,
  });
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: viewport.width ?? 390,
    height: viewport.height ?? 844,
    deviceScaleFactor: 1,
    mobile: (viewport.width ?? 390) < 768,
  });
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: viewport.theme ?? 'dark' }],
  });
  return { target, cdp, issues, requestCounts, beforeProcesses };
}
async function evaluate(cdp, expression, awaitPromise = false) {
  const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text ?? 'evaluation failed');
  return result.result?.value;
}
async function waitFor(cdp, expression, timeoutMs = 15000) {
  const start = performance.now();
  while (performance.now() - start < timeoutMs) {
    if (await evaluate(cdp, expression)) return performance.now() - start;
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${expression}`);
}
async function navigateAndSettle(cdp, path = '/trends') {
  const start = performance.now();
  await cdp.send('Page.navigate', { url: `${dashboardUrl}${path}` });
  await waitFor(cdp, `document.readyState === 'complete'`, 15000);
  await waitFor(cdp, `document.querySelector('#chart-steps .chart-sr')?.textContent?.includes('Steps by day:') || document.querySelector('#chart-steps .chart-sr')?.textContent?.includes('No steps data')`, 30000);
  return performance.now() - start;
}
async function accessibilityAudit(cdp, axeAudit = false) {
  const base = JSON.parse(await evaluate(cdp, `JSON.stringify((() => {
    const unlabeled = [...document.querySelectorAll('button,input,select,textarea,a[href]')].filter((el) => {
      if (el instanceof HTMLAnchorElement) return false;
      const id = el.id;
      const label = (id ? document.querySelector('label[for="'+id+'"]') : null) ?? el.closest('label');
      return !(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || label || el.textContent?.trim() || el.getAttribute('title') || el.getAttribute('placeholder'));
    }).map((el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''));
    return {
      unlabeled,
      positiveTabIndex: [...document.querySelectorAll('[tabindex]')].filter((el) => Number(el.getAttribute('tabindex')) > 0).length,
      skipLink: !!document.querySelector('a.skip-link[href="#main-content"]'),
      rangeGroup: document.getElementById('tr-range')?.getAttribute('role') ?? '',
      pressedStates: [...document.querySelectorAll('#tr-range button')].map((button) => button.getAttribute('aria-pressed')),
      exportLabel: document.getElementById('gh-export-select')?.getAttribute('aria-label') ?? '',
      stepsTableRows: document.querySelectorAll('#steps-exact-data tbody tr').length,
      stepsTableMeasuredSum: [...document.querySelectorAll('#steps-exact-data tbody tr')].reduce((total, row) => total + (row.dataset.state === 'measured' ? Number(row.dataset.value ?? 0) : 0), 0),
      sleepTableRows: document.querySelectorAll('#sleep-exact-data tbody tr').length,
      stepsCounter: document.querySelector('#sum-steps')?.textContent?.trim() ?? '',
    };
  })())`));
  let axeViolations = [];
  if (axeAudit) {
    try {
      const axeSource = readFileSync(new URL('../astrojs/node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
      await evaluate(cdp, axeSource);
      axeViolations = JSON.parse(await evaluate(cdp, `axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa'] } }).then((result) => JSON.stringify(result.violations.map((violation) => ({ id: violation.id, impact: violation.impact ?? '', nodes: violation.nodes.length, targets: violation.nodes.slice(0, 4).map((node) => String(node.target?.[0] ?? '')), html: violation.nodes.slice(0, 2).map((node) => String(node.html ?? '').slice(0, 160)) }))))`, true));
    } catch (error) {
      axeViolations = [{ id: 'axe-run', impact: 'critical', nodes: 0, error: error instanceof Error ? error.message : String(error) }];
    }
  }
  return { ...base, axeViolations };
}
async function captureScreenshot(cdp, path) {
  // Lazy charts intentionally render only near the viewport. Sweep the page
  // once before a full-page capture so the screenshot shows real rendered
  // synthetic evidence rather than blank below-the-fold placeholders.
  await cdp.send('Runtime.evaluate', {
    expression: `(async () => {
      const step = Math.max(320, Math.floor(window.innerHeight * 0.8));
      for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
        window.scrollTo(0, y);
        await new Promise((resolve) => setTimeout(resolve, 140));
      }
      window.scrollTo(0, 0);
      await new Promise((resolve) => setTimeout(resolve, 250));
    })()`,
    awaitPromise: true,
    returnByValue: true,
  });
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  writeFileSync(path, Buffer.from(shot.data, 'base64'));
}
async function processDelta(beforeProcesses, afterProcesses) {
  const before = new Map(beforeProcesses.map((item) => [item.id, item]));
  const newRenderers = afterProcesses.filter((item) => item.type === 'renderer' && !before.has(item.id));
  const renderer = newRenderers[0] ?? afterProcesses.filter((item) => item.type === 'renderer').at(-1);
  if (!renderer) return {};
  const beforeInfo = before.get(renderer.id);
  return {
    rendererPid: renderer.id,
    cpuMs: Math.max(0, ((renderer.cpuTime ?? 0) - (beforeInfo?.cpuTime ?? 0)) * 1000),
    rssBytes: rssBytes(renderer.id),
    newRenderer: !beforeInfo,
  };
}

async function runConsistency(correctness) {
  const session = await openTrends({ mode: 'consistency', count: 0 });
  await navigateAndSettle(session.cdp);
  const result = JSON.parse(await evaluate(session.cdp, `JSON.stringify({
    steps: document.querySelector('#sum-steps')?.textContent?.trim() ?? '',
    sleep: document.querySelector('#sum-sleep')?.textContent?.trim() ?? '',
    exercise: document.querySelector('#sum-ex')?.textContent?.trim() ?? '',
    stepSummary: document.querySelector('#chart-steps .chart-sr')?.textContent ?? '',
  })`));
  const expectedSteps = consistencyFixture().steps;
  const canonical = correctness.normalizeCivilSeries(expectedSteps, 7, endDate, 'total');
  const expectedTotal = canonical.rows.reduce((total, row) => total + (row.value ?? 0), 0);
  result.expectedSteps = expectedTotal;
  result.pass = Number(result.steps.replace(/[^\d]/g, '')) === expectedTotal && expectedTotal === 3200;
  result.issues = session.issues;
  await closeSession(session);
  return result;
}

async function runOutOfOrder(correctness) {
  const context = { mode: 'large', count: 1000, delayInitial30: true };
  const session = await openTrends(context);
  const navStart = performance.now();
  await session.cdp.send('Page.navigate', { url: `${dashboardUrl}/trends` });
  await waitFor(session.cdp, `document.readyState === 'complete'`, 10000);
  await sleep(100);
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await evaluate(session.cdp, `document.querySelector('#tr-range button[data-days="7"]')?.click()`);
    try {
      await waitFor(session.cdp, `document.querySelector('#tr-title')?.textContent?.includes('7-day')`, 250);
      break;
    } catch {
      // The module listener may still be attaching; retry like a real repeated click.
    }
  }
  await waitFor(session.cdp, `document.querySelector('#tr-title')?.textContent?.includes('7-day')`, 2000);
  await waitFor(session.cdp, `document.querySelector('#chart-steps .chart-sr')?.textContent?.includes('measured days')`, 20000);
  await sleep(1800);
  const state = JSON.parse(await evaluate(session.cdp, `JSON.stringify({
    title: document.querySelector('#tr-title')?.textContent ?? '',
    steps: document.querySelector('#sum-steps')?.textContent?.trim() ?? '',
    summary: document.querySelector('#chart-steps .chart-sr')?.textContent ?? '',
  })`));
  const expected7 = correctness.normalizeCivilSeries(fixtureFor(1000, 7).steps, 7, endDate, 'total').rows.reduce((total, row) => total + (row.value ?? 0), 0);
  const actual = Number(state.steps.replace(/[^\d]/g, ''));
  await closeSession(session);
  return {
    ...state,
    expectedSteps7: expected7,
    elapsedMs: performance.now() - navStart,
    pass: state.title.includes('7-day') && actual === expected7,
    issues: session.issues,
  };
}

async function runRetry(correctness) {
  const context = { mode: 'large', count: 1000, failHrvOnce: true };
  const session = await openTrends(context);
  await navigateAndSettle(session.cdp);
  const before = JSON.parse(await evaluate(session.cdp, `JSON.stringify({
    errorVisible: !document.getElementById('trends-api-error')?.hidden,
    errorText: document.querySelector('#trends-api-error [data-error-message]')?.textContent ?? '',
    sleep: document.querySelector('#sum-sleep')?.textContent?.trim() ?? '',
    steps: document.querySelector('#sum-steps')?.textContent?.trim() ?? '',
  })`));
  await evaluate(session.cdp, `document.querySelector('#trends-api-error [data-retry]')?.click()`);
  await waitFor(session.cdp, `document.getElementById('trends-api-error')?.hidden === true`, 20000);
  await waitFor(session.cdp, `document.querySelector('#chart-steps .chart-sr')?.textContent?.includes('measured days')`, 20000);
  const after = JSON.parse(await evaluate(session.cdp, `JSON.stringify({
    errorVisible: !document.getElementById('trends-api-error')?.hidden,
    sleep: document.querySelector('#sum-sleep')?.textContent?.trim() ?? '',
    steps: document.querySelector('#sum-steps')?.textContent?.trim() ?? '',
  })`));
  const expectedSteps = correctness.normalizeCivilSeries(fixtureFor(1000, 30).steps, 30, endDate, 'total').rows.reduce((total, row) => total + (row.value ?? 0), 0);
  const actual = Number(after.steps.replace(/[^\d]/g, ''));
  const successfulNeighborRequests = session.requestCounts['steps:30'] ?? 0;
  await closeSession(session);
  return {
    before,
    after,
    expectedSteps,
    successfulNeighborRequests,
    pass: before.errorVisible && before.sleep !== '—' && !after.errorVisible && actual === expectedSteps && successfulNeighborRequests === 2,
    issues: session.issues,
  };
}

function filterFixtureSource(rows, label) {
  return rows.filter((row) => {
    const source = row.dataSource && typeof row.dataSource === 'object' ? row.dataSource : null;
    return (source?.displayName ?? source?.name ?? source?.id ?? null) === label;
  });
}

async function runSourceFilter(correctness) {
  const session = await openTrends({ mode: 'large', count: 1000 });
  await navigateAndSettle(session.cdp);
  const initialSummary = await evaluate(session.cdp, `document.querySelector('#chart-steps .chart-sr')?.textContent ?? ''`);
  await evaluate(session.cdp, `(() => { const select = document.getElementById('tr-source-filter'); select.value = 'watch-a'; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const initialSummaryJson = JSON.stringify(initialSummary);
  await waitFor(session.cdp, `document.querySelector('#chart-steps .chart-sr')?.textContent?.includes('measured days') && (document.querySelector('#chart-steps .chart-sr')?.textContent ?? '') !== ${initialSummaryJson}`, 20000);
  await sleep(700);
  const state = JSON.parse(await evaluate(session.cdp, `JSON.stringify({
    value: document.getElementById('tr-source-filter')?.value ?? '',
    options: [...(document.getElementById('tr-source-filter')?.options ?? [])].map((option) => option.value),
    steps: document.querySelector('#sum-steps')?.textContent?.trim() ?? '',
    summary: document.querySelector('#chart-steps .chart-sr')?.textContent ?? '',
  })`));
  const expected = correctness.normalizeCivilSeries(filterFixtureSource(fixtureFor(1000, 30).steps, 'watch-a'), 30, endDate, 'total').rows.reduce((total, row) => total + (row.value ?? 0), 0);
  const actual = Number(state.steps.replace(/[^\d]/g, ''));
  await closeSession(session);
  return {
    ...state,
    expectedStepsWatchA: expected,
    pass: state.value === 'watch-a' && state.options.includes('watch-a') && state.options.includes('watch-b') && actual === expected,
    issues: session.issues,
  };
}

async function runPerformance(count, correctness) {
  const loads = [];
  const interactions = [];
  const cpu = [];
  const rss = [];
  let lastState = null;
  for (let run = 0; run < repeats; run += 1) {
    const context = { mode: 'large', count };
    const session = await openTrends(context, { width: 390, theme: 'dark', lang: 'en' });
    const loadMs = await navigateAndSettle(session.cdp);
    const afterProcesses = await browserProcessSnapshot();
    const proc = await processDelta(session.beforeProcesses, afterProcesses);
    if (proc.cpuMs !== undefined) cpu.push(proc.cpuMs);
    if (proc.rssBytes) rss.push(proc.rssBytes);
    const initialSummary = await evaluate(session.cdp, `document.querySelector('#chart-steps .chart-sr')?.textContent ?? ''`);
    const interactionStart = performance.now();
    await evaluate(session.cdp, `document.querySelector('#tr-range button[data-days="7"]')?.click()`);
    const initialSummaryJson = JSON.stringify(initialSummary);
    await waitFor(session.cdp, `document.querySelector('#tr-title')?.textContent?.includes('7-day') && document.querySelector('#chart-steps .chart-sr')?.textContent?.includes('measured days') && (document.querySelector('#chart-steps .chart-sr')?.textContent ?? '') !== ${initialSummaryJson}`, 30000);
    interactions.push(performance.now() - interactionStart);
    loads.push(loadMs);
    await sleep(700);
    if (run === repeats - 1) {
      lastState = JSON.parse(await evaluate(session.cdp, `JSON.stringify({
        steps: document.querySelector('#sum-steps')?.textContent?.trim() ?? '',
        summary: document.querySelector('#chart-steps .chart-sr')?.textContent ?? '',
        heap: performance.memory ? performance.memory.usedJSHeapSize : null,
      })`));
      const expected = correctness.normalizeCivilSeries(fixtureFor(count, 7).steps, 7, endDate, 'total').rows.reduce((total, row) => total + (row.value ?? 0), 0);
      lastState.expectedSteps7 = expected;
      lastState.exactConsistency = Number(lastState.steps.replace(/[^\d]/g, '')) === expected;
    }
    await closeSession(session);
  }
  return {
    count,
    load: stats(loads),
    interaction: stats(interactions),
    cpuMs: stats(cpu),
    rssBytes: stats(rss),
    lastState,
  };
}

async function runScreenshotMatrix() {
  const cases = [
    { name: 'large-volume-trends-320-dark-ru.png', width: 320, height: 720, theme: 'dark', lang: 'ru', mobile: true },
    { name: 'large-volume-trends-390-light-en.png', width: 390, height: 844, theme: 'light', lang: 'en', mobile: true },
    { name: 'large-volume-trends-1440-dark-en.png', width: 1440, height: 900, theme: 'dark', lang: 'en', mobile: false },
    { name: 'large-volume-trends-1440-light-ru.png', width: 1440, height: 900, theme: 'light', lang: 'ru', mobile: false },
  ];
  const results = [];
  for (const item of cases) {
    const session = await openTrends({ mode: 'large', count: 1000 }, item);
    await navigateAndSettle(session.cdp);
    await sleep(900);
    const accessibility = await accessibilityAudit(session.cdp, item.width === 390 && item.lang === 'en');
    await captureScreenshot(session.cdp, `${outDir}/${item.name}`);
    results.push({ ...item, accessibility, issues: session.issues, pass: accessibility.unlabeled.length === 0 && accessibility.positiveTabIndex === 0 && accessibility.skipLink && accessibility.axeViolations.length === 0 && accessibility.stepsTableRows === 30 && accessibility.sleepTableRows === 30 && Number(accessibility.stepsCounter.replace(/[^\d]/g, '')) === Math.round(accessibility.stepsTableMeasuredSum) });
    await closeSession(session);
  }
  return results;
}

mkdirSync(outDir, { recursive: true });
const vite = await createServer({
  root: new URL('../astrojs', import.meta.url).pathname,
  resolve: { alias: { '@lib': new URL('../astrojs/src/lib', import.meta.url).pathname } },
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'silent',
});
try {
  const correctness = await vite.ssrLoadModule('/src/lib/canvas/measurement-correctness.ts');
  const consistency = await runConsistency(correctness);
  const outOfOrder = await runOutOfOrder(correctness);
  const retry = await runRetry(correctness);
  const sourceFilter = await runSourceFilter(correctness);
  const performanceRuns = [];
  for (const count of browserSizes) performanceRuns.push(await runPerformance(count, correctness));
  const screenshots = await runScreenshotMatrix();
  const output = roundMetrics({
    generatedAt: new Date().toISOString(),
    synthetic: true,
    endDate,
    dashboardUrl,
    consistency,
    outOfOrder,
    retry,
    sourceFilter,
    performance: performanceRuns,
    screenshots,
    pass: consistency.pass && outOfOrder.pass && retry.pass && sourceFilter.pass && performanceRuns.every((run) => run.lastState?.exactConsistency) && screenshots.every((shot) => shot.pass),
  });
  writeFileSync(outJson, `${JSON.stringify(output, null, 2)}\n`);
  console.log(JSON.stringify(output, null, 2));
  console.log(`large-volume browser evidence written: ${outJson}`);
  process.exitCode = output.pass ? 0 : 1;
} finally {
  await vite.close();
}
