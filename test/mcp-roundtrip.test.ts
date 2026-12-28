// Real MCP round trips: the official SDK client on the 2026-07-28 protocol and on
// 2025-11-25, raw JSON-RPC as 2025-era hosts send it, in-process and over real
// HTTP against the local server (the same handler the Vercel Function serves).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { VIEW_URI } from '../src/chart-view.js';
import { INSTRUCTIONS, SERVER_NAME } from '../src/server.js';
import { snapshot } from '../src/snapshot.js';
import { startLocalServer } from '../scripts/local-server.js';
import { connectClient, inProcessFetch, IN_PROCESS_URL, textOf } from './helpers.js';

const CALLS: { name: string; arguments: Record<string, unknown>; expect: string }[] = [
  { name: 'get_overview', arguments: {}, expect: snapshot.overview.headline },
  { name: 'get_shop_forecast', arguments: { shop: 'Wickerlamp Pier', day: 'Saturday' }, expect: snapshot.scopes['wickerlamp-pier']!.days[3]!.why },
  { name: 'list_alerts', arguments: { day: 'Friday' }, expect: snapshot.alerts.find((a) => a.date === '2026-10-16')!.title },
  { name: 'get_week_vs_target', arguments: { shop: 'Old Town' }, expect: snapshot.week.scopes['old-town']!.line },
  { name: 'show_forecast_chart', arguments: {}, expect: snapshot.scopes.chain!.next14.mostLikely },
];

async function exercise(client: Client) {
  const { tools } = await client.listTools();
  expect(tools).toHaveLength(5);
  for (const c of CALLS) {
    const r = await client.callTool({ name: c.name, arguments: c.arguments });
    expect(r.isError, c.name).toBeFalsy();
    expect(textOf(r), c.name).toContain(c.expect);
    expect(r.structuredContent, c.name).toBeTruthy();
  }
  const chart = await client.callTool({ name: 'show_forecast_chart', arguments: { shop: 'Harbor' } });
  expect((chart.structuredContent as { days: unknown[] }).days).toEqual(
    snapshot.scopes.harbor!.days.map((d) => ({ date: d.date, label: d.label, weekday: d.weekday, weekend: d.weekend, open: d.open, p10: d.p10, p50: d.p50, p90: d.p90, mostLikely: d.mostLikely, likelyRange: d.likelyRange, events: d.events })),
  );
  const res = await client.readResource({ uri: VIEW_URI });
  const content = res.contents[0] as { mimeType?: string; text?: string };
  expect(content.mimeType).toBe('text/html;profile=mcp-app');
  expect(content.text?.startsWith('<!DOCTYPE html>')).toBe(true);
}

describe('SDK client, in-process', () => {
  for (const [mode, version] of [['auto', '2026-07-28'], ['legacy', '2025-11-25']] as const) {
    it(`${mode} negotiation lands on ${version} and every tool answers`, async () => {
      const client = await connectClient(IN_PROCESS_URL, mode, inProcessFetch());
      try {
        expect(client.getNegotiatedProtocolVersion()).toBe(version);
        await exercise(client);
      } finally {
        await client.close();
      }
    });
  }
});

/** One JSON-RPC message per POST, as 2025-era hosts send them. Answers may be JSON or SSE. */
async function rpc(send: typeof fetch, url: string, version: string, body: Record<string, unknown>) {
  const res = await send(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(body.method === 'initialize' ? {} : { 'mcp-protocol-version': version }) },
    body: JSON.stringify({ jsonrpc: '2.0', ...body }),
  });
  const text = await res.text();
  if (!('id' in body)) return { status: res.status, json: null };
  const line = text.trim().startsWith('{') ? text : text.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('');
  return { status: res.status, json: JSON.parse(line) };
}

