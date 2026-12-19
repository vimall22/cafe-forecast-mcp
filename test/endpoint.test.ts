// The public endpoint's guards: Origin, request size and batch size. Tested on
// the endpoint itself and through the Vercel Function's default export.
import { describe, expect, it } from 'vitest';
import vercel from '../api/mcp.js';
import { ALLOWED_ORIGIN_HOSTS, createEndpoint, MAX_BATCH_MESSAGES, MAX_REQUEST_BYTES } from '../src/endpoint.js';
import { connectClient, IN_PROCESS_URL } from './helpers.js';

const HEADERS = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' };
const TOOLS_LIST = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

function post(body: string, extra: Record<string, string> = {}, url = IN_PROCESS_URL): Request {
  return new Request(url, { method: 'POST', headers: { ...HEADERS, ...extra }, body });
}

describe('request sizes from a real client', () => {
  it('a full SDK client session stays far under the 64 KB cap', async () => {
    const sizes: number[] = [];
    const endpoint = createEndpoint();
    const recording = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      sizes.push((await req.clone().arrayBuffer()).byteLength);
      return endpoint.fetch(req);
    }) as typeof fetch;
    for (const mode of ['auto', 'legacy'] as const) {
      const client = await connectClient(IN_PROCESS_URL, mode, recording);
      await client.listTools();
      await client.callTool({ name: 'get_shop_forecast', arguments: { shop: 'Wickerlamp Pier', day: 'Saturday' } });
      await client.callTool({ name: 'list_alerts', arguments: { shop: 'Brisquell Harbor', day: 'Friday', kind: 'run_tight' } });
      await client.callTool({ name: 'show_forecast_chart', arguments: { shop: 'Old Brisquell' } });
      await client.close();
    }
    expect(sizes.length).toBeGreaterThan(6);
    expect(Math.max(...sizes)).toBeLessThan(2048);
    expect(MAX_REQUEST_BYTES).toBe(65536);
  });
});

describe('Origin', () => {
  const endpoint = createEndpoint();
  it('passes requests with no Origin, the endpoint\'s own origin, and Claude\'s web apps', async () => {
    expect((await endpoint.fetch(post(TOOLS_LIST))).status).toBe(200);
    expect((await endpoint.fetch(post(TOOLS_LIST, { origin: new URL(IN_PROCESS_URL).origin }))).status).toBe(200);
    for (const host of ALLOWED_ORIGIN_HOSTS) expect((await endpoint.fetch(post(TOOLS_LIST, { origin: `https://${host}` }))).status).toBe(200);
  });

  it('refuses any other Origin with 403, including the opaque "null" origin', async () => {
    for (const origin of ['https://evil.example', 'http://localhost:5173', 'null', 'https://claude.ai.evil.example']) {
      const res = await endpoint.fetch(post(TOOLS_LIST, { origin }));
      expect(res.status, origin).toBe(403);
    }
  });

  it('sends no CORS headers', async () => {
    const res = await endpoint.fetch(post(TOOLS_LIST, { origin: 'https://claude.ai' }));
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('request size', () => {
  const endpoint = createEndpoint();
  it('accepts a body just under 64 KB', async () => {
    const body = TOOLS_LIST.slice(0, -1) + ' '.repeat(MAX_REQUEST_BYTES - TOOLS_LIST.length - 10) + '}';
    expect(Buffer.byteLength(body)).toBeLessThan(MAX_REQUEST_BYTES);
    expect((await endpoint.fetch(post(body))).status).toBe(200);
  });

  it('refuses a larger body with 413 before parsing it, with or without a Content-Length header', async () => {
    const big = TOOLS_LIST.slice(0, -1) + ' '.repeat(MAX_REQUEST_BYTES) + '}';
    const res = await endpoint.fetch(post(big));
    expect(res.status).toBe(413);
    expect((await res.json()).error.message).toContain(`${MAX_REQUEST_BYTES} bytes`);
    const declared = await endpoint.fetch(post(big, { 'content-length': String(Buffer.byteLength(big)) }));
    expect(declared.status).toBe(413);
  });
});

describe('JSON-RPC batches', () => {
  const endpoint = createEndpoint();
  const batch = (n: number) => JSON.stringify(Array.from({ length: n }, (_, i) => ({ jsonrpc: '2.0', id: i + 1, method: 'tools/list' })));

  it(`refuses a batch of more than ${MAX_BATCH_MESSAGES} messages with 400`, async () => {
    const res = await endpoint.fetch(post(batch(MAX_BATCH_MESSAGES + 1)));
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toContain(`must not exceed ${MAX_BATCH_MESSAGES} messages`);
  });

  it('leaves smaller batches to the SDK', async () => {
    const res = await endpoint.fetch(post(batch(2)));
    expect(await res.text()).not.toContain(`must not exceed ${MAX_BATCH_MESSAGES} messages`);
  });
});

describe('the Vercel Function', () => {
  it('serves through the same guards', async () => {
    const url = 'https://cafe-forecast.example/api/mcp';
    expect((await vercel.fetch(post(TOOLS_LIST, {}, url))).status).toBe(200);
    expect((await vercel.fetch(post(TOOLS_LIST, { origin: 'https://evil.example' }, url))).status).toBe(403);
    expect((await vercel.fetch(post(' '.repeat(MAX_REQUEST_BYTES + 1), {}, url))).status).toBe(413);
    expect((await vercel.fetch(new Request(url))).status).toBe(405);
  });
});
