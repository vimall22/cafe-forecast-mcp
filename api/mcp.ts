// Vercel Function: Streamable HTTP MCP endpoint at /api/mcp (and /mcp through
// the rewrite in vercel.json). A web-standard fetch handler, no state, behind the
// Origin, size and batch checks in src/endpoint.ts.
import { createEndpoint } from '../src/endpoint.js';

const endpoint = createEndpoint();

export default {
  fetch(request: Request): Promise<Response> {
    return endpoint.fetch(request);
  },
};
