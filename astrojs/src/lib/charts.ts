/**
 * Selective ECharts build + common options for Nothing OS palette:
 * black background, graphite axes, white/gray series, red — heart only.
 */
import type { ECharts } from 'echarts/core';

type EChartsCore = typeof import('echarts/core');
let echartsPromise: Promise<EChartsCore> | null = null;

/**
 * ECharts is ~0.5 MB even in the selective build. Load it lazily on the first
 * non-empty chart render so trend charts never compete with the critical vitals
 * requests; type-only imports above are erased from the initial module graph.
 */
function loadEcharts(): Promise<EChartsCore> {
  echartsPromise ??= import('./echarts-bundle').then((m) => m.echarts as EChartsCore);
  return echartsPromise;
}

function afterPaint(): Promise<void> {
  // Defer the heavy chart bundle until the browser has had a real opportunity
  // to paint critical data that arrived before it. The timeout keeps hidden or
  // background tabs (where rAF may be suspended) from never initializing.
  const frames = new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
  const fallback = new Promise<void>((resolve) => setTimeout(resolve, 250));
  return Promise.race([frames, fallback]);
}

async function afterCriticalPaint(): Promise<void> {
  // Overview's largest content is a vital number driven by /api/summary. Chart
  // responses often arrive immediately afterwards; without this ordering the
  // 545 kB chart bundle evaluates before the first vital ever paints.
  if (!document.getElementById('vitals')) return afterPaint();
  if (document.documentElement.dataset.ghSummarySettled) return afterPaint();
  const settled = new Promise<void>((resolve) => {
    window.addEventListener('gh:summary-settled', () => resolve(), { once: true });
  });
  const fallback = new Promise<void>((resolve) => setTimeout(resolve, 3000));
  await Promise.race([settled, fallback]);
  return afterPaint();
}

// ─── Nothing OS Palette ─────────────────────────────────────────────────────
export const RED = '#d71921';    // single accent — heart
export const RED_TEXT = '#ff4d54'; // lighter for small text (WCAG AA on #000)
export const WHITE = '#f2f2f2';
export const GRAY = '#8a8a8a';
export const GRAY_LT = '#c4c4c4';
export const DIM = '#3d3d3d';

export const AXIS_COLOR = '#1f1f1f';
export const LABEL_COLOR = '#7a7a7a';
const TOOLTIP_BG = '#000000';

/** Base chart options: transparent background, thin axes, black tooltip. */
export function baseOpts(): Record<string, unknown> {
  return {
    backgroundColor: 'transparent',
    animationDuration: 500,
    textStyle: { fontFamily: "'IBM Plex Mono', monospace" },
    tooltip: {
      backgroundColor: TOOLTIP_BG,
      borderColor: DIM,
      textStyle: { color: WHITE, fontSize: 11 },
    },
    grid: { left: 38, right: 12, top: 12, bottom: 22 },
  };
}

export function timeAxis(): Record<string, unknown> {
  return {
    type: 'category',
    axisLine: { lineStyle: { color: AXIS_COLOR } },
    axisTick: { show: false },
    axisLabel: { color: LABEL_COLOR, fontSize: 10 },
  };
}

export function valueAxis(unit = ''): Record<string, unknown> {
  return {
    type: 'value',
    splitLine: { lineStyle: { color: AXIS_COLOR, opacity: 0.35 } },
    axisLabel: {
      color: LABEL_COLOR,
      fontSize: 10,
      formatter: (v: number) => `${v}${unit}`,
    },
  };
}

/**
 * Initialize a lazily backed chart in container + resize.
 *
 * The object has the small ECharts surface used by the dashboard, but the real
 * library is not requested until the first setOption/paintEmpty call. Empty
 * sections therefore cost no chart payload at all, and vitals/API requests win
 * the initial bandwidth on slow connections.
 */
