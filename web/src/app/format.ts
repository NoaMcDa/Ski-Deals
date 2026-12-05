/** Display helpers for ISO dates and prices, on top of the shared date functions in lib/dates. */
import { addDays, type IsoDate } from '../lib';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const parts = (d: IsoDate) => {
  const [y = 0, m = 1, day = 1] = d.split('-').map(Number);
  return { y, m, day };
};

/** 0 = Monday ... 6 = Sunday */
export function weekdayMon0(d: IsoDate): number {
  return (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
}

export const dayOfMonth = (d: IsoDate) => parts(d).day;
export const monthKey = (d: IsoDate) => d.slice(0, 7);
export const monthTitle = (d: IsoDate) => `${MONTHS_LONG[parts(d).m - 1]} ${parts(d).y}`;

/** "14 Feb" */
export const short = (d: IsoDate) => `${parts(d).day} ${MONTHS[parts(d).m - 1]}`;
/** "1 Feb 2027" */
export const long = (d: IsoDate) => `${short(d)} ${parts(d).y}`;

/** "14–21 Feb", or "28 Feb – 7 Mar" across months. */
export function span(a: IsoDate, b: IsoDate): string {
  const x = parts(a);
  const y = parts(b);
  if (x.m === y.m && x.y === y.y) return `${x.day}–${y.day} ${MONTHS[y.m - 1]}`;
  return `${short(a)} – ${short(b)}`;
}

/** Group days into runs of consecutive days. */
export function runs(days: Iterable<IsoDate>): [IsoDate, IsoDate][] {
  const out: [IsoDate, IsoDate][] = [];
  for (const d of [...days].sort()) {
    const last = out[out.length - 1];
    if (last && addDays(last[1], 1) === d) last[1] = d;
    else out.push([d, d]);
  }
  return out;
}

/** "7–21 Feb, 24 Feb" */
export function runsText(days: Iterable<IsoDate>): string {
  return runs(days).map(([a, b]) => (a === b ? short(a) : span(a, b))).join(', ');
}

export const ils = (n: number) => '₪' + Math.round(n).toLocaleString('en-US');
export const ilsK = (n: number) => (n % 1000 === 0 ? `${n / 1000}` : (n / 1000).toFixed(1));
