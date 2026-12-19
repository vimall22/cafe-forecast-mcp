// The engine learns what the generator planted, and every figure in the snapshot
// follows the rules the README states.
import { describe, expect, it } from 'vitest';
import { EVENTS, SHOPS } from '../src/data/chain.js';
import { generateSales } from '../src/data/generate.js';
import { quantile } from '../src/engine/backtest.js';
import { round10 } from '../src/engine/format.js';
import { buildHistory, fitShop, seasonCurves } from '../src/engine/forecast.js';
import { knownEvents } from '../src/engine/snapshot-build.js';
import { committedSnapshot } from './helpers.js';

const snap = committedSnapshot();
const shops = snap.shops.map((s) => s.id);

describe('the engine recovers the planted effects', () => {
  const events = knownEvents();
  const h = buildHistory(generateSales(), SHOPS.map((s) => s.id), events);
  const seasons = seasonCurves(h);
  const fit = (id: string) => fitShop(h, SHOPS.findIndex((s) => s.id === id), h.dates.length, seasons[SHOPS.findIndex((s) => s.id === id)]!, events);

  it('learns the monthly market lift within 0.08 of the planted value (12 past runs)', () => {
    const market = EVENTS.find((e) => e.id === 'makers-market')!;
    for (const id of market.shopIds) {
      const learned = fit(id).lifts['makers-market']!;
      expect(learned.days).toBe(12);
      expect(Math.abs(learned.lift - market.truthLift[id]!)).toBeLessThan(0.08);
    }
  });

  it('learns the college break effect within 0.06 of the planted value', () => {
    const learned = fit('scholmere-green').lifts['college-break']!;
    expect(Math.abs(learned.lift - 0.4)).toBeLessThan(0.06);
  });

  it('finds the closed days and the weekday shape', () => {
    expect(fit('ledgerhall-row').weekday.closed).toEqual([false, false, false, false, false, false, true]);
    expect(fit('oarsend-row').weekday.closed).toEqual([true, false, false, false, false, false, false]);
    const ferry = fit('tollwhistle-quay').weekday.index;
    expect(Math.min(...ferry.slice(0, 5))).toBeGreaterThan(Math.max(ferry[5]!, ferry[6]!));
    const pier = fit('wickerlamp-pier').weekday.index;
    expect(pier[5]).toBeGreaterThan(Math.max(...pier.slice(0, 5)));
  });

  it('a quantile is the usual linear-interpolation one', () => {
    expect(quantile([1, 2, 3, 4, 5], 0.1)).toBeCloseTo(1.4);
    expect(quantile([1, 2, 3, 4, 5], 0.9)).toBeCloseTo(4.6);
    expect(quantile([5, 1, 3], 0.5)).toBe(3);
  });
});

describe('every figure in the snapshot follows the stated rules', () => {
  it('each day: most likely times the backtest band gives the likely range, rounded to $10', () => {
    for (const id of snap.order) {
      const sc = snap.scopes[id]!;
      for (const d of sc.days) {
        if (!d.open) { expect([d.p10, d.p50, d.p90, d.mostLikely]).toEqual([0, 0, 0, 'Closed']); continue; }
        expect(d.p10).toBe(round10(d.p50 * sc.backtest.low));
        expect(d.p90).toBe(round10(d.p50 * sc.backtest.high));
        expect(d.p10).toBeLessThanOrEqual(d.p50);
        expect(d.p90).toBeGreaterThanOrEqual(d.p50);
      }
    }
  });

  it('areas and the chain are the sums of their shops, day by day', () => {
    for (const id of snap.order) {
      const sc = snap.scopes[id]!;
      if (sc.kind === 'shop') continue;
      sc.days.forEach((d, i) => {
        expect(d.p50).toBe(sc.shopIds.reduce((a, s) => a + snap.scopes[s]!.days[i]!.p50, 0));
      });
      sc.recent.forEach((r, i) => {
        expect(r.actual).toBe(sc.shopIds.reduce((a, s) => a + snap.scopes[s]!.recent[i]!.actual, 0));
      });
    }
  });

  it('7 and 14-day totals add the days and use their own backtest band', () => {
    for (const id of snap.order) {
      const sc = snap.scopes[id]!;
      for (const [t, k] of [[sc.next7, 7], [sc.next14, 14]] as const) {
        const sum = sc.days.slice(0, k).reduce((a, d) => a + d.p50, 0);
        const b = sc.backtest.totals[String(k) as '7' | '14'];
        expect(t.p50).toBe(sum);
        expect(t.p10).toBe(round10(sum * b.low));
        expect(t.p90).toBe(round10(sum * b.high));
      }
    }
  });

  it("each shop day's working multiplies out to its most likely figure", () => {
    for (const id of shops) {
      for (const d of snap.scopes[id]!.days) {
        if (!d.open) continue;
        const p = d.parts!;
        const product = p.usualDay * p.weekdayIndex * p.seasonChange * p.eventLift;
        expect(Math.abs(product - d.p50)).toBeLessThanOrEqual(10);
      }
    }
  });

  it('the week lands at sold so far plus the most likely rest, and its verdict follows the rule', () => {
    for (const id of snap.order) {
      const w = snap.week.scopes[id]!;
      expect(w.landing.p50).toBe(round10(w.soldSoFar + w.restMostLikely));
      const expected = w.landing.p10 >= w.target ? 'ahead' : w.landing.p50 >= w.target ? 'on_track' : w.landing.p90 >= w.target ? 'at_risk' : 'behind';
      expect(w.verdict).toBe(expected);
      expect(w.gap).toBe(w.landing.p50 - w.target);
    }
  });

  it('there is a run-tight alert for exactly the shop-days above their staffing line', () => {
    const expected: string[] = [];
    for (const id of shops) {
      for (const d of snap.scopes[id]!.days) {
        if (!d.open || !d.staffing) continue;
        if (d.p50 > d.staffing.line) expected.push(`${id} ${d.date} high`);
        else if (d.p90 > d.staffing.line) expected.push(`${id} ${d.date} medium`);
      }
    }
    const got = snap.alerts.filter((a) => a.kind === 'run_tight').map((a) => `${a.shopId} ${a.date} ${a.severity}`);
    expect(got.sort()).toEqual(expected.sort());
  });

  it('there is a target alert for exactly the shops behind or at risk', () => {
    const expected = shops.filter((id) => ['behind', 'at_risk'].includes(snap.week.scopes[id]!.verdict));
    expect(snap.alerts.filter((a) => a.kind === 'behind_target').map((a) => a.shopId).sort()).toEqual(expected.sort());
  });
});
