// The five tools as pure functions over the snapshot: input in, { text, structured }
// out. They select and format figures; they never compute one. Every figure and
// display string comes from data/snapshot.json.

import { matchDay, matchName, type Target } from './match.js';
import { asOfLine, DATA_NOTICE, snapshot } from './snapshot.js';
import type { Alert, ForecastDay, Scope, WeekScope } from './snapshot-types.js';

export interface ToolAnswer {
  text: string;
  structured: Record<string, unknown>;
  isError?: boolean;
}

const footer = () => `${asOfLine()} ${DATA_NOTICE}`;
const base = () => ({ notice: DATA_NOTICE, asOf: snapshot.meta.asOf.label, forecastVersion: snapshot.meta.forecastVersion });

function error(message: string, extra: Record<string, unknown> = {}): ToolAnswer {
  return { text: `${message}\n${footer()}`, structured: { ...base(), error: message, ...extra }, isError: true };
}

/** Resolve an optional shop or area name. No name means the whole chain. */
function resolve(name: string | undefined): { ok: true; target: Target } | { ok: false; answer: ToolAnswer } {
  if (name === undefined) return { ok: true, target: { kind: 'chain', id: 'chain', name: snapshot.meta.chain } };
  const m = matchName(snapshot, name);
  if (m.ok) return m;
  return { ok: false, answer: error(m.message, { reason: m.reason, candidates: m.candidates }) };
}

function resolveDay(input: string | undefined): { ok: true; date?: string; note?: string } | { ok: false; answer: ToolAnswer } {
  if (input === undefined) return { ok: true };
  const m = matchDay(input, snapshot.scopes.chain!.days);
  if (m.ok) return m;
  return { ok: false, answer: error(m.message, { validDays: snapshot.scopes.chain!.days.map((d) => ({ date: d.date, label: d.label })) }) };
}

const scopeOf = (t: Target): Scope => snapshot.scopes[t.id]!;

function describe(sc: Scope): string {
  if (sc.kind === 'chain') return `the whole chain, ${sc.shopIds.length} shops in ${snapshot.meta.region}`;
  if (sc.kind === 'area') return `${sc.shopIds.length} shops in the ${sc.name} area`;
  return `a shop in the ${snapshot.areas.find((a) => a.id === sc.areaId)!.name} area`;
}

function dayLine(d: ForecastDay): string {
  if (!d.open) return `- ${d.label}: Closed`;
  const events = d.events.map((e) => (e.liftLabel ? `${e.name} (${e.liftLabel})` : e.name));
  const staffing = d.staffing?.status === 'tight' ? `likely to run tight (staffing line ${d.staffing.lineLabel})` : d.staffing?.status === 'could_run_tight' ? `could run tight (staffing line ${d.staffing.lineLabel})` : '';
  return `- ${d.label}: ${d.mostLikely} (${d.likelyRange})${[...events, staffing].filter(Boolean).map((x) => `, ${x}`).join('')}`;
}

// 1. Overview ---------------------------------------------------------------------

export function overview(): ToolAnswer {
  const chain = snapshot.scopes.chain!;
  const today = chain.days[0]!;
  const week = snapshot.week.scopes.chain!;
  const top = snapshot.alerts.filter((a) => a.severity === 'high').slice(0, 3);
  const o = snapshot.overview;
  const text = [
    `${snapshot.meta.chain}: ${chain.shopIds.length} coffee shops in ${snapshot.meta.region} (synthetic demo data).`,
    o.headline,
    `Today, ${today.label}: most likely ${today.mostLikely} for the chain (likely range ${today.likelyRange}).`,
    `Next 7 days (${chain.next7.label}): most likely ${chain.next7.mostLikely} (likely range ${chain.next7.likelyRange}), ${chain.changeVsLast7} on the last 7 days (actual sales ${chain.last7.actualLabel}).`,
    `This week (${snapshot.week.label}): ${week.line}`,
    o.shopsLine,
    `Alerts: ${o.alertsLine}`,
    ...(top.length ? [`First to act on: ${top.map((a) => `${a.id} ${a.title}`).join('; ')}.`] : []),
    o.eventsLine,
    o.accuracyLine,
    'Next: get_shop_forecast for a shop or area, list_alerts for what needs a decision, get_week_vs_target for this week, show_forecast_chart for the chart.',
    footer(),
  ].join('\n');
  return {
    text,
    structured: {
      ...base(),
      chain: snapshot.meta.chain,
      region: snapshot.meta.region,
      currency: snapshot.meta.currency,
      headline: o.headline,
      today,
      next7: chain.next7,
      last7: chain.last7,
      changeVsLast7: chain.changeVsLast7,
      week: week,
      lines: o,
      topAlerts: top,
      events: snapshot.events,
      areas: snapshot.areas.map((a) => ({ id: a.id, name: a.name, shopIds: a.shopIds, next7: snapshot.scopes[a.id]!.next7 })),
      backtest: chain.backtest,
    },
  };
}

