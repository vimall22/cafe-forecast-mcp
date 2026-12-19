// Builds data/snapshot.json from the sales history and the engine. This is the
// only place figures are computed and worded. The server reads the result.

import { AREAS, CHAIN, EVENTS, FORECAST_VERSION, SHOPS } from '../data/chain.js';
import { addDays, dateRange, dayOfWeek, isWeekend, longLabel, shortLabel, WEEKDAY_NAMES, dateLabel } from '../data/calendar.js';
import type { SalesRow } from '../data/generate.js';
import type {
  Alert, Backtest, DayEvent, EventAhead, ForecastDay, RecentDay, Scope, ShopModel, Snapshot, Total, Verdict, Week, WeekScope,
} from '../snapshot-types.js';
import { BACKTEST_MORNINGS, band, dailyRatios, runBacktest, totalRatios, typicalError, type BacktestRun } from './backtest.js';
import { change, count, factor, list, money, moneyRange, percent, round10, startNumber, thousands } from './format.js';
import { buildHistory, fitShop, forecastDay, seasonCurves, type DayForecast, type History, type KnownEvent, type ShopFit } from './forecast.js';

export const DATA_NOTICE = 'Synthetic demo data: an invented coffee chain, not real figures.';
export const MAX_BYTES = 300_000;
/** Writing rules for everything the connector can repeat: no dashes as punctuation, no broken numbers. */
export const BANNED = /[\u2013\u2014]|\bNaN\b|\bundefined\b|\bInfinity\b|\[object Object\]/g;

const $ = (n: number) => money(n, CHAIN.symbol);
const $range = (a: number, b: number) => moneyRange(a, b, CHAIN.symbol);
const r4 = (x: number) => Math.round(x * 10_000) / 10_000;

export function knownEvents(): KnownEvent[] {
  return EVENTS.map(({ id, name, kind, dates, shopIds }) => ({ id, name, kind, dates: [...dates], shopIds: [...shopIds] }));
}

function figure(p50: number, low: number, high: number) {
  const p10 = round10(p50 * low);
  const p90 = round10(p50 * high);
  return { p10, p50, p90, mostLikely: $(p50), likelyRange: $range(p10, p90) };
}

function span(dates: string[]): string {
  return dates.length === 1 ? shortLabel(dates[0]!) : `${shortLabel(dates[0]!)} to ${shortLabel(dates[dates.length - 1]!)}`;
}

const VERDICT_LABEL: Record<Verdict, string> = { ahead: 'Ahead', on_track: 'On track', at_risk: 'At risk', behind: 'Behind' };
const VERDICT_WORDS: Record<Verdict, string> = { ahead: 'ahead', on_track: 'on track', at_risk: 'at risk', behind: 'behind' };

