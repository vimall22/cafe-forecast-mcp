// The MCP server: five read-only tools and one MCP App view over the snapshot.
// Stateless: every request gets a fresh server from the factory.

import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { createMcpHandler, McpServer, type McpHttpHandler } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { VIEW_HTML, VIEW_URI } from './chart-view.js';
import { snapshot } from './snapshot.js';
import { chart, listAlerts, overview, shopForecast, weekVsTarget, type ToolAnswer } from './tools.js';

export const SERVER_NAME = 'cafe-forecast-mcp';
export const SERVER_VERSION = '0.1.0';

export const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const m = snapshot.meta;

export const INSTRUCTIONS = [
  `Read-only demo connector for ${m.chain}, an invented chain of 12 coffee shops in ${m.region}, an invented region.`,
  `All figures are synthetic demo data from forecast ${m.forecastVersion}, made ${m.asOf.label}; say that the data is synthetic when you quote it.`,
  `Money is US dollars of daily sales. The forecast covers ${m.forecast.label}.`,
  '"Most likely" is the middle forecast; the "likely range" is where about 8 days in 10 fell in the backtest.',
  '"Likely to run tight" means the most likely figure is above the staffing line (the sales a shop\'s standard shift schedule is built for); "could run tight" means only the top of the likely range is.',
  'This connector cannot change anything.',
  'Start with get_overview. Use show_forecast_chart when a chart would help.',
].join(' ');

const result = (a: ToolAnswer) => ({
  content: [{ type: 'text' as const, text: a.text }],
  structuredContent: a.structured,
  ...(a.isError ? { isError: true } : {}),
});

const shopList = snapshot.shops.map((s) => s.name).join(', ');
const areaList = snapshot.areas.map((a) => a.name).join(', ');

const SHOP = z.string().trim().min(1).max(80).optional()
  .describe(`A shop or area name. Shops: ${shopList}. Areas: ${areaList}. Partial names and small typos are fine. Leave it out for the whole chain.`);
const DAY = z.string().trim().min(1).max(40).optional()
  .describe(`One day in the forecast (${m.forecast.label}): "today", "tomorrow", a weekday such as "Friday", or a date such as "Sat 17 Oct" or "2026-10-17".`);
const KIND = z.enum(['all', 'run_tight', 'behind_target']).optional()
  .describe('"run_tight" for shop-days that are likely to (or could) run tight against their staffing plan, "behind_target" for shops behind or at risk on this week\'s target, "all" (default) for both.');

export const INPUT_SCHEMAS = {
  get_overview: z.strictObject({}),
  get_shop_forecast: z.strictObject({ shop: SHOP, day: DAY }),
  list_alerts: z.strictObject({ shop: SHOP, day: DAY, kind: KIND }),
  get_week_vs_target: z.strictObject({ shop: SHOP }),
  show_forecast_chart: z.strictObject({ shop: SHOP }),
};

// Change notices are off on purpose. The tools and the view never change between
// deploys, and the SDK's default (listChanged: true) invites every client to hold a
// subscriptions/listen stream open. On a serverless host each one runs until the
// function's time limit, is killed and is reopened, all day, for every open chat.
// With these off, the SDK acknowledges a listen call and closes it at once.
export const CAPABILITIES = { tools: { listChanged: false }, resources: { listChanged: false } } as const;

export function buildServer(): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, title: `${m.chain} forecast (demo)`, version: SERVER_VERSION },
    { instructions: INSTRUCTIONS, capabilities: CAPABILITIES },
  );

  server.registerTool('get_overview', {
    title: 'Overview this morning',
    description: `Start here. The headline for ${m.chain} this morning (synthetic demo data): today's and the next 7 days' most likely sales for the whole chain with likely ranges, this week against target, how many shop-days may run tight, the first alerts to act on, events coming up, and how accurate the forecast was in its backtest.`,
    inputSchema: INPUT_SCHEMAS.get_overview,
    annotations: { title: 'Overview this morning', ...READ_ONLY },
  }, async () => result(overview()));

  server.registerTool('get_shop_forecast', {
    title: 'Forecast for a shop, an area or the chain',
    description: 'The next 14 days of most likely daily sales with likely ranges, for one shop, one area or the whole chain (synthetic demo data), with 7 and 14-day totals, the busiest day, and how the forecast is built. Give a day to get that day\'s full calculation (usual day x weekday x season x event lift) and, for an area or the chain, each shop\'s figure that day.',
    inputSchema: INPUT_SCHEMAS.get_shop_forecast,
    annotations: { title: 'Forecast for a shop, an area or the chain', ...READ_ONLY },
  }, async (args) => result(shopForecast(args)));

  server.registerTool('list_alerts', {
    title: 'Alerts and decisions',
    description: 'What needs a decision in the next 14 days (synthetic demo data): shop-days that are likely to (or could) run tight against their staffing plan, and shops behind or at risk on this week\'s target, each with the reason and a suggested step. Filter by shop or area, by day (for example "Friday" to ask which shops are tight on Friday), and by kind.',
    inputSchema: INPUT_SCHEMAS.list_alerts,
    annotations: { title: 'Alerts and decisions', ...READ_ONLY },
  }, async (args) => result(listAlerts(args)));

  server.registerTool('get_week_vs_target', {
    title: 'This week against target',
    description: `This week (${snapshot.week.label}) against the weekly sales target (synthetic demo data): sales so far, the most likely figure for the remaining days, where the week most likely lands with its likely range, and a verdict (ahead, on track, at risk, behind). For the chain or an area it also lists each area or shop.`,
    inputSchema: INPUT_SCHEMAS.get_week_vs_target,
    annotations: { title: 'This week against target', ...READ_ONLY },
  }, async (args) => result(weekVsTarget(args)));

  registerAppTool(server, 'show_forecast_chart', {
    title: 'Forecast chart',
    description: 'Shows an interactive chart of the next 14 days for a shop, an area or the whole chain (synthetic demo data): the most likely line inside its likely range, actual sales for the last 14 days, weekends, calendar events and, for a shop, the staffing line with the days likely to run tight. Hosts without interactive views get the same figures as text.',
    inputSchema: INPUT_SCHEMAS.show_forecast_chart,
    annotations: { title: 'Forecast chart', ...READ_ONLY },
    _meta: { ui: { resourceUri: VIEW_URI } },
  }, async (args) => result(chart(args)));

  registerAppResource(server, 'Forecast chart view', VIEW_URI, {
    title: 'Forecast chart view',
    description: 'Self-contained HTML for the forecast chart. It makes no outside requests.',
    _meta: { ui: { prefersBorder: false } },
  }, async () => ({
    // No csp: the view needs no outside origin, so the host's restrictive default applies.
    contents: [{ uri: VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: VIEW_HTML, _meta: { ui: { prefersBorder: false } } }],
  }));

  return server;
}

/** A web-standard fetch handler: a fresh server for every request. */
export function createHandler(options: { maxRequestBodySize?: number } = {}): McpHttpHandler {
  return createMcpHandler(() => buildServer(), { ...options, onerror: (e) => console.error(`[${SERVER_NAME}]`, e.message) });
}
