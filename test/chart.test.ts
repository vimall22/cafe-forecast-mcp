// The chart tool hands the view exactly the snapshot's figures, and the view is
// one self-contained document that speaks the MCP Apps handshake.
import { describe, expect, it } from 'vitest';
import { VIEW_HTML, VIEW_URI, VIEW_VALIDATOR } from '../src/chart-view.js';
import { snapshot } from '../src/snapshot.js';
import { chart, CHART_VIEW_ID } from '../src/tools.js';
import { BROKEN } from './helpers.js';

const snap = snapshot;

describe('show_forecast_chart payload', () => {
  it('for every scope: the days, totals and recent sales are the snapshot figures', () => {
    for (const id of snap.order) {
      const sc = snap.scopes[id]!;
      const a = chart(id === 'chain' ? {} : { shop: sc.name });
      const s = a.structured as Record<string, any>;
      expect(s.view).toBe(CHART_VIEW_ID);
      expect(s.scope).toEqual({ id: sc.id, kind: sc.kind, name: sc.name });
      expect(s.total).toEqual(sc.next14);
      expect(s.recent).toEqual(sc.recent);
      expect(s.busiest).toEqual(sc.busiest);
      expect(s.days).toHaveLength(sc.days.length);
      s.days.forEach((d: Record<string, unknown>, i: number) => {
        const want = sc.days[i]!;
        for (const k of ['date', 'label', 'weekday', 'weekend', 'open', 'p10', 'p50', 'p90', 'mostLikely', 'likelyRange', 'events', 'staffing'] as const) {
          expect(d[k], `${id} ${want.date} ${k}`).toEqual(want[k]);
        }
      });
      expect(s.staffing).toEqual(sc.kind === 'shop' ? sc.model!.staffing : null);
      expect(s.today).toEqual({ date: sc.days[0]!.date, label: sc.days[0]!.label, mostLikely: sc.days[0]!.mostLikely, likelyRange: sc.days[0]!.likelyRange, open: sc.days[0]!.open });
      expect(a.text).toContain(`Next 14 days: most likely ${sc.next14.mostLikely} (likely range ${sc.next14.likelyRange})`);
      // The text fallback carries the same figures the view draws.
      for (const r of sc.recent) expect(a.text).toContain(`${r.label} ${r.actualLabel}`);
      for (const d of sc.days) expect(a.text).toContain(d.open ? `- ${d.label}: ${d.mostLikely} (${d.likelyRange})` : `- ${d.label}: Closed`);
      if (sc.model) expect(a.text).toContain(`Staffing line: ${sc.model.staffing.weekdayLabel} on weekdays, ${sc.model.staffing.weekendLabel} on weekends.`);
      expect(JSON.stringify(s)).not.toMatch(BROKEN);
      expect(JSON.stringify(s).length).toBeLessThan(20_000);
    }
  });

  it('every label the view prints is in the payload', () => {
    const s = chart({ shop: 'Wickerlamp Pier' }).structured as Record<string, any>;
    for (const k of ['title', 'subtitle', 'notice', 'asOf', 'forecastVersion', 'currencySymbol']) expect(typeof s[k]).toBe('string');
    expect(Object.keys(s.legend).sort()).toEqual(['actual', 'mostLikely', 'range', 'staffing', 'weekend']);
  });

  it('lists the run-tight days in its text for hosts without the view', () => {
    const a = chart({ shop: 'Wickerlamp Pier' });
    const tight = snap.scopes['wickerlamp-pier']!.days.filter((d) => d.staffing?.status === 'tight').map((d) => d.label);
    expect(tight.length).toBeGreaterThan(0);
    expect(a.text).toContain(`Likely to run tight: ${tight.join(', ')}.`);
  });

  it('a bad name is an error the view shows as text', () => {
    const a = chart({ shop: 'Zebra Crossing' });
    expect(a.isError).toBe(true);
    expect(a.structured.view).toBeUndefined();
  });
});

