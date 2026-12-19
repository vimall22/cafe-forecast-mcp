// The committed data is exactly what the scripts produce: regenerating the sales
// and rebuilding the snapshot gives the same bytes.
import { describe, expect, it } from 'vitest';
import { generateSales, parseCsv, toCsv } from '../src/data/generate.js';
import { buildSnapshot, checkSnapshot, MAX_BYTES, snapshotText } from '../src/engine/snapshot-build.js';
import { readText } from './helpers.js';

describe('determinism', () => {
  const csv = readText('data/sales.csv');
  const json = readText('data/snapshot.json');

  it('the seeded generator reproduces data/sales.csv byte for byte', () => {
    expect(toCsv(generateSales())).toBe(csv);
  });

  it('two runs of the generator give the same rows', () => {
    expect(generateSales()).toEqual(generateSales());
  });

  it('the sales file has one row per shop per day for one year', () => {
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(12 * 365);
    expect(new Set(rows.map((r) => r.date)).size).toBe(365);
    expect(rows.every((r) => (r.open ? r.sales > 0 : r.sales === 0))).toBe(true);
  });

  it('rebuilding the snapshot from data/sales.csv gives data/snapshot.json byte for byte', () => {
    expect(snapshotText(buildSnapshot(parseCsv(csv)))).toBe(json);
  });

  it('the committed snapshot passes its own guards (writing rules, finite numbers, size cap)', () => {
    expect(checkSnapshot(JSON.parse(json), json)).toEqual([]);
    expect(Buffer.byteLength(json)).toBeLessThan(MAX_BYTES);
  });

  it('the guards catch a dash, a broken number and an oversized file', () => {
    const snap = JSON.parse(json);
    expect(checkSnapshot(snap, json.replace('Larkspindle Coffee', 'Larkspindle \u2014 Coffee')).join(' ')).toMatch(/writing rules/);
    expect(checkSnapshot({ ...snap, x: Number.NaN }, json).join(' ')).toMatch(/not finite/);
    expect(checkSnapshot(snap, json + ' '.repeat(MAX_BYTES)).join(' ')).toMatch(/Too big/);
  });
});
