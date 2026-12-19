// Input schemas: bad input is refused as a tool error (isError), never a crash,
// both in the schemas themselves and through a real MCP client.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { INPUT_SCHEMAS } from '../src/server.js';
import { connectClient, inProcessFetch, IN_PROCESS_URL, textOf } from './helpers.js';

const BAD: [keyof typeof INPUT_SCHEMAS, Record<string, unknown>][] = [
  ['get_overview', { shop: 'Wickerlamp Pier' }],
  ['get_shop_forecast', { shop: 42 }],
  ['get_shop_forecast', { shop: '' }],
  ['get_shop_forecast', { shop: '   ' }],
  ['get_shop_forecast', { shop: 'x'.repeat(81) }],
  ['get_shop_forecast', { day: 17 }],
  ['get_shop_forecast', { shop: 'Wickerlamp Pier', extra: true }],
  ['list_alerts', { kind: 'urgent' }],
  ['list_alerts', { kind: ['run_tight'] }],
  ['list_alerts', { day: 'x'.repeat(41) }],
  ['get_week_vs_target', { shop: null }],
  ['show_forecast_chart', { shop: { name: 'Wickerlamp Pier' } }],
];

describe('input schemas', () => {
  it('refuse each bad input', () => {
    for (const [tool, args] of BAD) expect(INPUT_SCHEMAS[tool].safeParse(args).success, `${tool} ${JSON.stringify(args)}`).toBe(false);
  });

  it('accept good input and trim it', () => {
    expect(INPUT_SCHEMAS.get_overview.safeParse({}).success).toBe(true);
    expect(INPUT_SCHEMAS.list_alerts.parse({ shop: '  Harbor ', day: ' Friday', kind: 'run_tight' })).toEqual({ shop: 'Harbor', day: 'Friday', kind: 'run_tight' });
    expect(INPUT_SCHEMAS.show_forecast_chart.parse({})).toEqual({});
  });
});

describe('through an MCP client', () => {
  let client: Client;
  beforeAll(async () => { client = await connectClient(IN_PROCESS_URL, 'auto', inProcessFetch()); });
  afterAll(async () => { await client.close(); });

  it('each bad input comes back as isError with the reason, not a protocol crash', async () => {
    for (const [tool, args] of BAD) {
      const r = await client.callTool({ name: tool, arguments: args });
      expect(r.isError, `${tool} ${JSON.stringify(args)}`).toBe(true);
      expect(textOf(r)).toMatch(/validation/i);
    }
  });

  it('the advertised JSON Schemas say what is allowed', async () => {
    const { tools } = await client.listTools();
    const alerts = tools.find((t) => t.name === 'list_alerts')!;
    const props = alerts.inputSchema.properties as Record<string, { enum?: string[]; maxLength?: number; description?: string }>;
    expect(props.kind!.enum).toEqual(['all', 'run_tight', 'behind_target']);
    expect(props.shop!.maxLength).toBe(80);
    expect(props.day!.description).toContain('Friday');
    expect(alerts.inputSchema.additionalProperties).toBe(false);
  });
});
