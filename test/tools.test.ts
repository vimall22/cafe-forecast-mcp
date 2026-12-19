// Every tool's numbers and sentences come from the snapshot, for every shop,
// area and day, and wrong input gets a helpful answer instead of a crash.
import { describe, expect, it } from 'vitest';
import { snapshot } from '../src/snapshot.js';
import { chart, listAlerts, overview, shopForecast, weekVsTarget, type ToolAnswer } from '../src/tools.js';
import { BROKEN } from './helpers.js';

const snap = snapshot;
const FOOTER = `Forecast ${snap.meta.forecastVersion}, made ${snap.meta.asOf.label}. ${snap.meta.dataNotice}`;

function expectClean(a: ToolAnswer) {
  expect(a.text).not.toMatch(BROKEN);
  expect(JSON.stringify(a.structured)).not.toMatch(BROKEN);
  expect(a.text).toMatch(/synthetic/i);
  expect(a.text.trimEnd().endsWith(FOOTER)).toBe(true);
  expect(a.structured.notice).toBe(snap.meta.dataNotice);
}

describe('get_overview', () => {
  const a = overview();
  it('prints the snapshot headline and lines word for word', () => {
    for (const line of Object.values(snap.overview)) expect(a.text).toContain(line);
    expect(a.text).toContain(snap.week.scopes.chain!.line);
  });
  it("carries the chain's figures as they are in the snapshot", () => {
    const chain = snap.scopes.chain!;
    expect(a.structured.today).toEqual(chain.days[0]);
    expect(a.structured.next7).toEqual(chain.next7);
    expect(a.structured.week).toEqual(snap.week.scopes.chain);
    for (const s of [chain.days[0]!.mostLikely, chain.days[0]!.likelyRange, chain.next7.mostLikely, chain.next7.likelyRange, chain.changeVsLast7, chain.last7.actualLabel]) {
      expect(a.text).toContain(s);
    }
  });
  it('keeps the writing rules', () => expectClean(a));
});

describe('get_shop_forecast', () => {
  it('for every scope by name: every day, both totals and the busiest day match the snapshot', () => {
    for (const id of snap.order) {
      const sc = snap.scopes[id]!;
      const a = shopForecast(id === 'chain' ? {} : { shop: sc.name });
      expect(a.isError).toBeUndefined();
      expect(a.structured.days).toEqual(sc.days);
      expect(a.structured.next7).toEqual(sc.next7);
      expect(a.structured.next14).toEqual(sc.next14);
      for (const d of sc.days) expect(a.text).toContain(d.open ? `- ${d.label}: ${d.mostLikely} (${d.likelyRange})` : `- ${d.label}: Closed`);
      for (const s of [sc.next7.mostLikely, sc.next7.likelyRange, sc.next14.mostLikely, sc.next14.likelyRange, sc.busiest.label, sc.rangeRule]) expect(a.text).toContain(s);
      if (sc.model) expect(a.text).toContain(sc.model.usualDayLabel);
      expectClean(a);
    }
  });

  it("for every shop and every day: the day's figures and its working", () => {
    for (const s of snap.shops) {
      for (const d of snap.scopes[s.id]!.days) {
        const a = shopForecast({ shop: s.name, day: d.date });
        expect(a.structured.day).toEqual(d);
        expect(a.text).toContain(d.why);
        if (d.open) expect(a.text).toContain(`most likely ${d.mostLikely}, likely range ${d.likelyRange}`);
        expectClean(a);
      }
    }
  });

  it('for an area on a day: each shop that day', () => {
    const area = snap.areas[0]!;
    const date = snap.scopes.chain!.days[3]!.date;
    const a = shopForecast({ shop: area.name, day: date });
    for (const id of area.shopIds) {
      const d = snap.scopes[id]!.days.find((x) => x.date === date)!;
      expect(a.text).toContain(`- ${snap.scopes[id]!.name}: ${d.open ? `${d.mostLikely} (${d.likelyRange})` : 'Closed'}`);
    }
  });

  it('finds shops from typos, partial names, aliases and ids', () => {
    const cases: [string, string][] = [
      ['wickerlamp peir', 'wickerlamp-pier'], ['Brassdial Sq', 'brassdial-square'], ['saltwhorl', 'saltwhorl-yard'],
      ['the station', 'railwhistle-halt'], ['campus', 'scholmere-green'], ['emberkiln-hill', 'emberkiln-hill'], ['shutleby lane', 'shuttleby-lane'],
      ['harbour', 'harbor'], ['old town', 'old-town'], ['UPLANDS', 'uplands'], ['all shops', 'chain'], ['Larkspindle', 'chain'], ['Brisquell', 'chain'], ['Old Brisquell', 'old-town'],
    ];
    for (const [input, id] of cases) {
      const a = shopForecast({ shop: input });
      expect(a.isError, input).toBeUndefined();
      expect((a.structured.scope as { id: string }).id, input).toBe(id);
    }
  });

  it('an ambiguous name lists its candidates; an unknown one lists the closest names', () => {
    const amb = shopForecast({ shop: 'row' });
    expect(amb.isError).toBe(true);
    expect(amb.text).toContain('could mean Oarsend Row or Ledgerhall Row');
    expect((amb.structured.candidates as { id: string }[]).map((c) => c.id).sort()).toEqual(['ledgerhall-row', 'oarsend-row']);
    const none = shopForecast({ shop: 'Zebra Crossing' });
    expect(none.isError).toBe(true);
    expect(none.text).toContain('No shop or area matches "Zebra Crossing"');
    expect(none.structured.reason).toBe('none');
    expectClean(amb);
    expectClean(none);
  });

  it('reads days the way people say them', () => {
    const days = snap.scopes.chain!.days;
    const fri = days.find((d) => d.weekday === 'Friday')!;
    const cases: [string, string][] = [
      ['today', days[0]!.date], ['tomorrow', days[1]!.date], ['friday', fri.date], ['Fri', fri.date],
      [days[3]!.label, days[3]!.date], [days[3]!.date, days[3]!.date], ['17th October', '2026-10-17'], ['Oct 24', '2026-10-24'], ['the 24th', '2026-10-24'], ['Saturday the 24th', '2026-10-24'],
    ];
    for (const [input, date] of cases) {
      const a = shopForecast({ shop: 'Wickerlamp Pier', day: input });
      expect(a.isError, input).toBeUndefined();
      expect((a.structured.day as { date: string }).date, input).toBe(date);
    }
    const twice = shopForecast({ shop: 'Wickerlamp Pier', day: 'Saturday' });
    expect(twice.text).toContain('Taken as Sat 17 Oct, the first Saturday in the forecast; ask for Sat 24 Oct for the next one.');
  });

  it('a day outside the forecast, or one it cannot read, is an error with the valid window', () => {
    for (const input of ['Oct 31', 'someday', '2026-11-02']) {
      const a = shopForecast({ day: input });
      expect(a.isError, input).toBe(true);
      expect(a.text).toContain(snap.meta.forecast.label);
    }
  });
});