// 2. Shop forecast ----------------------------------------------------------------

export function shopForecast(input: { shop?: string; day?: string }): ToolAnswer {
  const r = resolve(input.shop);
  if (!r.ok) return r.answer;
  const d = resolveDay(input.day);
  if (!d.ok) return d.answer;
  const sc = scopeOf(r.target);
  const members = sc.kind === 'shop' ? [] : sc.shopIds.map((id) => snapshot.scopes[id]!);

  if (d.date) {
    const day = sc.days.find((x) => x.date === d.date)!;
    const lines = [
      `${sc.name} on ${day.label} (synthetic demo data): ${day.open ? `most likely ${day.mostLikely}, likely range ${day.likelyRange}.` : 'closed.'}`,
      ...(d.note ? [d.note] : []),
      `How: ${day.why}`,
      ...(day.staffing && day.open ? [`Against the ${day.staffing.label}: ${day.staffing.status === 'tight' ? 'likely to run tight' : day.staffing.status === 'could_run_tight' ? 'could run tight if the day comes in high' : 'within the plan'}.`] : []),
      ...(day.events.length ? [`On the calendar: ${day.events.map((e) => (e.liftLabel ? `${e.name} (${e.liftLabel} at this shop the last time)` : e.name)).join(', ')}.`] : []),
      ...(members.length ? ['By shop:', ...members.map((m) => {
        const md = m.days.find((x) => x.date === d.date)!;
        return `- ${m.name}: ${md.open ? `${md.mostLikely} (${md.likelyRange})` : 'Closed'}`;
      })] : []),
      footer(),
    ];
    return {
      text: lines.join('\n'),
      structured: {
        ...base(),
        scope: { id: sc.id, kind: sc.kind, name: sc.name },
        day,
        ...(d.note ? { note: d.note } : {}),
        ...(members.length ? { shops: members.map((m) => ({ id: m.id, name: m.name, day: m.days.find((x) => x.date === d.date)! })) } : {}),
      },
    };
  }

  const m = sc.model;
  const lines = [
    `${sc.name}, ${describe(sc)}: the next 14 days (synthetic demo data).`,
    `Next 7 days (${sc.next7.label}): most likely ${sc.next7.mostLikely} (likely range ${sc.next7.likelyRange}), ${sc.changeVsLast7} on the last 7 days (actual sales ${sc.last7.actualLabel}).`,
    `Next 14 days (${sc.next14.label}): most likely ${sc.next14.mostLikely} (likely range ${sc.next14.likelyRange}).`,
    `Busiest day: ${sc.busiest.label} at ${sc.busiest.mostLikely}.`,
    'Day by day, most likely (likely range):',
    ...sc.days.map(dayLine),
    ...(members.length ? ['Next 7 days by shop:', ...members.map((x) => `- ${x.name}: ${x.next7.mostLikely} (${x.next7.likelyRange})`)] : []),
    ...(m ? [
      `How it is built: a usual day lately is ${m.usualDayLabel} (the last ${m.window.days} ordinary days, ${m.window.label}); weekday pattern ${m.weekday.map((w) => `${w.day.slice(0, 3)} ${w.label}`).join(', ')}; ${m.lifts.length ? `calendar lifts ${m.lifts.map((l) => `${l.name} ${l.liftLabel}${l.pastDays ? ` from ${l.pastDays} past ${l.pastDays === 1 ? 'day' : 'days'}` : ''}`).join(', ')}` : 'no calendar events'}. Staffing lines: weekday ${m.staffing.weekdayLabel}, weekend ${m.staffing.weekendLabel}.`,
      'Ask with a day (for example "Saturday") for the full calculation of that day.',
    ] : []),
    `Range: ${sc.rangeRule}`,
    footer(),
  ];
  return {
    text: lines.join('\n'),
    structured: {
      ...base(),
      scope: { id: sc.id, kind: sc.kind, name: sc.name, ...(sc.areaId ? { areaId: sc.areaId } : {}), shopIds: sc.shopIds },
      days: sc.days,
      next7: sc.next7,
      next14: sc.next14,
      last7: sc.last7,
      changeVsLast7: sc.changeVsLast7,
      busiest: sc.busiest,
      backtest: sc.backtest,
      rangeRule: sc.rangeRule,
      ...(m ? { model: m } : {}),
      ...(members.length ? { shops: members.map((x) => ({ id: x.id, name: x.name, next7: x.next7 })) } : {}),
    },
  };
}

