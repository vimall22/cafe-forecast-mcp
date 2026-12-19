// Date helpers on plain ISO dates ("2026-10-14"), all in UTC so the output never
// depends on the machine's time zone or locale.

const DAY_MS = 86_400_000;

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

function parts(iso: string): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new Error(`Not an ISO date: ${iso}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Whole days since 1970-01-01. */
export function toDays(iso: string): number {
  const [y, m, d] = parts(iso);
  return Date.UTC(y, m - 1, d) / DAY_MS;
}

export function fromDays(days: number): string {
  return new Date(days * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(iso: string, n: number): string {
  return fromDays(toDays(iso) + n);
}

/** Monday = 0 ... Sunday = 6. */
export function dayOfWeek(iso: string): number {
  return (new Date(toDays(iso) * DAY_MS).getUTCDay() + 6) % 7;
}

export function isWeekend(iso: string): boolean {
  return dayOfWeek(iso) >= 5;
}

/** Inclusive list of dates. */
export function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = toDays(from), end = toDays(to); d <= end; d++) out.push(fromDays(d));
  return out;
}

export function monthIndex(iso: string): number {
  return parts(iso)[1] - 1;
}

/** "Sat 17 Oct" */
export function shortLabel(iso: string): string {
  const [, m, d] = parts(iso);
  return `${WEEKDAYS[dayOfWeek(iso)]} ${d} ${MONTHS[m - 1]}`;
}

/** "Saturday 17 October 2026" */
export function longLabel(iso: string): string {
  const [y, m, d] = parts(iso);
  return `${WEEKDAY_NAMES[dayOfWeek(iso)]} ${d} ${MONTH_NAMES[m - 1]} ${y}`;
}

/** "17 Oct 2026" */
export function dateLabel(iso: string): string {
  const [y, m, d] = parts(iso);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/**
 * A smooth yearly curve from 12 monthly values, each pinned to the 15th of its
 * month and joined by straight lines. Used for the generator's planted seasons
 * and for the engine's learned season, so both read the same way.
 */
export function interpolateMonthly(anchors: readonly number[], iso: string): number {
  if (anchors.length !== 12) throw new Error('Need 12 monthly values');
  const [y, m, d] = parts(iso);
  const month = m - 1;
  const here = Date.UTC(y, month, 15) / DAY_MS;
  const day = toDays(iso);
  let fromMonth: number, fromDay: number, toMonth: number, toDay: number;
  if (d >= 15) {
    fromMonth = month; fromDay = here;
    toMonth = (month + 1) % 12; toDay = Date.UTC(y, month + 1, 15) / DAY_MS;
  } else {
    fromMonth = (month + 11) % 12; fromDay = Date.UTC(y, month - 1, 15) / DAY_MS;
    toMonth = month; toDay = here;
  }
  const t = (day - fromDay) / (toDay - fromDay);
  return anchors[fromMonth]! + (anchors[toMonth]! - anchors[fromMonth]!) * t;
}
