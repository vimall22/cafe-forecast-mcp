// The forecast engine. Small on purpose, so every figure can be explained:
//
//   most likely = usual day lately x weekday x season change x event lift
//
// An "ordinary" day is an open day with nothing on the known calendar (no event,
// no college break).
// - Usual day lately: the average of the last 28 ordinary days, after taking out
//   the weekday pattern and the season, put back at the season of those days.
// - Weekday: each weekday's share of its own week, averaged over the last 12
//   complete weeks that had at least 3 ordinary days. A weekday that was closed
//   in most of those weeks is closed.
// - Season: each shop's average ordinary day by calendar month over the past year
//   (weekday pattern taken out), relative to its yearly average, joined smoothly
//   between months. The season change is the season on the day over the average
//   season of the usual-day window.
// - Event lift: how much each calendar item (an event or a break) moved each shop
//   the last times it ran, against the 28 nearest ordinary days. One that has not
//   run before adds nothing.
//
// The likely range comes from the backtest (backtest.ts).

import { dayOfWeek, interpolateMonthly, monthIndex } from '../data/calendar.js';
import type { SalesRow } from '../data/generate.js';

export const PROFILE_WEEKS = 12;
export const LEVEL_DAYS = 28;
export const NEIGHBOUR_DAYS = 28;

export interface KnownEvent {
  id: string;
  name: string;
  kind: 'event' | 'break';
  dates: string[];
  shopIds: string[];
}

/** Sales by shop and day, aligned on one list of dates. */
export interface History {
  dates: string[];
  shopIds: string[];
  open: boolean[][];
  sales: number[][];
  /** Event ids touching each shop on each day. */
  events: string[][][];
}

export function buildHistory(rows: SalesRow[], shopIds: string[], events: KnownEvent[]): History {
  const dates = [...new Set(rows.map((r) => r.date))].sort();
  const dateAt = new Map(dates.map((d, i) => [d, i]));
  const shopAt = new Map(shopIds.map((s, i) => [s, i]));
  const open = shopIds.map(() => dates.map(() => false));
  const sales = shopIds.map(() => dates.map(() => 0));
  const seen = shopIds.map(() => dates.map(() => false));
  for (const r of rows) {
    const s = shopAt.get(r.shopId);
    const d = dateAt.get(r.date);
    if (s === undefined || d === undefined) throw new Error(`Unknown shop or date in row ${r.shopId} ${r.date}`);
    open[s]![d] = r.open;
    sales[s]![d] = r.sales;
    seen[s]![d] = true;
  }
  if (seen.some((row) => row.some((x) => !x))) throw new Error('The sales history has gaps: every shop needs every date.');
  const ev = shopIds.map((shopId) => dates.map((date) => eventsOn(events, shopId, date)));
  return { dates, shopIds, open, sales, events: ev };
}

