// npm run test:view [-- --out <folder>]
//
// Renders the chart view in headless Chrome, hosted by the ext-apps AppBridge
// (test/host.ts) in a sandboxed iframe under the default CSP, with real tool
// results from the server. Checks the handshake, the size reports, the text, and
// that there are no console or CSP errors; saves a screenshot per case.
//
// It needs Chrome and a copy of playwright-core, neither of which this project
// installs. Point at them with CHROME=<path to the Chrome binary> and
// PLAYWRIGHT_CORE=<path to a playwright-core folder>, or install playwright-core
// globally. Not part of npm test.
import { createServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { VIEW_URI } from '../src/chart-view.js';
import { snapshot } from '../src/snapshot.js';
import { connectClient, inProcessFetch, IN_PROCESS_URL } from '../test/helpers.js';

const outArg = process.argv.indexOf('--out');
const OUT = resolve(outArg > 0 ? process.argv[outArg + 1]! : fileURLToPath(new URL('../view-test-output', import.meta.url)));

const CHROME = process.env.CHROME ?? [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find((p) => existsSync(p));

interface Case { name: string; tool: string; args: Record<string, unknown>; width: number; theme: 'light' | 'dark'; hover?: number; expect: string[]; mutate?: (r: any) => any }

const pier = snapshot.scopes['wickerlamp-pier']!;
const boat = snapshot.scopes['oarsend-row']!;
const chain = snapshot.scopes.chain!;
const CASES: Case[] = [
  { name: 'chain-720', tool: 'show_forecast_chart', args: {}, width: 720, theme: 'light', expect: [chain.next14.mostLikely, 'Synthetic demo data', snapshot.meta.dataNotice] },
  { name: 'chain-720-hover', tool: 'show_forecast_chart', args: {}, width: 720, theme: 'light', hover: 17, expect: [chain.days[3]!.mostLikely, chain.days[3]!.likelyRange] },
  { name: 'shop-wickerlamp-pier-720', tool: 'show_forecast_chart', args: { shop: 'Wickerlamp Pier' }, width: 720, theme: 'light', expect: [pier.next14.mostLikely, 'Staffing line', 'Brisquell Lantern Tide'] },
  { name: 'shop-closed-days-720', tool: 'show_forecast_chart', args: { shop: 'Oarsend Row' }, width: 720, theme: 'light', expect: [boat.next14.mostLikely, 'Closed'] },
  { name: 'chain-360', tool: 'show_forecast_chart', args: {}, width: 360, theme: 'light', expect: [chain.next14.mostLikely] },
  { name: 'shop-dark-720', tool: 'show_forecast_chart', args: { shop: 'Brassdial Square' }, width: 720, theme: 'dark', expect: [snapshot.scopes['brassdial-square']!.next14.mostLikely] },
  { name: 'error-ambiguous', tool: 'show_forecast_chart', args: { shop: 'row' }, width: 720, theme: 'light', expect: ['could mean Oarsend Row or Ledgerhall Row'] },
  { name: 'error-malformed-payload', tool: 'show_forecast_chart', args: {}, width: 720, theme: 'light', expect: ['not in the expected shape'], mutate: (r) => ({ ...r, structuredContent: { ...r.structuredContent, days: Array.from({ length: 500 }, () => ({})) } }) },
];

async function main() {
  if (!CHROME) throw new Error('Chrome not found. Set CHROME to the Chrome binary.');
  const require = createRequire(import.meta.url);
  const pw = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core') as { chromium: { launch: (o: object) => Promise<any> } };

  const client = await connectClient(IN_PROCESS_URL, 'auto', inProcessFetch());
  const res = await client.readResource({ uri: VIEW_URI });
  const html = (res.contents[0] as { text: string }).text;

  const bundle = await build({ entryPoints: [fileURLToPath(new URL('../test/host.ts', import.meta.url))], bundle: true, format: 'iife', platform: 'browser', write: false, logLevel: 'silent' });
  const page = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:20px"><div id="stage"></div><script>${bundle.outputFiles[0]!.text}</script></body></html>`;
  // Serve the host over local HTTP: headless Chrome crashed on setContent with a sandboxed srcdoc iframe.
  const server = createServer((_, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page); });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

  await mkdir(OUT, { recursive: true });
  const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true });
  let failed = 0;
  try {
    for (const c of CASES) {
      const raw = await client.callTool({ name: c.tool, arguments: c.args });
      const result = c.mutate ? c.mutate(raw) : raw;
      const ctx = await browser.newContext({ viewport: { width: c.width + 40, height: 900 }, deviceScaleFactor: Number(process.env.VIEW_SCALE ?? 1) });
      const p = await ctx.newPage();
      const problems: string[] = [];
      p.on('console', (m: any) => { if (m.type() === 'error' || /Content Security Policy|Refused/.test(m.text())) problems.push(m.text()); });
      p.on('pageerror', (e: Error) => problems.push(e.message));
      await p.goto(url);
      const out = await p.evaluate((a: unknown) => (window as any).runView(a), { html, args: c.args, result, width: c.width, theme: c.theme });
      const frame = p.frameLocator('iframe');
      if (c.hover !== undefined) {
        await frame.locator('rect.hit').nth(c.hover).hover();
        await p.waitForTimeout(150);
      }
      if (process.env.VIEW_DEBUG) {
        const box = await p.locator('iframe').evaluate((f: HTMLIFrameElement) => [f.getBoundingClientRect().width, f.getBoundingClientRect().height, f.style.cssText]);
        const inner = await frame.locator('html').evaluate(() => [window.innerWidth, window.innerHeight, document.documentElement.getBoundingClientRect().height]);
        console.log('debug', c.name, JSON.stringify(box), JSON.stringify(inner));
      }
      const text: string = await frame.locator('body').innerText();
      const tip: string = c.hover !== undefined ? await frame.locator('#tip').innerText() : '';
      const missing = c.expect.filter((e) => !(text + tip).includes(e));
      const ok = out.initialized && out.sizes.length > 0 && out.sizes.at(-1).height > 0 && missing.length === 0 && problems.length === 0;
      const shot = join(OUT, `${c.name}.png`);
      await p.locator('#stage').screenshot({ path: shot });
      console.log(`${ok ? 'PASS' : 'FAIL'} ${c.name}: initialized=${out.initialized}, size reports=${out.sizes.length}, height=${out.sizes.at(-1)?.height ?? 0}${missing.length ? `, missing ${JSON.stringify(missing)}` : ''}${problems.length ? `, console: ${problems.join(' | ')}` : ''}${c.tool && result.isError ? ' (error case)' : ''}`);
      if (!ok) failed++;
      await ctx.close();
    }
  } finally {
    await browser.close();
    await client.close();
    server.close();
  }
  console.log(`${CASES.length - failed} of ${CASES.length} view cases passed. Screenshots: ${OUT}`);
  if (failed) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
