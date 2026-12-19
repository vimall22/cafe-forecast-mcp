// The public HTTP endpoint: the MCP handler behind three cheap checks that run
// before any server instance is created. The Vercel Function and the local
// server both use it.
//
// 1. Origin. Requests with no Origin header (every non-browser MCP client)
//    pass. A present Origin must be a well-formed origin (scheme, host and
//    port, exactly as a browser sends it) and on the allowlist: this endpoint's
//    own origin, https://claude.ai or https://claude.com. Anything else,
//    including an empty, malformed or opaque ("null") value, gets 403.
//    Responses carry no CORS headers, so no other site can read them anyway.
// 2. Size. A POST body over 64 KB (65,536 bytes) gets 413 before it is parsed.
//    The largest request in a full SDK client session measured 351 bytes;
//    test/endpoint.test.ts asserts every request in a session stays under 2 KB.
// 3. Batches. A JSON-RPC batch of more than 10 messages gets 400. Current MCP
//    clients do not batch; the 2025-03-26 protocol allowed it.

import { createHandler } from './server.js';

export const MAX_REQUEST_BYTES = 64 * 1024;
export const MAX_BATCH_MESSAGES = 10;
/** Browser origins allowed besides the endpoint's own origin, in case a Claude host relays one. */
export const ALLOWED_ORIGINS = ['https://claude.ai', 'https://claude.com'];

/**
 * The Origin rule. No header passes. A present header must parse as a URL whose
 * serialized origin is exactly the header (so no path, trailing slash, user
 * info, default port or odd casing) and be the endpoint's own origin or on
 * ALLOWED_ORIGINS. An empty, malformed or opaque value fails.
 */
export function originAllowed(header: string | null, endpointOrigin: string): boolean {
  if (header === null) return true;
  let parsed: URL;
  try { parsed = new URL(header); } catch { return false; }
  if (parsed.origin === 'null' || parsed.origin !== header) return false;
  return header === endpointOrigin || ALLOWED_ORIGINS.includes(header);
}

function jsonRpcError(status: number, message: string, code = -32600): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code, message }, id: null }), {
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
      if (!originAllowed(request.headers.get('origin'), new URL(request.url).origin)) {
        return jsonRpcError(403, 'Forbidden: this Origin is not allowed', -32000);
      }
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