// 3. Alerts and decisions -----------------------------------------------------------

export type AlertKind = 'all' | 'run_tight' | 'behind_target';

export function listAlerts(input: { shop?: string; day?: string; kind?: AlertKind }): ToolAnswer {
  const r = resolve(input.shop);
  if (!r.ok) return r.answer;
  const d = resolveDay(input.day);
  if (!d.ok) return d.answer;
  const kind = input.kind ?? 'all';
  const t = r.target;
  const alerts: Alert[] = snapshot.alerts.filter((a) =>
    (t.kind === 'chain' || (t.kind === 'area' ? a.areaId === t.id : a.shopId === t.id)) &&
    (!d.date || a.date === d.date) &&
    (kind === 'all' || a.kind === kind));
  const dayLabel = d.date ? snapshot.scopes.chain!.days.find((x) => x.date === d.date)!.label : null;
  const scopeWords = `${t.kind === 'chain' ? 'the whole chain' : t.name}${dayLabel ? ` on ${dayLabel}` : ' in the next 14 days'}${kind === 'all' ? '' : kind === 'run_tight' ? ', run tight only' : ', week target only'}`;
  const lines = [
    alerts.length
      ? `${alerts.length} ${alerts.length === 1 ? 'alert' : 'alerts'} for ${scopeWords} (synthetic demo data):`
      : `No alerts for ${scopeWords} (synthetic demo data).`,
    ...(d.note ? [d.note] : []),
    ...alerts.map((a) => `- ${a.id} [${a.severity}] ${a.title}. ${a.reason} Step: ${a.step}`),
    ...(d.date && kind !== 'run_tight' ? ['Week target alerts have no single day; ask without a day to see them.'] : []),
    'Rule: likely to run tight means the most likely figure is above the staffing line (the sales the standard shift schedule is built for); could run tight means only the top of the likely range is. Decisions are made by the shop managers, not here: this connector cannot change anything.',
    footer(),
  ];
  return {
    text: lines.join('\n'),
    structured: {
      ...base(),
      filters: { scope: { id: t.id, kind: t.kind, name: t.name }, day: d.date ?? null, kind },
      count: alerts.length,
      alerts,
    },
  };
}

// 4. Week against target -------------------------------------------------------------

