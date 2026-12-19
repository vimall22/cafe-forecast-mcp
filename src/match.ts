// Forgiving input matching: shop and area names as a person types them (typos,
// partial names, plain aliases), and days as a person says them ("Friday",
// "tomorrow", "Sat 17 Oct").

import type { Snapshot } from './snapshot-types.js';

export interface Target {
  kind: 'chain' | 'area' | 'shop';
  id: string;
  name: string;
}

export type NameMatch =
  | { ok: true; target: Target }
  | { ok: false; reason: 'ambiguous' | 'none'; candidates: Target[]; message: string };

const STOP = new Set(['the', 'a', 'an', 'at', 'of', 'in', 'on', 'for', 'shop', 'shops', 'cafe', 'cafes', 'store', 'stores', 'branch', 'outlet', 'location', 'our', 'my', 'coffee', 'area']);
const CHAIN_ALIASES = ['all', 'all shops', 'chain', 'whole chain', 'everything', 'everywhere', 'company', 'group', 'total', 'business', 'whole business', 'overall'];

export function normalize(s: string): string {
  return s
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const words = (s: string) => normalize(s).split(' ').filter((w) => w && !STOP.has(w));

function bigrams(s: string): string[] {
  const t = s.replace(/ /g, '');
  const out: string[] = [];
  for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));
  return out;
}

/** Sorensen-Dice similarity on letter pairs. */
function dice(a: string, b: string): number {
  const x = bigrams(a);
  const y = bigrams(b);
  if (!x.length || !y.length) return a === b ? 1 : 0;
  const pool = new Map<string, number>();
  for (const g of y) pool.set(g, (pool.get(g) ?? 0) + 1);
  let hits = 0;
  for (const g of x) {
    const n = pool.get(g) ?? 0;
    if (n > 0) { hits++; pool.set(g, n - 1); }
  }
  return (2 * hits) / (x.length + y.length);
}

function score(input: string, variant: string): number {
  const iw = words(input);
  const vw = words(variant);
  const ni = iw.join(' ');
  const nv = vw.join(' ');
  if (!ni || !nv) return 0;
  if (ni === nv) return 1;
  const long = iw.filter((w) => w.length >= 3);
  if (long.length && long.length === iw.length && long.every((w) => vw.some((v) => v === w || v.startsWith(w)))) return 0.9;
  if (nv.length >= 4 && ni.length >= 4 && (nv.includes(ni) || ni.includes(nv))) return 0.85;
  return dice(ni, nv);
}

export function targets(s: Snapshot): { target: Target; variants: string[] }[] {
  return [
    { target: { kind: 'chain', id: 'chain', name: s.meta.chain }, variants: [s.meta.chain, s.meta.region, `all of ${s.meta.region}`, ...CHAIN_ALIASES] },
    ...s.areas.map((a) => ({ target: { kind: 'area' as const, id: a.id, name: a.name }, variants: [a.name, a.id, ...a.aliases] })),
    ...s.shops.map((p) => ({ target: { kind: 'shop' as const, id: p.id, name: p.name }, variants: [p.name, p.id, ...p.aliases] })),
  ];
}

export function matchName(s: Snapshot, input: string): NameMatch {
  const scored = targets(s).map((t) => ({ target: t.target, score: Math.max(...t.variants.map((v) => score(input, v))) }));
  const ranked = [...scored].sort((a, b) => b.score - a.score);
  const best = ranked[0]!;
  const second = ranked[1];
  if (best.score >= 0.6 && (!second || best.score - second.score >= 0.08)) return { ok: true, target: best.target };
  const shopList = s.shops.map((p) => p.name).join(', ');
  const areaList = s.areas.map((a) => a.name).join(', ');
  if (best.score >= 0.6) {
    const candidates = ranked.filter((r) => r.score >= 0.6 && best.score - r.score < 0.08).map((r) => r.target);
    return {
      ok: false, reason: 'ambiguous', candidates,
      message: `"${input}" could mean ${candidates.map((c) => c.name).join(' or ')}. Ask again with one of those names.`,
    };
  }
  const candidates = ranked.slice(0, 5).map((r) => r.target);
  return {
    ok: false, reason: 'none', candidates,
    message: `No shop or area matches "${input}". Closest: ${candidates.map((c) => c.name).join(', ')}. Shops: ${shopList}. Areas: ${areaList}. Leave the name out for the whole chain.`,
  };
}

