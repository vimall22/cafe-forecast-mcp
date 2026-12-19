// npm run data:snapshot             reads data/sales.csv, writes data/snapshot.json
// npm run data:snapshot -- --check  builds it, runs the guards, prints the size, writes nothing
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseCsv } from '../src/data/generate.js';
import { buildSnapshot, checkSnapshot, snapshotText } from '../src/engine/snapshot-build.js';
import { writeAtomic } from './write-atomic.js';

const SALES = fileURLToPath(new URL('../data/sales.csv', import.meta.url));
const OUT = fileURLToPath(new URL('../data/snapshot.json', import.meta.url));

async function main() {
  const rows = parseCsv(await readFile(SALES, 'utf8'));
  const snapshot = buildSnapshot(rows);
  const text = snapshotText(snapshot);
  const problems = checkSnapshot(snapshot, text);
  if (problems.length) {
    for (const p of problems) console.error(p);
    process.exitCode = 1;
    return;
  }
  console.log(`Snapshot ${snapshot.meta.forecastVersion}: ${Buffer.byteLength(text)} bytes, ${snapshot.order.length} scopes, ${snapshot.alerts.length} alerts.`);
  if (process.argv.includes('--check')) return;
  await writeAtomic(OUT, text);
  console.log('Wrote data/snapshot.json.');
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
