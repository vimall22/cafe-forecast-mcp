// Vercel Function: Streamable HTTP MCP endpoint at /api/mcp (and /mcp through
// the rewrite in vercel.json). A web-standard fetch handler, no state.
import { createHandler } from '../src/server.js';

const handler = createHandler();

export default {
  fetch(request: Request): Promise<Response> {
    return handler.fetch(request);
  },
};