export function buildSnapshot(rows: SalesRow[]): Snapshot {
  const events = knownEvents();
  const shopIds = SHOPS.map((s) => s.id);
  const h: History = buildHistory(rows, shopIds, events);
  const n = h.dates.length;
  if (h.dates[0] !== CHAIN.historyFrom || h.dates[n - 1] !== CHAIN.historyTo) throw new Error('The sales history does not match the configured dates.');
  if (addDays(CHAIN.historyTo, 1) !== CHAIN.asOf) throw new Error('The forecast must start the day after the history ends.');

  const seasons = seasonCurves(h);
  const fits: ShopFit[] = SHOPS.map((_, s) => fitShop(h, s, n, seasons[s]!, events));
  const run: BacktestRun = runBacktest(h, seasons, events, CHAIN.closedDates, CHAIN.horizon);
  const dates = dateRange(CHAIN.asOf, addDays(CHAIN.asOf, CHAIN.horizon - 1));
  const raw: DayForecast[][] = fits.map((fit) => dates.map((d) => forecastDay(fit, d, events, CHAIN.closedDates)));
  /** Each shop's most likely figure per day, rounded to $10. Every total adds these. */
  const p50: number[][] = raw.map((days) => days.map((f) => (f.open ? round10(f.p50) : 0)));
  const eventName = new Map(events.map((e) => [e.id, e.name]));

  const soldDates = dateRange(CHAIN.weekFrom, CHAIN.historyTo);
  const restDates = dateRange(CHAIN.asOf, CHAIN.weekTo);
  const recentDates = h.dates.slice(n - 14);
  const last7Dates = h.dates.slice(n - 7);
  const totalSizes = [restDates.length, 7, 14];

  const backtestFor = (shops: number[]): Backtest => {
    const daily = band(dailyRatios(run, shops));
    const totals: Record<string, { low: number; high: number; samples: number }> = {};
    for (const k of totalSizes) {
      const b = band(totalRatios(run, shops, k));
      totals[String(k)] = { low: r4(b.low), high: r4(b.high), samples: b.samples };
    }
    const err = typicalError(run, shops);
    return {
      typicalError: r4(err), typicalErrorLabel: percent(err),
      low: r4(daily.low), high: r4(daily.high), samples: daily.samples,
      totals: totals as Backtest['totals'],
    };
  };

  const actualOn = (shops: number[], date: string) => {
    const d = h.dates.indexOf(date);
    return shops.reduce((a, s) => a + h.sales[s]![d]!, 0);
  };
  const openOn = (shops: number[], date: string) => {
    const d = h.dates.indexOf(date);
    return shops.some((s) => h.open[s]![d]);
  };

  function shopDay(s: number, i: number, bt: Backtest): ForecastDay {
    const shop = SHOPS[s]!;
    const f = raw[s]![i]!;
    const date = dates[i]!;
    const weekday = WEEKDAY_NAMES[dayOfWeek(date)]!;
    const weekend = isWeekend(date);
    const dayEvents: DayEvent[] = f.eventIds.map((id) => {
      const l = fits[s]!.lifts[id];
      return { id, name: eventName.get(id)!, liftLabel: l ? change(l.lift) : 'no past run' };
    });
    const line = weekend ? shop.staffing.weekend : shop.staffing.weekday;
    const staffingLabel = `${weekend ? 'weekend' : 'weekday'} staffing plan (built for up to ${$(line)} in sales)`;
    if (!f.open) {
      const why = CHAIN.closedDates.includes(date)
        ? `Closed: every shop is closed on ${shortLabel(date)}.`
        : `Closed: ${shop.name} does not open on ${weekday}s.`;
      return {
        date, label: shortLabel(date), weekday, weekend, open: false, events: dayEvents,
        p10: 0, p50: 0, p90: 0, mostLikely: 'Closed', likelyRange: 'Closed', why,
        staffing: { line, lineLabel: $(line), label: staffingLabel, status: 'closed' },
      };
    }
    const fig = figure(p50[s]![i]!, bt.low, bt.high);
    const fit = fits[s]!;
    const eventParts = f.eventIds.map((id) => {
      const l = fit.lifts[id];
      return l ? ` × ${eventName.get(id)} ${factor(l.lift)}` : ` × ${eventName.get(id)} 1.00 (no past run)`;
    }).join('');
    const why = `Usual day lately ${$(round10(fit.usualDay))} × ${weekday} ${factor(f.weekdayIndex)} × season ${factor(f.seasonChange)}${eventParts} = ${fig.mostLikely} most likely.`;
    const status = fig.p50 > line ? 'tight' : fig.p90 > line ? 'could_run_tight' : 'ok';
    return {
      date, label: shortLabel(date), weekday, weekend, open: true, events: dayEvents, ...fig, why,
      parts: { usualDay: Math.round(fit.usualDay), weekdayIndex: r4(f.weekdayIndex), seasonChange: r4(f.seasonChange), eventLift: r4(f.eventLift) },
      staffing: { line, lineLabel: $(line), label: staffingLabel, status },
    };
  }

  function groupDay(shops: number[], i: number, bt: Backtest, name: string): ForecastDay {
    const date = dates[i]!;
    const open = shops.some((s) => raw[s]![i]!.open);
    const ids = [...new Set(shops.flatMap((s) => raw[s]![i]!.eventIds))];
    const dayEvents: DayEvent[] = events.filter((e) => ids.includes(e.id)).map((e) => ({ id: e.id, name: e.name }));
    const base = { date, label: shortLabel(date), weekday: WEEKDAY_NAMES[dayOfWeek(date)]!, weekend: isWeekend(date), events: dayEvents };
    if (!open) {
      return { ...base, open: false, p10: 0, p50: 0, p90: 0, mostLikely: 'Closed', likelyRange: 'Closed', why: `Closed: no ${name} shop opens on ${shortLabel(date)}.` };
    }
    const total = shops.reduce((a, s) => a + p50[s]![i]!, 0);
    const fig = figure(total, bt.low, bt.high);
    const openShops = shops.filter((s) => raw[s]![i]!.open).length;
    return { ...base, open: true, ...fig, why: `The sum of the most likely figures of ${count(openShops, 'open shop')} (${fig.mostLikely}); the range comes from the backtest of this total.` };
  }

  function total(shops: number[], from: number, k: number, bt: Backtest): Total {
    let sum = 0;
    for (let i = from; i < from + k; i++) for (const s of shops) sum += p50[s]![i]!;
    const b = bt.totals[String(k) as '5' | '7' | '14'];
    const slice = dates.slice(from, from + k);
    return { from: slice[0]!, to: slice[slice.length - 1]!, label: span(slice), ...figure(sum, b.low, b.high) };
  }

  function makeScope(kind: Scope['kind'], id: string, name: string, shops: number[], areaId?: string): Scope {
    const bt = backtestFor(shops);
    const days = dates.map((_, i) => (kind === 'shop' ? shopDay(shops[0]!, i, bt) : groupDay(shops, i, bt, name)));
    const next7 = total(shops, 0, 7, bt);
    const next14 = total(shops, 0, 14, bt);
    const last7Actual = last7Dates.reduce((a, d) => a + actualOn(shops, d), 0);
    const recent: RecentDay[] = recentDates.map((d) => {
      const actual = actualOn(shops, d);
      return { date: d, label: shortLabel(d), open: openOn(shops, d), actual, actualLabel: openOn(shops, d) ? $(actual) : 'Closed' };
    });
    let busiest = days[0]!;
    for (const d of days) if (d.p50 > busiest.p50) busiest = d;
    const scope: Scope = {
      id, kind, name, ...(areaId ? { areaId } : {}), shopIds: shops.map((s) => SHOPS[s]!.id),
      days, next7, next14,
      last7: { from: last7Dates[0]!, to: last7Dates[6]!, label: span(last7Dates), actual: last7Actual, actualLabel: $(last7Actual) },
      changeVsLast7: change(next7.p50 / last7Actual),
      recent,
      busiest: { date: busiest.date, label: busiest.label, mostLikely: busiest.mostLikely },
      backtest: bt,
      rangeRule: `Most likely × ${factor(bt.low)} to × ${factor(bt.high)} for a single day: the 10th and 90th percentiles of the actual-to-forecast ratio in an ${BACKTEST_MORNINGS}-morning backtest (${thousands(bt.samples)} days).`,
    };
    if (kind === 'shop') scope.model = shopModel(shops[0]!);
    return scope;
  }

  function shopModel(s: number): ShopModel {
    const fit = fits[s]!;
    const shop = SHOPS[s]!;
    return {
      usualDay: Math.round(fit.usualDay),
      usualDayLabel: $(round10(fit.usualDay)),
      window: { from: fit.window.from, to: fit.window.to, label: `${shortLabel(fit.window.from)} to ${shortLabel(fit.window.to)}`, days: fit.window.days },
      weekday: WEEKDAY_NAMES.map((day, dow) => ({ day, index: r4(fit.weekday.index[dow]!), label: fit.weekday.closed[dow] ? 'closed' : factor(fit.weekday.index[dow]!) })),
      closedDays: WEEKDAY_NAMES.filter((_, dow) => fit.weekday.closed[dow]),
      season: fit.season.map(r4),
      lifts: events.filter((e) => e.shopIds.includes(shop.id)).map((e) => {
        const l = fit.lifts[e.id];
        return { eventId: e.id, name: e.name, kind: e.kind, lift: l ? r4(l.lift) : null, liftLabel: l ? change(l.lift) : 'no past run', pastDays: l ? l.days : 0 };
      }),
      staffing: { weekday: shop.staffing.weekday, weekend: shop.staffing.weekend, weekdayLabel: $(shop.staffing.weekday), weekendLabel: $(shop.staffing.weekend) },
    };
  }

  // Scopes: the chain, each area, each shop.
  const scopes: Record<string, Scope> = {};
  const order: string[] = [];
  const all = SHOPS.map((_, s) => s);
  scopes.chain = makeScope('chain', 'chain', CHAIN.name, all);
  order.push('chain');
  for (const a of AREAS) {
    scopes[a.id] = makeScope('area', a.id, a.name, all.filter((s) => SHOPS[s]!.areaId === a.id));
    order.push(a.id);
  }
  SHOPS.forEach((shop, s) => {
    scopes[shop.id] = makeScope('shop', shop.id, shop.name, [s], shop.areaId);
    order.push(shop.id);
  });

  // This week against target.
  const restIdx = restDates.map((d) => dates.indexOf(d));
  const weekScopes: Record<string, WeekScope> = {};
  for (const id of order) {
    const sc = scopes[id]!;
    const shops = sc.shopIds.map((x) => shopIds.indexOf(x));
    const sold = soldDates.reduce((a, d) => a + actualOn(shops, d), 0);
    const rest = restIdx.reduce((a, i) => a + shops.reduce((b, s) => b + p50[s]![i]!, 0), 0);
    const b = sc.backtest.totals[String(restDates.length) as '5'];
    const landing = {
      p10: round10(sold + rest * b.low), p50: round10(sold + rest), p90: round10(sold + rest * b.high),
    };
    const target = shops.reduce((a, s) => a + SHOPS[s]!.weeklyTarget, 0);
    const gap = landing.p50 - target;
    const verdict: Verdict = landing.p10 >= target ? 'ahead' : landing.p50 >= target ? 'on_track' : landing.p90 >= target ? 'at_risk' : 'behind';
    const gapLabel = gap >= 0 ? `${$(gap)} above the ${$(target)} target` : `${$(-gap)} short of the ${$(target)} target`;
    const lines: Record<Verdict, string> = {
      ahead: `${sc.name} is ahead: most likely ${$(landing.p50)}, ${gapLabel}, and even the bottom of the likely range (${$(landing.p10)}) clears it.`,
      on_track: `${sc.name} is on track: most likely ${$(landing.p50)}, ${gapLabel}, though the bottom of the likely range (${$(landing.p10)}) falls short.`,
      at_risk: `${sc.name} is at risk: most likely ${$(landing.p50)}, ${gapLabel}, but the top of the likely range (${$(landing.p90)}) would reach it.`,
      behind: `${sc.name} is behind: most likely ${$(landing.p50)}, ${gapLabel}, and even the top of the likely range (${$(landing.p90)}) falls short.`,
    };
    weekScopes[id] = {
      scopeId: id, kind: sc.kind, name: sc.name,
      soldSoFar: sold, soldSoFarLabel: $(sold),
      restMostLikely: rest, restMostLikelyLabel: $(rest),
      landing: { ...landing, mostLikely: $(landing.p50), likelyRange: $range(landing.p10, landing.p90) },
      target, targetLabel: $(target), gap, gapLabel,
      verdict, verdictLabel: VERDICT_LABEL[verdict], line: lines[verdict],
    };
  }
  const week: Week = {
    from: CHAIN.weekFrom, to: CHAIN.weekTo, label: span([CHAIN.weekFrom, CHAIN.weekTo]),
    soldDays: span(soldDates), restDays: span(restDates), scopes: weekScopes,
  };

  // Alerts and decisions.
  const tight: Alert[] = [];
  SHOPS.forEach((shop) => {
    for (const d of scopes[shop.id]!.days) {
      if (!d.staffing || (d.staffing.status !== 'tight' && d.staffing.status !== 'could_run_tight')) continue;
      const evs = d.events.length ? ` ${d.events.map((e) => `${e.name} (${e.liftLabel})`).join(', ')}.` : '';
      const which = d.weekend ? 'weekend' : 'weekday';
      if (d.staffing.status === 'tight') {
        tight.push({
          id: '', kind: 'run_tight', severity: 'high', shopId: shop.id, shopName: shop.name, areaId: shop.areaId, date: d.date, dateLabel: d.label,
          title: `${shop.name} is likely to run tight on ${d.label}`,
          reason: `Most likely ${d.mostLikely} (likely range ${d.likelyRange}) against a ${which} staffing plan built for up to ${$(d.staffing.line)} in sales.${evs}`,
          step: 'Add a person for the busy hours and size the bake and milk order to the most likely figure.',
        });
      } else {
        tight.push({
          id: '', kind: 'run_tight', severity: 'medium', shopId: shop.id, shopName: shop.name, areaId: shop.areaId, date: d.date, dateLabel: d.label,
          title: `${shop.name} could run tight on ${d.label}`,
          reason: `Most likely ${d.mostLikely}, but the top of the likely range (${$(d.p90)}) is above the ${which} staffing line of ${$(d.staffing.line)}.${evs}`,
          step: 'Keep one person on call and some extra stock ready.',
        });
      }
    }
  });
  tight.sort((a, b) => a.date!.localeCompare(b.date!) || (a.severity === b.severity ? 0 : a.severity === 'high' ? -1 : 1) || shopIds.indexOf(a.shopId) - shopIds.indexOf(b.shopId));
  const targetAlerts: Alert[] = [];
  for (const verdict of ['behind', 'at_risk'] as const) {
    SHOPS.forEach((shop) => {
      const w = weekScopes[shop.id]!;
      if (w.verdict !== verdict) return;
      targetAlerts.push({
        id: '', kind: 'behind_target', severity: verdict === 'behind' ? 'high' : 'medium', shopId: shop.id, shopName: shop.name, areaId: shop.areaId,
        date: null, dateLabel: null,
        title: verdict === 'behind' ? `${shop.name} is behind this week's target` : `${shop.name} is at risk on this week's target`,
        reason: w.line,
        step: verdict === 'behind'
          ? `Even the top of the likely range misses. Plan a push for ${week.restDays}, or agree a new target.`
          : `The likely range still reaches the target. Watch ${week.restDays} and plan a small push if the first of those days comes in low.`,
      });
    });
  }
  const alerts = [...targetAlerts, ...tight].map((a, i) => ({ ...a, id: `A${String(i + 1).padStart(2, '0')}` }));

  // Events in the forecast window.
  const eventsAhead: EventAhead[] = events.filter((e) => e.dates.some((d) => dates.includes(d))).map((e) => {
    const inWindow = e.dates.filter((d) => dates.includes(d));
    return {
      id: e.id, name: e.name, kind: e.kind, dates: inWindow, dateLabel: span(inWindow),
      shops: e.shopIds.map((sid) => {
        const s = shopIds.indexOf(sid);
        const l = fits[s]!.lifts[e.id];
        return { shopId: sid, shopName: SHOPS[s]!.name, lift: l ? r4(l.lift) : null, liftLabel: l ? change(l.lift) : 'no past run', pastDays: l ? l.days : 0 };
      }),
    };
  });

  // The overview's own words.
  const chain = scopes.chain!;
  const busiestDay = chain.days.find((d) => d.date === chain.busiest.date)!;
  const highs = tight.filter((a) => a.severity === 'high').length;
  const mediums = tight.length - highs;
  const chainWeek = weekScopes.chain!;
  const onBusiest = busiestDay.events.map((e) => e.name);
  const headline = `${busiestDay.label} is the busiest day ahead for the chain at ${busiestDay.mostLikely}${onBusiest.length ? `, with the ${list(onBusiest)}` : ''}. ` +
    `${startNumber(highs)} shop-days are likely to run tight in the next 14 days, and ${mediums} more could. ` +
    `This week the chain is ${VERDICT_WORDS[chainWeek.verdict]} for its ${chainWeek.targetLabel} target.`;
  const byVerdict = (v: Verdict) => SHOPS.filter((s) => weekScopes[s.id]!.verdict === v).map((s) => s.name);
  const good = byVerdict('ahead').length + byVerdict('on_track').length;
  const shopsLine = `${good} of ${SHOPS.length} shops are on track or ahead this week.` +
    (byVerdict('at_risk').length ? ` At risk: ${list(byVerdict('at_risk'))}.` : '') +
    (byVerdict('behind').length ? ` Behind: ${list(byVerdict('behind'))}.` : '');
  const shopErrors = SHOPS.map((s) => scopes[s.id]!.backtest.typicalError);
  const accuracyLine = `In the backtest, the chain's daily forecasts were off by ${chain.backtest.typicalErrorLabel} in aggregate (sales-weighted absolute error), and single shops' by ${percent(Math.min(...shopErrors))} to ${percent(Math.max(...shopErrors))}.`;
  const alertsLine = `${count(highs, 'shop-day')} likely to run tight and ${mediums} that could, in the next 14 days; ${count(targetAlerts.length, 'shop')} behind or at risk on this week's target.`;
  const eventsLine = eventsAhead.length
    ? `Coming up: ${list(eventsAhead.map((e) => `${e.name} (${e.dateLabel})`))}.`
    : 'No events on the calendar in the next 14 days.';

  return {
    meta: {
      chain: CHAIN.name, region: CHAIN.region, currency: CHAIN.currency, currencySymbol: CHAIN.symbol,
      asOf: { date: CHAIN.asOf, time: CHAIN.asOfTime, label: `${longLabel(CHAIN.asOf)}, ${CHAIN.asOfTime}` },
      history: { from: CHAIN.historyFrom, to: CHAIN.historyTo, label: `${dateLabel(CHAIN.historyFrom)} to ${dateLabel(CHAIN.historyTo)}`, days: n },
      forecast: { from: dates[0]!, to: dates[dates.length - 1]!, label: span(dates), days: dates.length },
      forecastVersion: FORECAST_VERSION,
      dataNotice: DATA_NOTICE,
      generatedBy: 'scripts/build-snapshot.ts',
      method: {
        usualDay: 'Usual day lately: the average of the shop\'s last 28 ordinary days (open, with no event and no college break), with the weekday pattern and season taken out, then put back at the season of those days.',
        weekday: 'Weekday: each weekday\'s share of its own week, averaged over the last 12 complete weeks that had at least 3 ordinary days. A weekday closed in most of those weeks is a closed day.',
        season: 'Season: the shop\'s average ordinary day by calendar month over the past year, relative to its yearly average, joined smoothly between months. The season change is the season value on the day divided by the average season value of the usual-day window.',
        events: 'Event lift: how much each calendar item (an event, or the college\'s breaks) moved the shop the last times it ran, against the 28 nearest ordinary days. An event with no past run adds nothing.',
        range: `Likely range: the engine was rerun from each of the last ${BACKTEST_MORNINGS} mornings of the history, using only the sales before that morning (the season curve is the full year's), and its forecasts for the next 14 days were compared with actual sales (the last mornings have fewer than 14 days left to compare). The range is the most likely figure multiplied by the 10th and 90th percentiles of the actual-to-forecast ratio from that same backtest, so about 8 days in 10 of those past days fell inside it. Totals (the days left this week, 7 and 14 days, areas, the chain) use the percentiles of their own sums, not added daily ranges.`,
        staffing: 'Run tight: a shop-day is likely to run tight when its most likely figure is above its staffing line (the sales its standard shift schedule is built for), and could run tight when only the top of its likely range is.',
        target: 'Week against target: sales so far this week plus the most likely figure for the days left, against the weekly target. Ahead: even the bottom of the likely range clears it. On track: the most likely figure does. At risk: only the top of the range does. Behind: not even the top does.',
      },
    },
    areas: AREAS.map((a) => ({ id: a.id, name: a.name, aliases: a.aliases, shopIds: SHOPS.filter((s) => s.areaId === a.id).map((s) => s.id) })),
    shops: SHOPS.map((s) => ({ id: s.id, name: s.name, areaId: s.areaId, areaName: AREAS.find((a) => a.id === s.areaId)!.name, aliases: s.aliases })),
    order,
    scopes,
    week,
    alerts,
    events: eventsAhead,
    overview: { headline, alertsLine, shopsLine, eventsLine, accuracyLine },
  };
}