export function eventsOn(events: KnownEvent[], shopId: string, date: string): string[] {
  return events.filter((e) => e.dates.includes(date) && e.shopIds.includes(shopId)).map((e) => e.id);
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export interface WeekdayProfile {
  /** Mon..Sun, averaging 1 over open weekdays; 0 when closed. */
  index: number[];
  closed: boolean[];
}

/** Each weekday's share of its own week, over the last 12 complete Mon-Sun weeks before `end` with 3+ ordinary days. */
export function weekdayProfile(h: History, s: number, end: number): WeekdayProfile {
  let lastSunday = end - 1;
  while (lastSunday >= 0 && dayOfWeek(h.dates[lastSunday]!) !== 6) lastSunday--;
  const shares: number[][] = [[], [], [], [], [], [], []];
  const openCount = [0, 0, 0, 0, 0, 0, 0];
  let weeks = 0;
  for (let last = lastSunday; weeks < PROFILE_WEEKS && last - 6 >= 0; last -= 7) {
    const first = last - 6;
    const usable: number[] = [];
    for (let d = first; d <= last; d++) {
      if (h.open[s]![d] && h.events[s]![d]!.length === 0) usable.push(d);
    }
    if (usable.length < 3) continue;
    const base = mean(usable.map((d) => h.sales[s]![d]!));
    if (base <= 0) continue;
    weeks++;
    for (let d = first; d <= last; d++) if (h.open[s]![d]) openCount[d - first]!++;
    for (const d of usable) shares[d - first]!.push(h.sales[s]![d]! / base);
  }
  if (weeks === 0) throw new Error('Need at least one complete week with ordinary days.');
  const closed = openCount.map((n) => n * 2 < weeks);
  const raw = shares.map((xs, dow) => (closed[dow] ? 0 : xs.length ? mean(xs) : 1));
  const avg = mean(raw.filter((_, dow) => !closed[dow]));
  return { index: raw.map((x, dow) => (closed[dow] ? 0 : x / avg)), closed };
}

/** Monthly season values (Jan..Dec), relative to the shop's yearly average, from the whole history. */
export function seasonCurve(h: History, s: number, weekday: WeekdayProfile): number[] {
  const sum = new Array<number>(12).fill(0);
  const count = new Array<number>(12).fill(0);
  let all = 0;
  let n = 0;
  h.dates.forEach((date, d) => {
    const idx = weekday.index[dayOfWeek(date)]!;
    if (!h.open[s]![d] || idx === 0 || h.events[s]![d]!.length > 0) return;
    const x = h.sales[s]![d]! / idx;
    const m = monthIndex(date);
    sum[m] += x;
    count[m]!++;
    all += x;
    n++;
  });
  const yearly = all / n;
  return sum.map((x, m) => (count[m] ? x / count[m]! / yearly : 1));
}

export interface ShopFit {
  shopId: string;
  weekday: WeekdayProfile;
  season: number[];
  /** Average of the last 28 ordinary days with weekday and season taken out. */
  level: number;
  /** Average season value over those 28 days. */
  recentSeason: number;
  /** First and last date of the usual-day window. */
  window: { from: string; to: string; days: number };
  /** level x recentSeason: what a usual day has looked like lately. */
  usualDay: number;
  /** Learned lift per event id; null when the event has not run before. */
  lifts: Record<string, { lift: number; days: number } | null>;
}

function deseasoned(h: History, s: number, d: number, weekday: WeekdayProfile, season: number[]): number | null {
  const date = h.dates[d]!;
  const idx = weekday.index[dayOfWeek(date)]!;
  if (!h.open[s]![d] || idx === 0 || h.events[s]![d]!.length > 0) return null;
  return h.sales[s]![d]! / (idx * interpolateMonthly(season, date));
}

/** Fit one shop on the history before day index `end`, with a given season curve. */
export function fitShop(h: History, s: number, end: number, season: number[], events: KnownEvent[]): ShopFit {
  const weekday = weekdayProfile(h, s, end);
  const values: number[] = [];
  const seasons: number[] = [];
  let from = end;
  for (let d = end - 1; d >= 0 && values.length < LEVEL_DAYS; d--) {
    const v = deseasoned(h, s, d, weekday, season);
    if (v === null) continue;
    values.push(v);
    seasons.push(interpolateMonthly(season, h.dates[d]!));
    from = d;
  }
  if (values.length === 0) throw new Error(`No ordinary days for ${h.shopIds[s]} before ${h.dates[end]}`);
  const level = mean(values);
  const recentSeason = mean(seasons);
  const window = { from: h.dates[from]!, to: h.dates[end - 1]!, days: values.length };

  const shopId = h.shopIds[s]!;
  const lifts: ShopFit['lifts'] = {};
  for (const e of events) {
    if (!e.shopIds.includes(shopId)) continue;
    const ratios: number[] = [];
    for (let j = 0; j < end; j++) {
      // Learn only from days where this one event, and nothing else, touched the shop.
      const on = h.events[s]![j]!;
      if (on.length !== 1 || on[0] !== e.id || !h.open[s]![j]) continue;
      const idx = weekday.index[dayOfWeek(h.dates[j]!)]!;
      if (idx === 0) continue;
      // The 28 nearest usable days, earlier day first on a tie.
      const near: number[] = [];
      for (let dist = 1; near.length < NEIGHBOUR_DAYS && (j - dist >= 0 || j + dist < end); dist++) {
        for (const k of [j - dist, j + dist]) {
          if (k < 0 || k >= end || near.length >= NEIGHBOUR_DAYS) continue;
          const v = deseasoned(h, s, k, weekday, season);
          if (v !== null) near.push(v);
        }
      }
      if (near.length === 0) continue;
      const around = mean(near);
      const expected = around * idx * interpolateMonthly(season, h.dates[j]!);
      ratios.push(h.sales[s]![j]! / expected);
    }
    lifts[e.id] = ratios.length ? { lift: mean(ratios), days: ratios.length } : null;
  }
  return { shopId, weekday, season, level, recentSeason, window, usualDay: level * recentSeason, lifts };
}

export interface DayForecast {
  date: string;
  open: boolean;
  /** Unrounded most likely sales. 0 when closed. */
  p50: number;
  weekdayIndex: number;
  /** Season on the day over the average season of the usual-day window. */
  seasonChange: number;
  eventIds: string[];
  /** Product of the learned lifts of the events that day (1 when none). */
  eventLift: number;
}

export function forecastDay(fit: ShopFit, date: string, events: KnownEvent[], closedDates: readonly string[]): DayForecast {
  const dow = dayOfWeek(date);
  const eventIds = eventsOn(events, fit.shopId, date);
  const weekdayIndex = fit.weekday.index[dow]!;
  const seasonChange = interpolateMonthly(fit.season, date) / fit.recentSeason;
  let eventLift = 1;
  for (const id of eventIds) eventLift *= fit.lifts[id]?.lift ?? 1;
  const open = !fit.weekday.closed[dow] && !closedDates.includes(date);
  const p50 = open ? fit.usualDay * weekdayIndex * seasonChange * eventLift : 0;
  return { date, open, p50, weekdayIndex, seasonChange, eventIds, eventLift };
}

/** Season curves for every shop, from the full history and the latest weekday profile. */
export function seasonCurves(h: History): number[][] {
  return h.shopIds.map((_, s) => seasonCurve(h, s, weekdayProfile(h, s, h.dates.length)));
}