describe('the view document', () => {
  it('is one self-contained HTML document', () => {
    expect(VIEW_URI.startsWith('ui://')).toBe(true);
    expect(VIEW_HTML.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(VIEW_HTML).not.toMatch(/<script[^>]+src=/i);
    expect(VIEW_HTML).not.toMatch(/<link[^>]+href=/i);
    expect(VIEW_HTML).not.toMatch(/@import|url\(/i);
    const urls = VIEW_HTML.match(/https?:\/\/[^\s'"<>)]+/g) ?? [];
    expect(urls.filter((u) => u !== 'http://www.w3.org/2000/svg')).toEqual([]);
    expect(VIEW_HTML).not.toMatch(/fetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/);
    expect(VIEW_HTML).not.toMatch(/[\u2013\u2014]/);
  });

  it('speaks the MCP Apps handshake and draws the chart payload', () => {
    for (const m of ['ui/initialize', 'ui/notifications/initialized', 'ui/notifications/size-changed', 'ui/notifications/tool-result', 'ui/resource-teardown', 'ping', '2026-01-26']) {
      expect(VIEW_HTML).toContain(`'${m}'`);
    }
    expect(VIEW_HTML).toContain(`'${CHART_VIEW_ID}'`);
    expect(VIEW_HTML).toContain('Synthetic demo data');
  });

  it("its script parses as JavaScript", () => {
    const script = VIEW_HTML.split('<script>')[1]!.split('</script>')[0]!;
    expect(() => new Function(script)).not.toThrow();
  });
});

describe("the view's payload check", () => {
  // The same source the view runs, evaluated here.
  const validChart = new Function(`${VIEW_VALIDATOR}\nreturn validChart;`)() as (d: unknown) => boolean;
  const good = () => JSON.parse(JSON.stringify(chart({ shop: 'Wickerlamp Pier' }).structured)) as Record<string, any>;

  it('passes every real chart payload', () => {
    for (const id of snap.order) expect(validChart(chart(id === 'chain' ? {} : { shop: snap.scopes[id]!.name }).structured), id).toBe(true);
  });

  it('refuses malformed or oversized payloads', () => {
    const cases: [string, (d: Record<string, any>) => unknown][] = [
      ['null', () => null],
      ['wrong view', (d) => ({ ...d, view: 'other' })],
      ['days not a list', (d) => ({ ...d, days: 'x' })],
      ['no days', (d) => ({ ...d, days: [] })],
      ['too many days', (d) => ({ ...d, days: Array.from({ length: 40 }, () => d.days[0]) })],
      ['too many recent days', (d) => ({ ...d, recent: Array.from({ length: 40 }, () => d.recent[0]) })],
      ['a figure that is not a number', (d) => { d.days[2].p50 = '3100'; return d; }],
      ['a figure that is not finite', (d) => { d.days[2].p90 = 1e400; return d; }],
      ['a negative figure', (d) => { d.recent[0].actual = -5; return d; }],
      ['range out of order', (d) => { d.days[2].p10 = d.days[2].p90 + 10; return d; }],
      ['an oversized title', (d) => ({ ...d, title: 'x'.repeat(5000) })],
      ['too many events in a day', (d) => { d.days[2].events = Array.from({ length: 50 }, () => ({ name: 'E' })); return d; }],
      ['a day label the axis cannot split', (d) => { d.days[0].label = 'Wednesday'; return d; }],
      ['an unknown staffing status', (d) => { d.days[2].staffing.status = 'boom'; return d; }],
      ['legend missing', (d) => { delete d.legend; return d; }],
    ];
    for (const [name, make] of cases) expect(validChart(make(good())), name).toBe(false);
  });

  it('the view runs the check before drawing', () => {
    expect(VIEW_HTML).toContain(VIEW_VALIDATOR);
    expect(VIEW_HTML).toContain("if (!validChart(d)) { showMessage('The chart data was not in the expected shape");
  });
});

