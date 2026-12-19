// npm run dev   serves the MCP endpoint at http://127.0.0.1:3330/mcp (PORT to change it)
import { startLocalServer } from './local-server.js';

const { url } = await startLocalServer(Number(process.env.PORT ?? 3330));
console.log(`MCP endpoint: ${url}`);
console.log('Try: npx @modelcontextprotocol/inspector --cli ' + url + ' --transport http --method tools/list');