export function initChart(el: HTMLElement): ECharts {
  let real: ECharts | null = null;
  let realPromise: Promise<ECharts | null> | null = null;
  let ro: ResizeObserver | null = null;
  let disposed = false;
  const queued: Parameters<ECharts['setOption']>[] = [];

  const attach = (chart: ECharts): void => {
    ro = new ResizeObserver(() => chart.resize());
    ro.observe(el);
  };

  const ensureReal = (): Promise<ECharts | null> => {
    if (disposed) return Promise.resolve(null);
    if (real) return Promise.resolve(real);
    realPromise ??= afterCriticalPaint().then(loadEcharts)
      .then((echarts) => {
        if (disposed) return null;
        const sr = el.querySelector('.chart-sr');
        real = echarts.init(el);
        // ECharts owns the host content, but the hidden exact-value summary is
        // part of the accessible chart contract rather than a canvas child.
        if (sr) el.appendChild(sr);
        attach(real);
        for (const args of queued.splice(0)) real.setOption(...args);
        return real;
      })
      .catch(() => {
        realPromise = null;
        el.textContent = 'chart unavailable';
        return null;
      });
    return realPromise;
  };

  const lazy = {
    setOption(...args: Parameters<ECharts['setOption']>): void {
      if (disposed) return;
      // Remove a cheap empty-state text label when real series arrive while
      // preserving the visually hidden exact chart summary used by assistive tech.
      for (const node of [...el.childNodes]) {
        if (node.nodeType === Node.TEXT_NODE) node.remove();
      }
      if (real) {
        real.setOption(...args);
        return;
      }
      queued.push(args);
      void ensureReal();
    },
    resize(): void {
      real?.resize();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      queued.length = 0;
      ro?.disconnect();
      real?.dispose();
      real = null;
    },
    getDataURL(...args: Parameters<ECharts['getDataURL']>): string {
      return real ? real.getDataURL(...args) : '';
    },
  };

  Object.assign(lazy, {
    __ghIsReal: () => real !== null,
    __ghHost: el,
  });

  return lazy as unknown as ECharts;
}

/**
 * Empty chart state: muted label centered instead of a hole with
 * a hanging label. notMerge=true — the next setOption with data (also with
 * notMerge) will erase this graphic automatically.
 */
export function paintEmpty(chart: ECharts, label = 'no data'): void {
  const lazyProbe = chart as ECharts & { __ghIsReal?: () => boolean; __ghHost?: HTMLElement };
  if (lazyProbe.__ghIsReal && !lazyProbe.__ghIsReal() && lazyProbe.__ghHost) {
    // Do not download the whole chart library only to render a text empty state.
    const sr = lazyProbe.__ghHost.querySelector('.chart-sr');
    lazyProbe.__ghHost.textContent = label;
    if (sr) lazyProbe.__ghHost.appendChild(sr);
    return;
  }
  chart.setOption(
    {
      backgroundColor: 'transparent',
      animation: false,
      tooltip: { show: false },
      xAxis: { show: false, type: 'category', data: [] },
      yAxis: { show: false, type: 'value' },
      series: [],
      graphic: [
        {
          type: 'text',
          left: 'center',
          top: 'middle',
          style: {
            text: label,
            fill: LABEL_COLOR,
            fontSize: 11,
            fontFamily: "'IBM Plex Mono', monospace",
          },
        },
      ],
    },
    true,
  );
}

/**
 * Render the current chart to a data URL (PNG by default) or SVG for download.
 * Returns `null` on error / no instance.
 */
export function chartDataUrl(
  chart: ECharts | undefined | null,
  format: 'png' | 'svg' = 'png',
): string | null {
  if (!chart) return null;
  try {
    const isSvg = format === 'svg';
    // SVG renderer is not bundled here; PNG is the reliable path.
    if (isSvg) return null;
    const url = chart.getDataURL({
      type: 'png',
      pixelRatio: 2,
      backgroundColor: '#000000',
    });
    return typeof url === 'string' && url.length ? url : null;
  } catch {
    return null;
  }
}

/** Trigger a download of a data URL (PNG) with the configured stem + date. */
export function downloadChartPng(
  chart: ECharts | undefined | null,
  stem: string,
): boolean {
  const url = chartDataUrl(chart, 'png');
  if (!url) return false;
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = `${stem}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return true;
  } catch {
    return false;
  }
}
