// Read-only by construction: every tool is annotated read-only, the snapshot is
// frozen, calling every tool changes nothing, and the runtime code has no way to
// write, call out or read secrets.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { VIEW_URI } from '../src/chart-view.js';
import { ALLOWED_ORIGINS } from '../src/endpoint.js';
import { snapshot } from '../src/snapshot.js';
import { chart, listAlerts, overview, shopForecast, weekVsTarget } from '../src/tools.js';
import { connectClient, inProcessFetch, IN_PROCESS_URL, root } from './helpers.js';

const TOOLS = ['get_overview', 'get_shop_forecast', 'list_alerts', 'get_week_vs_target', 'show_forecast_chart'];

describe('tools/list', () => {
  let client: Client;
  beforeAll(async () => { client = await connectClient(IN_PROCESS_URL, 'auto', inProcessFetch()); });
  afterAll(async () => { await client.close(); });

  it('has exactly the five tools, each annotated read-only, non-destructive, idempotent and closed-world', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...TOOLS].sort());
    for (const t of tools) {
      expect(t.annotations, t.name).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
      expect(t.description, t.name).toMatch(/synthetic demo data/);
    }
  });

  it('only the chart tool has a view, and it points at the ui:// resource', async () => {
    const { tools } = await client.listTools();
    for (const t of tools) {
      const meta = (t._meta ?? {}) as Record<string, any>;
      if (t.name === 'show_forecast_chart') {
        expect(meta.ui?.resourceUri).toBe(VIEW_URI);
        expect(meta['ui/resourceUri']).toBe(VIEW_URI);
      } else {
        expect(meta.ui).toBeUndefined();
      }
    }
  });
});

describe('nothing can change', () => {
  it('the snapshot is deep-frozen', () => {
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.scopes.chain!.days[0]!)).toBe(true);
    expect(Object.isFrozen(snapshot.alerts[0]!)).toBe(true);
    expect(() => { (snapshot.scopes.chain!.days[0] as { p50: number }).p50 = 1; }).toThrow(TypeError);
  });

  it('calling every tool, twice, gives the same answers and leaves the snapshot as it was', () => {
    const before = createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
    const run = () => [
      overview(), listAlerts({}), listAlerts({ shop: 'Harbor', day: 'Saturday' }), weekVsTarget({}), weekVsTarget({ shop: 'Emberkiln Hill' }),
      ...snapshot.order.map((id) => shopForecast({ shop: snapshot.scopes[id]!.name, day: 'Friday' })),
      ...snapshot.order.map((id) => chart({ shop: snapshot.scopes[id]!.name })),
    ];
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
    expect(createHash('sha256').update(JSON.stringify(snapshot)).digest('hex')).toBe(before);
  });

  it('the runtime code has no writes, network calls, environment reads or child processes', () => {
    for (const f of ['api/mcp.ts', 'src/endpoint.ts', 'src/server.ts', 'src/tools.ts', 'src/match.ts', 'src/snapshot.ts', 'src/chart-view.ts']) {
      const code = readFileSync(root(f), 'utf8');
      expect(code, f).not.toMatch(/node:fs|node:net|node:http|writeFile|appendFile|createWriteStream|unlink|XMLHttpRequest|WebSocket|process\.env|child_process|\beval\(/);
      // The only fetch is the Vercel handler's own method; nothing calls out.
      expect(code, f).not.toMatch(/(?<![.\w])fetch\((?!request: Request\))|globalThis\.fetch/);
      // The only URLs are the SVG namespace and the Origin allowlist, which are compared, never fetched.
      const urls = (code.match(/https?:\/\/[^\s'"<>)]+/g) ?? []).map((u) => u.replace(/[.,;:]+$/, ''));
      expect(urls.filter((u) => u !== 'http://www.w3.org/2000/svg' && !ALLOWED_ORIGINS.includes(u)), f).toEqual([]);
    }
  });
});
