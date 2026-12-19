// The backtest behind the likely range.
//
// Pretend it is each of the last 84 mornings in the history. Refit the engine
// using only the sales before that morning (usual day, weekday pattern, event
// lifts), forecast the next 14 days, and compare with what really sold.
// The season curve is the one exception: it comes from the full year, because one
// year of history has no earlier year to learn it from.
//
// The likely range for a forecast is its most likely figure times the 10th and
// 90th percentiles of actual / forecast in that backtest: the band where 8 days
// in 10 fell. Totals (a week, 14 days, the whole chain) get their own percentiles
// from the same backtest, summed the same way, rather than adding daily ranges.

import { fitShop, forecastDay, type History, type KnownEvent } from './forecast.js';

export const BACKTEST_MORNINGS = 84;

export interface BacktestRun {
  /** Day index of each morning. */
  origins: number[];
  /** [origin][shop][k]: forecast and actual for day origin + k, only while it is in the history. */
  forecast: number[][][];
  actual: number[][][];
}

export function runBacktest(
  h: History, seasons: number[][], events: KnownEvent[], closedDates: readonly string[],
  horizon: number, mornings = BACKTEST_MORNINGS,
): BacktestRun {
  const n = h.dates.length;
  const origins: number[] = [];
  const forecast: number[][][] = [];
  const actual: number[][][] = [];
  for (let o = n - mornings; o < n; o++) {
    origins.push(o);
    const f: number[][] = [];
    const a: number[][] = [];
    h.shopIds.forEach((_, s) => {
      const fit = fitShop(h, s, o, seasons[s]!, events);
      const fs: number[] = [];
      const as: number[] = [];
      for (let k = 0; k < horizon && o + k < n; k++) {
        fs.push(forecastDay(fit, h.dates[o + k]!, events, closedDates).p50);
        as.push(h.sales[s]![o + k]!);
      }
      f.push(fs);
      a.push(as);
    });
    forecast.push(f);
    actual.push(a);
  }
  return { origins, forecast, actual };
}

/** actual / forecast for single days, pooled over every morning and every day ahead. */
export function dailyRatios(run: BacktestRun, shops: number[]): number[] {
  const out: number[] = [];
  run.origins.forEach((_, i) => {
    const len = run.forecast[i]![shops[0]!]!.length;
    for (let k = 0; k < len; k++) {
      let f = 0, a = 0;
      for (const s of shops) { f += run.forecast[i]![s]![k]!; a += run.actual[i]![s]![k]!; }
      if (f > 0) out.push(a / f);
    }
  });
  return out;
}

/** actual / forecast for the sum of the first `days` days ahead, from every morning where all of them are known. */
export function totalRatios(run: BacktestRun, shops: number[], days: number): number[] {
  const out: number[] = [];
  run.origins.forEach((_, i) => {
    if (run.forecast[i]![shops[0]!]!.length < days) return;
    let f = 0, a = 0;
    for (const s of shops) for (let k = 0; k < days; k++) { f += run.forecast[i]![s]![k]!; a += run.actual[i]![s]![k]!; }
    if (f > 0) out.push(a / f);
  });
  return out;
}

/** Typical daily error: total absolute error over total actual sales (WAPE). */
export function typicalError(run: BacktestRun, shops: number[]): number {
  let err = 0, sold = 0;
  run.origins.forEach((_, i) => {
    const len = run.forecast[i]![shops[0]!]!.length;
    for (let k = 0; k < len; k++) {
      let f = 0, a = 0;
      for (const s of shops) { f += run.forecast[i]![s]![k]!; a += run.actual[i]![s]![k]!; }
      err += Math.abs(a - f);
      sold += a;
    }
  });
  return err / sold;
}

/** Linear-interpolation quantile (the common "type 7" definition). */
export function quantile(xs: number[], q: number): number {
  if (xs.length === 0) throw new Error('No values for a quantile');
  const sorted = [...xs].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.min(lo + 1, sorted.length - 1);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

export interface Band { low: number; high: number; samples: number }

export function band(ratios: number[]): Band {
  return { low: quantile(ratios, 0.1), high: quantile(ratios, 0.9), samples: ratios.length };
}
