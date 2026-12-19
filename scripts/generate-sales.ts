// npm run data:generate            writes data/sales.csv from the seeded generator
// npm run data:generate -- --check checks that data/sales.csv matches, writes nothing
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { generateSales, toCsv } from '../src/data/generate.js';
import { writeAtomic } from './write-atomic.js';

const OUT = fileURLToPath(new URL('../data/sales.csv', import.meta.url));

async function main() {
  const text = toCsv(generateSales());
  const rows = text.trim().split('\n').length - 1;
  if (process.argv.includes('--check')) {
    const current = await readFile(OUT, 'utf8').catch(() => '');
    if (current !== text) {
      console.error('data/sales.csv does not match the generator. Run npm run data:generate.');
      process.exitCode = 1;
      return;
    }
    console.log(`data/sales.csv matches the generator (${rows} rows).`);
    return;
  }
  await writeAtomic(OUT, text);
  console.log(`Wrote data/sales.csv: ${rows} rows, ${Buffer.byteLength(text)} bytes.`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