/** The exact text written to data/snapshot.json. */
export function snapshotText(snapshot: Snapshot): string {
  return JSON.stringify(snapshot, null, 1) + '\n';
}

/** Paths to any number that is not finite (JSON would quietly turn NaN into null). */
export function badNumbers(value: unknown, path = '$'): string[] {
  if (typeof value === 'number') return Number.isFinite(value) ? [] : [path];
  if (Array.isArray(value)) return value.flatMap((v, i) => badNumbers(v, `${path}[${i}]`));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => badNumbers(v, `${path}.${k}`));
  return [];
}

/** Guards that fail the build: the writing rules, broken numbers and the size cap. Returns problems, empty when fine. */
export function checkSnapshot(snapshot: Snapshot, text: string): string[] {
  const problems: string[] = [];
  const bad = badNumbers(snapshot);
  if (bad.length) problems.push(`Numbers that are not finite: ${bad.slice(0, 5).join(', ')}`);
  const banned = text.match(BANNED);
  if (banned) problems.push(`Breaks the writing rules: ${[...new Set(banned)].join(', ')}`);
  const bytes = Buffer.byteLength(text);
  if (bytes > MAX_BYTES) problems.push(`Too big: ${bytes} bytes (cap ${MAX_BYTES}).`);
  return problems;
}
