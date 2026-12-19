// A local HTTP server for testing: the same endpoint as the Vercel Function, bound
// to 127.0.0.1, behind the SDK's localhost Host and Origin guards (the handler
// checks neither itself). Not deployed.
import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { localhostHostValidation, localhostOriginValidation, toNodeHandler } from '@modelcontextprotocol/node';
import { createEndpoint } from '../src/endpoint.js';

const INDEX = fileURLToPath(new URL('../public/index.html', import.meta.url));

export async function startLocalServer(port = 3330): Promise<{ server: Server; url: string; close: () => Promise<void> }> {
  const node = toNodeHandler(createEndpoint());
  const validateHost = localhostHostValidation();
  const validateOrigin = localhostOriginValidation();
  const index = await readFile(INDEX, 'utf8');
  const server = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    if (path === '/' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(index);
      return;
    }
    if (path !== '/mcp' && path !== '/api/mcp') {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('The MCP endpoint is /mcp.\n');
      return;
    }
    if (!validateHost(req, res) || !validateOrigin(req, res)) return;
    void node(req, res);
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const { port: actual } = server.address() as AddressInfo;
  return {
    server,
    url: `http://127.0.0.1:${actual}/mcp`,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}
