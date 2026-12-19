// The invented coffee chain. Every name here is made up: the chain, the
// region, the areas, the shops and the events. Nothing describes a real business.
//
// Two kinds of settings live here:
// - what the business knows (shops, opening days, staffing lines, targets, the event
//   calendar), which the forecast engine may read;
// - the generator's hidden "truth" (base sales, weekday shapes, seasons, how
//   much each event lifts each shop), which the engine never sees. It has to
//   learn those from the sales history, like it would with real data.

import { addDays, dateRange, dayOfWeek } from './calendar.js';

export const CHAIN = {
  name: 'Larkspindle Coffee',
  region: 'Brisquell',
  currency: 'USD',
  symbol: '$',
  /** The morning the forecast is made. Sales up to the day before are known. */
  asOf: '2026-10-14',
  asOfTime: '7:00am',
  /** One year of daily sales. */
  historyFrom: '2025-10-14',
  historyTo: '2026-10-13',
  /** How many days ahead the forecast runs. */
  horizon: 14,
  /** The week the targets are for (Monday to Sunday). */
  weekFrom: '2026-10-12',
  weekTo: '2026-10-18',
  /** Seed for the generator. Change it and every figure changes. */
  seed: 20261014,
  /** Days every shop is closed. */
  closedDates: ['2025-12-25', '2026-01-01'] as readonly string[],
} as const;

export const FORECAST_VERSION = 'LC-2026-10-14';

export interface AreaConfig {
  id: string;
  name: string;
  /** Other words a person might type for this area. */
  aliases: string[];
}

export const AREAS: AreaConfig[] = [
  { id: 'harbor', name: 'Brisquell Harbor', aliases: ['harbor', 'harbour', 'the harbor', 'waterfront', 'seafront', 'marina'] },
  { id: 'old-town', name: 'Old Brisquell', aliases: ['old town', 'oldtown', 'town center', 'town centre', 'downtown'] },
  { id: 'uplands', name: 'Brisquell Uplands', aliases: ['uplands', 'upland', 'the uplands'] },
];

export type SeasonKind = 'seaside' | 'town' | 'commuter';
type Week = readonly [number, number, number, number, number, number, number];

export interface ShopConfig {
  id: string;
  name: string;
  areaId: string;
  aliases: string[];
  /** Known to the business. The standard shift schedule (the staffing plan) is built for sales up to these
   *  figures on a weekday and on a weekend day. */
  staffing: { weekday: number; weekend: number };
  weeklyTarget: number;
  /** Hidden truth for the generator. A 0 in the week means closed that day. */
  truth: {
    base: number;
    week: Week;
    season: SeasonKind;
    noise: number;
    weather: number;
    trendPerYear: number;
  };
}

// Mon, Tue, Wed, Thu, Fri, Sat, Sun
const SEASIDE_WEEK: Week = [0.85, 0.85, 0.9, 0.95, 1.1, 1.35, 1.3];
const COMMUTER_WEEK: Week = [1.15, 1.2, 1.2, 1.15, 1.05, 0.6, 0.48];