describe('list_alerts', () => {
  it('lists every alert, word for word, in snapshot order', () => {
    const a = listAlerts({});
    expect(a.structured.alerts).toEqual(snap.alerts);
    let at = -1;
    for (const al of snap.alerts) {
      const line = `- ${al.id} [${al.severity}] ${al.title}. ${al.reason} Step: ${al.step}`;
      const i = a.text.indexOf(line);
      expect(i).toBeGreaterThan(at);
      at = i;
    }
    expectClean(a);
  });

  it('filters by area, shop, day and kind', () => {
    const harbor = listAlerts({ shop: 'Harbor' });
    expect(harbor.structured.alerts).toEqual(snap.alerts.filter((x) => x.areaId === 'harbor'));
    const pier = listAlerts({ shop: 'Wickerlamp Pier' });
    expect(pier.structured.alerts).toEqual(snap.alerts.filter((x) => x.shopId === 'wickerlamp-pier'));
    const sat = listAlerts({ day: 'Sat 17 Oct' });
    expect(sat.structured.alerts).toEqual(snap.alerts.filter((x) => x.date === '2026-10-17'));
    const target = listAlerts({ kind: 'behind_target' });
    expect(target.structured.alerts).toEqual(snap.alerts.filter((x) => x.kind === 'behind_target'));
    const both = listAlerts({ shop: 'Old Town', day: 'Saturday 24 October', kind: 'run_tight' });
    expect(both.structured.alerts).toEqual(snap.alerts.filter((x) => x.areaId === 'old-town' && x.date === '2026-10-24' && x.kind === 'run_tight'));
    expect(both.structured.count).toBeGreaterThan(0);
  });

  it('says so plainly when nothing matches', () => {
    const a = listAlerts({ shop: 'Pippinfold Rise' });
    expect(a.structured.count).toBe(0);
    expect(a.text).toContain('No alerts for Pippinfold Rise');
    expectClean(a);
  });
});

describe('get_week_vs_target', () => {
  it('for every scope: its verdict line, sold so far and the rest, from the snapshot', () => {
    for (const id of snap.order) {
      const w = snap.week.scopes[id]!;
      const a = weekVsTarget(id === 'chain' ? {} : { shop: w.name });
      expect(a.structured.scope).toEqual(w);
      for (const s of [w.line, w.soldSoFarLabel, w.restMostLikelyLabel, snap.week.label]) expect(a.text).toContain(s);
      expectClean(a);
    }
  });

  it('for the chain: each area and each shop with its verdict', () => {
    const a = weekVsTarget({});
    for (const id of snap.order.slice(1)) {
      const w = snap.week.scopes[id]!;
      expect(a.text).toContain(`- ${w.name}: ${w.verdictLabel}, most likely ${w.landing.mostLikely} against ${w.targetLabel} (likely range ${w.landing.likelyRange})`);
    }
  });
});

describe('every answer stays small', () => {
  it('no tool result is over 40 KB (hosts move results over about 150,000 characters to a file)', () => {
    const answers = [overview(), listAlerts({}), weekVsTarget({}), ...snap.order.map((id) => shopForecast(id === 'chain' ? {} : { shop: snap.scopes[id]!.name })), ...snap.order.map((id) => chart(id === 'chain' ? {} : { shop: snap.scopes[id]!.name }))];
    for (const a of answers) expect(a.text.length + JSON.stringify(a.structured).length).toBeLessThan(40_000);
  });
});
