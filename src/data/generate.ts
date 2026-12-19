// The seeded sales generator. Same seed, same sales, on every machine.
//
// sales = base x trend x weekday shape x season x event lift x weather x noise
//
// The weather is one draw per day shared by the whole region (seaside shops feel
// it more), so shops move together a little, as real shops do. Events and the
// college's breaks multiply in through their hidden lifts in chain.ts.

import { CHAIN, EVENTS, SEASON_SHAPES, SHOPS, type ShopConfig } from './chain.js';
import { dateRange, dayOfWeek, interpolateMonthly } from './calendar.js';
import { mulberry32, normal } from './rng.js';

export interface SalesRow {
  date: string;
  shopId: string;
  open: boolean;
  /** Whole dollars. 0 when closed. */
  sales: number;
}

const WEATHER_SD = 0.04;

function season(shop: ShopConfig, date: string): number {
  return interpolateMonthly(SEASON_SHAPES[shop.truth.season], date);
}

function eventLift(shopId: string, date: string): number {
  let lift = 1;
  for (const e of EVENTS) {
    if (e.dates.includes(date) && e.truthLift[shopId] !== undefined) lift *= e.truthLift[shopId]!;
  }
  return lift;
}

export function generateSales(): SalesRow[] {
  const rand = mulberry32(CHAIN.seed);
  const dates = dateRange(CHAIN.historyFrom, CHAIN.historyTo);
  const rows: SalesRow[] = [];
  dates.forEach((date, i) => {
    const weather = normal(rand);
    for (const shop of SHOPS) {
      // Draw every day, open or not, so one change never shifts the rest of the stream.
      const own = normal(rand);
      const dow = dayOfWeek(date);
      const weekday = shop.truth.week[dow]!;
      if (weekday === 0 || CHAIN.closedDates.includes(date)) {
        rows.push({ date, shopId: shop.id, open: false, sales: 0 });
        continue;
      }
      const trend = 1 + (shop.truth.trendPerYear * i) / 365;
      const weatherFactor = 1 + shop.truth.weather * WEATHER_SD * weather;
      const noise = Math.min(1.8, Math.max(0.4, 1 + shop.truth.noise * own));
      const value = shop.truth.base * trend * weekday * season(shop, date) * eventLift(shop.id, date) * weatherFactor * noise;
      rows.push({ date, shopId: shop.id, open: true, sales: Math.max(0, Math.round(value)) });
    }
  });
  return rows;
}

export const CSV_HEADER = 'date,shop_id,open,sales';

export function toCsv(rows: SalesRow[]): string {
  return [CSV_HEADER, ...rows.map((r) => `${r.date},${r.shopId},${r.open ? 1 : 0},${r.sales}`)].join('\n') + '\n';
}

export function parseCsv(text: string): SalesRow[] {
  const lines = text.trim().split('\n');
  if (lines[0] !== CSV_HEADER) throw new Error(`Unexpected CSV header: ${lines[0]}`);
  return lines.slice(1).map((line, n) => {
    const [date, shopId, open, sales] = line.split(',');
    if (!date || !shopId || (open !== '0' && open !== '1') || sales === undefined || !/^\d+$/.test(sales)) {
      throw new Error(`Bad CSV line ${n + 2}: ${line}`);
    }
    return { date, shopId, open: open === '1', sales: Number(sales) };
  });
}
