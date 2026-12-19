// The shape of data/snapshot.json. The build script writes it; the server only
// reads it. Every number comes with the words the answers print for it, so the
// server never formats or computes a figure itself.

/** A forecast figure: the most likely value and its likely range (80% band). */
export interface Figure {
  p10: number;
  p50: number;
  p90: number;
  /** "$3,850" */
  mostLikely: string;
  /** "$3,210 to $4,460" */
  likelyRange: string;
}

export interface DayEvent {
  id: string;
  name: string;
  /** The learned lift for this shop, "+25%" (shop scopes only). */
  liftLabel?: string;
}

export interface ForecastDay extends Figure {
  date: string;
  /** "Sat 17 Oct" */
  label: string;
  /** "Saturday" */
  weekday: string;
  weekend: boolean;
  open: boolean;
  events: DayEvent[];
  /** How the most likely figure was built, in one line. */
  why: string;
  /** Shop scopes only: the engine's parts for this day. */
  parts?: { usualDay: number; weekdayIndex: number; seasonChange: number; eventLift: number };
  /** Shop scopes only: the staffing line that day and whether the forecast goes above it. */
  staffing?: { line: number; lineLabel: string; label: string; status: 'tight' | 'could_run_tight' | 'ok' | 'closed' };
}

export interface RecentDay {
  date: string;
  label: string;
  open: boolean;
  actual: number;
  actualLabel: string;
}

export interface Total extends Figure {
  from: string;
  to: string;
  /** "Wed 14 Oct to Tue 20 Oct" */
  label: string;
}

export interface Backtest {
  /** Typical daily error (total absolute error over total sales). */
  typicalError: number;
  typicalErrorLabel: string;
  /** 10th and 90th percentiles of actual / forecast for single days. */
  low: number;
  high: number;
  samples: number;
  /** 5, 7 and 14-day totals have their own bands from the same backtest. */
  totals: Record<'5' | '7' | '14', { low: number; high: number; samples: number }>;
}

export interface ShopModel {
  usualDay: number;
  usualDayLabel: string;
  window: { from: string; to: string; label: string; days: number };
  weekday: { day: string; index: number; label: string }[];
  closedDays: string[];
  /** Season values Jan..Dec relative to the shop's yearly average. */
  season: number[];
  lifts: { eventId: string; name: string; kind: 'event' | 'break'; lift: number | null; liftLabel: string; pastDays: number }[];
  staffing: { weekday: number; weekend: number; weekdayLabel: string; weekendLabel: string };
}

export interface Scope {
  id: string;
  kind: 'chain' | 'area' | 'shop';
  name: string;
  areaId?: string;
  shopIds: string[];
  days: ForecastDay[];
  next7: Total;
  next14: Total;
  last7: { from: string; to: string; label: string; actual: number; actualLabel: string };
  /** Next 7 days most likely against the last 7 days actual: "+6%". */
  changeVsLast7: string;
  recent: RecentDay[];
  busiest: { date: string; label: string; mostLikely: string };
  backtest: Backtest;
  /** "Most likely x 0.84 to x 1.16, from an 84-morning backtest (1,085 days)." */
  rangeRule: string;
  model?: ShopModel;
}

export type Verdict = 'ahead' | 'on_track' | 'at_risk' | 'behind';

export interface WeekScope {
  scopeId: string;
  kind: Scope['kind'];
  name: string;
  soldSoFar: number;
  soldSoFarLabel: string;
  restMostLikely: number;
  restMostLikelyLabel: string;
  landing: Figure;
  target: number;
  targetLabel: string;
  gap: number;
  /** "$420 above the target" or "$730 short of the target" */
  gapLabel: string;
  verdict: Verdict;
  verdictLabel: string;
  /** The verdict in one sentence, printed as it is. */
  line: string;
}

export interface Week {
  from: string;
  to: string;
  label: string;
  soldDays: string;
  restDays: string;
  scopes: Record<string, WeekScope>;
}

export interface Alert {
  id: string;
  kind: 'run_tight' | 'behind_target';
  severity: 'high' | 'medium';
  shopId: string;
  shopName: string;
  areaId: string;
  date: string | null;
  dateLabel: string | null;
  title: string;
  reason: string;
  step: string;
}

export interface EventAhead {
  id: string;
  name: string;
  kind: 'event' | 'break';
  dates: string[];
  dateLabel: string;
  shops: { shopId: string; shopName: string; lift: number | null; liftLabel: string; pastDays: number }[];
}

export interface Snapshot {
  meta: {
    chain: string;
    region: string;
    currency: string;
    currencySymbol: string;
    asOf: { date: string; time: string; label: string };
    history: { from: string; to: string; label: string; days: number };
    forecast: { from: string; to: string; label: string; days: number };
    forecastVersion: string;
    dataNotice: string;
    generatedBy: string;
    method: Record<'usualDay' | 'weekday' | 'season' | 'events' | 'range' | 'staffing' | 'target', string>;
  };
  areas: { id: string; name: string; aliases: string[]; shopIds: string[] }[];
  shops: { id: string; name: string; areaId: string; areaName: string; aliases: string[] }[];
  /** Scope ids in display order: the chain, the areas, then the shops. */
  order: string[];
  scopes: Record<string, Scope>;
  week: Week;
  alerts: Alert[];
  events: EventAhead[];
  overview: {
    headline: string;
    alertsLine: string;
    shopsLine: string;
    eventsLine: string;
    accuracyLine: string;
  };
}