// Days -------------------------------------------------------------------------

export type DayMatch = { ok: true; date: string; note?: string } | { ok: false; message: string };

const WEEKDAY_WORDS: Record<string, number> = {
  mon: 0, monday: 0, tue: 1, tues: 1, tuesday: 1, wed: 2, weds: 2, wednesday: 2, thu: 3, thur: 3, thurs: 3, thursday: 3,
  fri: 4, friday: 4, sat: 5, saturday: 5, sun: 6, sunday: 6,
};
const FILLER = new Set(['the', 'on', 'of', 'this', 'day']);
const MONTH_WORDS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
  aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

/**
 * Read a day the way a person types it, within the forecast window.
 * `days` are the forecast dates with their weekday names, in order.
 */
export function matchDay(input: string, days: { date: string; label: string; weekday: string }[]): DayMatch {
  const window = `${days[0]!.label} to ${days[days.length - 1]!.label}`;
  const help = `Use today, tomorrow, a weekday (Friday) or a date (${days[3]!.label} or ${days[3]!.date}). The forecast covers ${window}.`;
  const t = normalize(input).replace(/\b(\d+)(st|nd|rd|th)\b/g, '$1');
  if (!t) return { ok: false, message: help };
  if (t === 'today') return { ok: true, date: days[0]!.date };
  if (t === 'tomorrow') return { ok: true, date: days[1]!.date };
  if (t === 'day after tomorrow') return { ok: true, date: days[2]!.date };

  const wd = /^(next |this |coming )?([a-z]+)$/.exec(t);
  if (wd && WEEKDAY_WORDS[wd[2]!] !== undefined) {
    const dow = WEEKDAY_WORDS[wd[2]!]!;
    const skipToday = wd[1] === 'next ';
    const hits = days.filter((d, i) => (!skipToday || i > 0) && dayIndex(d.weekday) === dow);
    if (!hits.length) return { ok: false, message: help };
    const note = hits.length > 1 ? `Taken as ${hits[0]!.label}, the first ${hits[0]!.weekday} in the forecast; ask for ${hits[1]!.label} for the next one.` : undefined;
    return { ok: true, date: hits[0]!.date, ...(note ? { note } : {}) };
  }

  const iso = /^(\d{4}) (\d{1,2}) (\d{1,2})$/.exec(t);
  let year: number | undefined, month: number | undefined, day: number | undefined;
  if (iso) {
    year = Number(iso[1]); month = Number(iso[2]); day = Number(iso[3]);
  } else {
    for (const tok of t.split(' ')) {
      if (WEEKDAY_WORDS[tok] !== undefined || FILLER.has(tok)) continue;
      if (MONTH_WORDS[tok] !== undefined && month === undefined) { month = MONTH_WORDS[tok]; continue; }
      if (/^\d{4}$/.test(tok) && year === undefined) { year = Number(tok); continue; }
      if (/^\d{1,2}$/.test(tok) && day === undefined) { day = Number(tok); continue; }
      return { ok: false, message: `I could not read "${input}" as a day. ${help}` };
    }
  }
  if (day === undefined) return { ok: false, message: `I could not read "${input}" as a day. ${help}` };
  const hits = days.filter((d) => {
    const [y, m, dd] = d.date.split('-').map(Number);
    return dd === day && (month === undefined || m === month) && (year === undefined || y === year);
  });
  if (hits.length === 1) return { ok: true, date: hits[0]!.date };
  if (hits.length > 1) return { ok: false, message: `"${input}" matches more than one day. ${help}` };
  return { ok: false, message: `"${input}" is outside the forecast, which covers ${window}. ${help.split('. ')[0]}.` };
}

function dayIndex(weekday: string): number {
  return ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].indexOf(weekday.toLowerCase());
}
