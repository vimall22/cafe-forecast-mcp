import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createEndpoint } from '../src/endpoint.js';
import type { Snapshot } from '../src/snapshot-types.js';

export const root = (rel: string) => fileURLToPath(new URL(`../${rel}`, import.meta.url));
export const readText = (rel: string) => readFileSync(root(rel), 'utf8');

/** A fresh, unfrozen copy of the committed snapshot. */
export const committedSnapshot = (): Snapshot => JSON.parse(readText('data/snapshot.json')) as Snapshot;

/** The writing rules every answer must keep: no dashes as punctuation, no broken values. */
export const BROKEN = /[\u2013\u2014]|\bNaN\b|\bundefined\b|\bInfinity\b|\[object Object\]/;

export const IN_PROCESS_URL = 'http://cafe-forecast.local/mcp';

/** fetch that sends requests straight into the endpoint (the one Vercel serves), no network. */
export function inProcessFetch(): typeof fetch {
  const endpoint = createEndpoint();
  return ((input: RequestInfo | URL, init?: RequestInit) => endpoint.fetch(new Request(input, init))) as typeof fetch;
}

export async function connectClient(url: string, mode: 'auto' | 'legacy', fetchImpl?: typeof fetch): Promise<Client> {
  const client = new Client({ name: 'cafe-forecast-tests', version: '1.0.0' }, { versionNegotiation: { mode } });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), fetchImpl ? { fetch: fetchImpl } : {}));
  return client;
}

export function textOf(result: { content?: unknown }): string {
  const parts = (result.content ?? []) as { type: string; text?: string }[];
  return parts.filter((p) => p.type === 'text').map((p) => p.text ?? '').join('\n');
}