describe('raw JSON-RPC, in-process', () => {
  for (const version of ['2025-06-18', '2025-11-25']) {
    it(`a ${version} host: initialize, tools/list, resources/read and a tool call`, async () => {
      const send = inProcessFetch();
      const init = await rpc(send, IN_PROCESS_URL, version, {
        id: 1, method: 'initialize',
        params: { protocolVersion: version, clientInfo: { name: 'raw', version: '1' }, capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } } },
      });
      expect(init.json.result.protocolVersion).toBe(version);
      expect(init.json.result.serverInfo.name).toBe(SERVER_NAME);
      expect(init.json.result.instructions).toBe(INSTRUCTIONS);
      expect(init.json.result.instructions).toContain('synthetic');
      await rpc(send, IN_PROCESS_URL, version, { method: 'notifications/initialized' });
      const list = await rpc(send, IN_PROCESS_URL, version, { id: 2, method: 'tools/list' });
      expect(list.json.result.tools).toHaveLength(5);
      const read = await rpc(send, IN_PROCESS_URL, version, { id: 3, method: 'resources/read', params: { uri: VIEW_URI } });
      expect(read.json.result.contents[0].mimeType).toBe('text/html;profile=mcp-app');
      expect(read.json.result.contents[0]._meta?.ui?.csp).toBeUndefined();
      const call = await rpc(send, IN_PROCESS_URL, version, { id: 4, method: 'tools/call', params: { name: 'list_alerts', arguments: { shop: 'harbour', day: 'sat' } } });
      expect(call.json.result.content[0].text).toContain(snapshot.alerts.find((a) => a.areaId === 'harbor' && a.date === '2026-10-17')!.reason);
      expect(call.json.result.content[0].text).toContain(snapshot.meta.dataNotice);
    });
  }
});

// A listen stream that stays open burns a serverless function's whole time limit, over and over.
describe('no idle streams', () => {
  it('advertises no change notices', async () => {
    const init = await rpc(inProcessFetch(), IN_PROCESS_URL, '2025-11-25', {
      id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', clientInfo: { name: 'raw', version: '1' }, capabilities: {} },
    });
    expect(init.json.result.capabilities.tools.listChanged).toBe(false);
    expect(init.json.result.capabilities.resources.listChanged).toBe(false);
  });

  it('closes a subscriptions/listen call at once, even when the client asks for every notice', async () => {
    const res = await inProcessFetch()(IN_PROCESS_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'subscriptions/listen' },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 9, method: 'subscriptions/listen',
        params: {
          notifications: { toolsListChanged: true, resourcesListChanged: true, promptsListChanged: true, resourceSubscriptions: [VIEW_URI] },
          _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'raw', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} },
        },
      }),
    });
    expect(res.status).toBe(200);
    const body = await Promise.race([res.text(), new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000))]);
    expect(body, 'the stream stayed open').not.toBeNull();
    expect(body).toContain('"resultType":"complete"');
  });
});

describe('over real HTTP against the local server', () => {
  let server: Awaited<ReturnType<typeof startLocalServer>>;
  beforeAll(async () => { server = await startLocalServer(0); });
  afterAll(async () => { await server.close(); });

  for (const [mode, version] of [['auto', '2026-07-28'], ['legacy', '2025-11-25']] as const) {
    it(`SDK client (${mode}, ${version}): every tool answers over the network`, async () => {
      const client = await connectClient(server.url, mode);
      try {
        expect(client.getNegotiatedProtocolVersion()).toBe(version);
        await exercise(client);
      } finally {
        await client.close();
      }
    });
  }

  it('GET on the endpoint answers 405, and / serves the explainer page', async () => {
    expect((await fetch(server.url)).status).toBe(405);
    const page = await fetch(server.url.replace('/mcp', '/'));
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('noindex');
  });

  it('a request with a foreign Host header is refused (DNS rebinding guard)', async () => {
    const { request } = await import('node:http');
    const u = new URL(server.url);
    const status = await new Promise<number>((resolve, reject) => {
      const req = request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers: { host: 'evil.example', 'content-type': 'application/json', accept: 'application/json, text/event-stream' } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
      req.on('error', reject);
      req.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));
    });
    expect(status).toBe(403);
  });
});

// After a deploy: MCP_URL=https://<project>.vercel.app/mcp npx vitest run test/mcp-roundtrip.test.ts
const LIVE = process.env.MCP_URL;
describe.runIf(Boolean(LIVE))('against a live endpoint (MCP_URL)', () => {
  for (const [mode, version] of [['auto', '2026-07-28'], ['legacy', '2025-11-25']] as const) {
    it(`SDK client (${mode}, ${version}): every tool answers`, async () => {
      const client = await connectClient(LIVE!, mode);
      try {
        expect(client.getNegotiatedProtocolVersion()).toBe(version);
        await exercise(client);
      } finally {
        await client.close();
      }
    });
  }

  it('GET on the endpoint answers 405', async () => {
    expect((await fetch(LIVE!)).status).toBe(405);
  });
});
