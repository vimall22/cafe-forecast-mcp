// Display helpers for the build script. Plain string work, no locale APIs, so the
// words come out the same on every machine.

export const round10 = (x: number) => Math.round(x / 10) * 10;

function group(n: number): string {
  const s = String(Math.abs(Math.round(n)));
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 1085 -> "1,085" */
export function thousands(n: number): string {
  return `${n < 0 ? '-' : ''}${group(n)}`;
}

/** "$12,340" or "-$1,200" */
export function money(n: number, symbol = '$'): string {
  return `${n < 0 ? '-' : ''}${symbol}${group(n)}`;
}

export function moneyRange(low: number, high: number, symbol = '$'): string {
  return `${money(low, symbol)} to ${money(high, symbol)}`;
}

/** A ratio as a signed percent change: 1.25 -> "+25%", 0.92 -> "-8%". */
export function change(ratio: number): string {
  const p = Math.round((ratio - 1) * 100);
  return `${p >= 0 ? '+' : ''}${p}%`;
}

/** 0.0512 -> "5%" */
export function percent(x: number): string {
  return `${Math.round(x * 100)}%`;
}

/** 1.2549 -> "1.25" */
export function factor(x: number): string {
  return (Math.round(x * 100) / 100).toFixed(2);
}

export function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "a, b and c" */
export function list(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
/** Sentence-start number: 3 -> "Three", 14 -> "14". */
export function startNumber(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}