export function weekVsTarget(input: { shop?: string }): ToolAnswer {
  const r = resolve(input.shop);
  if (!r.ok) return r.answer;
  const t = r.target;
  const w = snapshot.week;
  const sc = w.scopes[t.id]!;
  const row = (x: WeekScope) => `- ${x.name}: ${x.verdictLabel}, most likely ${x.landing.mostLikely} against ${x.targetLabel} (likely range ${x.landing.likelyRange})`;
  const areas = t.kind === 'chain' ? snapshot.areas.map((a) => w.scopes[a.id]!) : [];
  const shops = t.kind === 'shop' ? [] : scopeOf(t).shopIds.map((id) => w.scopes[id]!);
  const lines = [
    `${sc.name}, week of ${w.label} (synthetic demo data).`,
    sc.line,
    `Sales so far (${w.soldDays}): ${sc.soldSoFarLabel}. Most likely for the remaining days (${w.restDays}): ${sc.restMostLikelyLabel}.`,
    ...(areas.length ? ['By area:', ...areas.map(row)] : []),
    ...(shops.length ? ['By shop:', ...shops.map(row)] : []),
    `Rule: ${snapshot.meta.method.target}`,
    footer(),
  ];
  return {
    text: lines.join('\n'),
    structured: {
      ...base(),
      week: { from: w.from, to: w.to, label: w.label, soldDays: w.soldDays, restDays: w.restDays },
      scope: sc,
      ...(areas.length ? { areas } : {}),
      ...(shops.length ? { shops } : {}),
    },
  };
}

// 5. Chart (the MCP App view draws `structured`) ---------------------------------------

export const CHART_VIEW_ID = 'cafe-forecast-chart';

export function chart(input: { shop?: string }): ToolAnswer {
  const r = resolve(input.shop);
  if (!r.ok) return r.answer;
  const sc = scopeOf(r.target);
  const tight = sc.days.filter((d) => d.staffing?.status === 'tight').map((d) => d.label);
  const could = sc.days.filter((d) => d.staffing?.status === 'could_run_tight').map((d) => d.label);
  const structured = {
    ...base(),
    view: CHART_VIEW_ID,
    title: `${sc.name}: the next 14 days`,
    subtitle: `Most likely sales per day with the likely range, after the last 14 days of actual sales. ${snapshot.meta.chain}, ${snapshot.meta.region}.`,
    currencySymbol: snapshot.meta.currencySymbol,
    scope: { id: sc.id, kind: sc.kind, name: sc.name },
    total: sc.next14,
    today: { date: sc.days[0]!.date, label: sc.days[0]!.label, mostLikely: sc.days[0]!.mostLikely, likelyRange: sc.days[0]!.likelyRange, open: sc.days[0]!.open },
    busiest: sc.busiest,
    recent: sc.recent,
    days: sc.days.map((d) => ({
      date: d.date, label: d.label, weekday: d.weekday, weekend: d.weekend, open: d.open,
      p10: d.p10, p50: d.p50, p90: d.p90, mostLikely: d.mostLikely, likelyRange: d.likelyRange,
      events: d.events,
      ...(d.staffing ? { staffing: d.staffing } : {}),
    })),
    staffing: sc.model ? sc.model.staffing : null,
    legend: { actual: 'Actual sales', mostLikely: 'Most likely', range: 'Likely range (8 days in 10)', staffing: 'Staffing line', weekend: 'Weekend' },
  };
  const text = [
    `Chart: ${sc.name}, the next 14 days (synthetic demo data).`,
    `Next 14 days: most likely ${sc.next14.mostLikely} (likely range ${sc.next14.likelyRange}). Busiest day: ${sc.busiest.label} at ${sc.busiest.mostLikely}.`,
    ...(tight.length ? [`Likely to run tight: ${tight.join(', ')}.`] : []),
    ...(could.length ? [`Could run tight: ${could.join(', ')}.`] : []),
    ...(sc.model ? [`Staffing line: ${sc.model.staffing.weekdayLabel} on weekdays, ${sc.model.staffing.weekendLabel} on weekends.`] : []),
    `Last 14 days, actual sales: ${sc.recent.map((r) => `${r.label} ${r.actualLabel}`).join(', ')}.`,
    'Next 14 days, most likely (likely range):',
    ...sc.days.map(dayLine),
    footer(),
  ].join('\n');
  return { text, structured };
}
