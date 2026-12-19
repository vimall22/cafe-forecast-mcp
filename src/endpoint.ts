// The public HTTP endpoint: the MCP handler behind three cheap checks that run
// before any server instance is created. The Vercel Function and the local
// server both use it.
//
// 1. Origin. Requests with no Origin header (every non-browser MCP client)
//    pass. A browser Origin must be this endpoint's own host or one of Claude's
//    web apps; anything else gets 403. Responses carry no CORS headers, so no
//    other site can read them from a browser either way.
// 2. Size. A request body over 64 KB gets 413 before it is parsed. A full
//    client session measures under 1 KB per request (test/endpoint.test.ts).
// 3. Batches. A JSON-RPC batch of more than 10 messages gets 400. Current MCP
//    clients do not batch; the 2025-03-26 protocol allowed it.

import { originValidationResponse } from '@modelcontextprotocol/server';
import { createHandler } from './server.js';

export const MAX_REQUEST_BYTES = 64 * 1024;
export const MAX_BATCH_MESSAGES = 10;
/** Browser origins allowed besides the endpoint's own host, in case a host relays one. */
export const ALLOWED_ORIGIN_HOSTS = ['claude.ai', 'claude.com'];

function jsonRpcError(status: number, message: string): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32600, message }, id: null }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** Read the body up to `max` bytes. Returns null when it is larger. */
async function readBounded(request: Request, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > max) return null;
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { body.set(c, at); at += c.byteLength; }
  return body;
}

export interface Endpoint {
  fetch(request: Request): Promise<Response>;
}

export function createEndpoint(): Endpoint {
  const handler = createHandler({ maxRequestBodySize: MAX_REQUEST_BYTES });
  return {
    async fetch(request: Request): Promise<Response> {
      const own = new URL(request.url).hostname;
      const refused = originValidationResponse(request, [own, ...ALLOWED_ORIGIN_HOSTS]);
      if (refused) return refused;
      if (request.method !== 'POST') return handler.fetch(request);

      const body = await readBounded(request, MAX_REQUEST_BYTES);
      if (body === null) return jsonRpcError(413, `Payload Too Large: the request body must not exceed ${MAX_REQUEST_BYTES} bytes`);
      let parsed: unknown;
      try { parsed = JSON.parse(new TextDecoder().decode(body)); } catch { parsed = undefined; }
      if (Array.isArray(parsed) && parsed.length > MAX_BATCH_MESSAGES) {
        return jsonRpcError(400, `Invalid Request: a batch must not exceed ${MAX_BATCH_MESSAGES} messages`);
      }
      // Hand the SDK the same bytes in a fresh request: it parses and answers as usual.
      return handler.fetch(new Request(request.url, { method: 'POST', headers: request.headers, body }));
    },
  };
}