export const SHOPS: ShopConfig[] = [
  {
    id: 'wickerlamp-pier', name: 'Wickerlamp Pier', areaId: 'harbor', aliases: ['wickerlamp', 'the pier', 'pier'],
    staffing: { weekday: 2900, weekend: 3600 }, weeklyTarget: 18000,
    truth: { base: 2400, week: SEASIDE_WEEK, season: 'seaside', noise: 0.09, weather: 2.5, trendPerYear: 0.04 },
  },
  {
    id: 'tollwhistle-quay', name: 'Tollwhistle Quay', areaId: 'harbor', aliases: ['tollwhistle', 'ferry', 'ferry terminal', 'the quay'],
    staffing: { weekday: 4000, weekend: 2100 }, weeklyTarget: 20000,
    truth: { base: 2600, week: COMMUTER_WEEK, season: 'commuter', noise: 0.08, weather: 1, trendPerYear: 0.02 },
  },
  {
    id: 'saltwhorl-yard', name: 'Saltwhorl Yard', areaId: 'harbor', aliases: ['saltwhorl', 'salt yard'],
    staffing: { weekday: 2600, weekend: 3700 }, weeklyTarget: 16500,
    truth: { base: 2100, week: [0.85, 0.85, 0.9, 0.95, 1.05, 1.45, 1.4], season: 'seaside', noise: 0.1, weather: 1.8, trendPerYear: 0.03 },
  },
  {
    id: 'oarsend-row', name: 'Oarsend Row', areaId: 'harbor', aliases: ['oarsend', 'boatshed', 'boat shed'],
    staffing: { weekday: 2400, weekend: 3000 }, weeklyTarget: 11500,
    truth: { base: 1700, week: [0, 0.85, 0.9, 0.95, 1.1, 1.4, 1.35], season: 'seaside', noise: 0.11, weather: 2.2, trendPerYear: 0.0 },
  },
  {
    id: 'brassdial-square', name: 'Brassdial Square', areaId: 'old-town', aliases: ['brassdial', 'clock tower', 'the square'],
    staffing: { weekday: 3900, weekend: 4900 }, weeklyTarget: 21000,
    truth: { base: 2800, week: [0.9, 0.9, 0.95, 0.95, 1.05, 1.4, 1.0], season: 'town', noise: 0.08, weather: 1, trendPerYear: 0.03 },
  },
  {
    id: 'ledgerhall-row', name: 'Ledgerhall Row', areaId: 'old-town', aliases: ['ledgerhall', 'offices'],
    staffing: { weekday: 3500, weekend: 1600 }, weeklyTarget: 15900,
    truth: { base: 2500, week: [1.1, 1.15, 1.15, 1.1, 1.0, 0.5, 0], season: 'commuter', noise: 0.08, weather: 0.8, trendPerYear: 0.02 },
  },
  {
    id: 'vatterly-arches', name: 'Vatterly Arches', areaId: 'old-town', aliases: ['vatterly', 'arches'],
    staffing: { weekday: 2800, weekend: 3000 }, weeklyTarget: 15000,
    truth: { base: 2000, week: [0.95, 0.95, 1.0, 1.0, 1.1, 1.25, 1.05], season: 'town', noise: 0.09, weather: 1, trendPerYear: 0.05 },
  },
  {
    id: 'shuttleby-lane', name: 'Shuttleby Lane', areaId: 'old-town', aliases: ['shuttleby'],
    staffing: { weekday: 2000, weekend: 2500 }, weeklyTarget: 11600,
    truth: { base: 1600, week: [0.9, 0.9, 0.9, 0.95, 1.0, 1.3, 1.2], season: 'town', noise: 0.1, weather: 1, trendPerYear: -0.05 },
  },
  {
    id: 'scholmere-green', name: 'Scholmere Green', areaId: 'uplands', aliases: ['scholmere', 'college', 'campus', 'the green'],
    staffing: { weekday: 3200, weekend: 1400 }, weeklyTarget: 13800,
    truth: { base: 2200, week: [1.15, 1.2, 1.2, 1.15, 0.95, 0.45, 0], season: 'commuter', noise: 0.1, weather: 0.8, trendPerYear: 0.03 },
  },
  {
    id: 'railwhistle-halt', name: 'Railwhistle Halt', areaId: 'uplands', aliases: ['railwhistle', 'station', 'the station', 'train station'],
    staffing: { weekday: 3600, weekend: 1900 }, weeklyTarget: 16000,
    truth: { base: 2300, week: COMMUTER_WEEK, season: 'commuter', noise: 0.09, weather: 1, trendPerYear: 0.02 },
  },
  {
    id: 'pippinfold-rise', name: 'Pippinfold Rise', areaId: 'uplands', aliases: ['pippinfold', 'orchard'],
    staffing: { weekday: 2100, weekend: 2700 }, weeklyTarget: 11100,
    truth: { base: 1500, week: [0.9, 0.9, 0.9, 0.95, 1.0, 1.3, 1.2], season: 'town', noise: 0.11, weather: 1, trendPerYear: 0.04 },
  },
  {
    id: 'emberkiln-hill', name: 'Emberkiln Hill', areaId: 'uplands', aliases: ['emberkiln', 'kiln'],
    staffing: { weekday: 2700, weekend: 3400 }, weeklyTarget: 14500,
    truth: { base: 1900, week: [0.9, 0.95, 0.95, 1.0, 1.1, 1.35, 1.15], season: 'town', noise: 0.09, weather: 1, trendPerYear: 0.06 },
  },
];

/** Planted season shapes (the 15th of Jan ... Dec). Hidden from the engine. */
export const SEASON_SHAPES: Record<SeasonKind, readonly number[]> = {
  seaside: [0.7, 0.72, 0.8, 0.9, 1.02, 1.18, 1.3, 1.3, 1.1, 0.95, 0.8, 0.78],
  town: [0.92, 0.93, 0.97, 1.0, 1.0, 0.98, 0.95, 0.93, 1.0, 1.03, 1.06, 1.12],
  commuter: [1.0, 1.02, 1.03, 1.0, 1.02, 1.0, 0.92, 0.86, 1.02, 1.05, 1.05, 0.95],
};

export interface EventConfig {
  id: string;
  name: string;
  /** An event lifts sales for a day or a weekend; a break is a known quiet period. */
  kind: 'event' | 'break';
  /** Known to the business: when it runs and which shops it is near. */
  dates: string[];
  shopIds: string[];
  /** Hidden truth: how much it really lifts each shop. */
  truthLift: Record<string, number>;
}

function fourthSaturdays(from: string, to: string): string[] {
  return dateRange(from, to).filter((d) => dayOfWeek(d) === 5 && Number(d.slice(8, 10)) >= 22 && Number(d.slice(8, 10)) <= 28);
}

export const EVENTS: EventConfig[] = [
  {
    id: 'lantern-tide',
    name: 'Brisquell Lantern Tide',
    kind: 'event',
    dates: [...dateRange('2025-10-17', '2025-10-19'), ...dateRange('2026-10-16', '2026-10-18')],
    shopIds: ['wickerlamp-pier', 'oarsend-row', 'saltwhorl-yard', 'tollwhistle-quay', 'brassdial-square'],
    truthLift: { 'wickerlamp-pier': 1.45, 'oarsend-row': 1.4, 'saltwhorl-yard': 1.3, 'tollwhistle-quay': 1.2, 'brassdial-square': 1.1 },
  },
  {
    id: 'half-marathon',
    name: 'Brisquell Half Marathon',
    kind: 'event',
    dates: ['2025-10-26', '2026-10-25'],
    shopIds: ['tollwhistle-quay', 'wickerlamp-pier', 'brassdial-square', 'vatterly-arches'],
    truthLift: { 'tollwhistle-quay': 1.55, 'wickerlamp-pier': 1.3, 'brassdial-square': 1.2, 'vatterly-arches': 1.15 },
  },
  {
    id: 'college-open-day',
    name: 'Scholmere College Open Day',
    kind: 'event',
    dates: ['2025-11-07', '2026-03-13', '2026-10-23'],
    shopIds: ['scholmere-green', 'railwhistle-halt'],
    truthLift: { 'scholmere-green': 1.7, 'railwhistle-halt': 1.15 },
  },
  {
    id: 'makers-market',
    name: 'Old Brisquell Makers Market',
    kind: 'event',
    dates: fourthSaturdays('2025-10-14', addDays('2026-10-13', 30)),
    shopIds: ['brassdial-square', 'vatterly-arches', 'shuttleby-lane', 'ledgerhall-row'],
    truthLift: { 'brassdial-square': 1.35, 'vatterly-arches': 1.22, 'shuttleby-lane': 1.1, 'ledgerhall-row': 1.15 },
  },
  {
    // The college's breaks are on its published calendar, so the business knows them
    // ahead, like an event. The campus shop runs far quieter while students are away.
    id: 'college-break',
    name: 'Scholmere College break',
    kind: 'break',
    dates: [
      ...dateRange('2025-12-19', '2026-01-10'),
      ...dateRange('2026-04-03', '2026-04-12'),
      ...dateRange('2026-06-13', '2026-09-06'),
      ...dateRange('2026-12-18', '2027-01-09'),
    ],
    shopIds: ['scholmere-green'],
    truthLift: { 'scholmere-green': 0.4 },
  },
];
