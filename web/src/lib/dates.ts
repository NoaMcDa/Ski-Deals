/** Calendar dates as ISO strings ("2027-02-08"), handled in UTC so time zones never shift a day. */

export type IsoDate = string;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export function isIsoDate(value: string): boolean {
  if (!ISO.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/**
 * Dates already worked out, both ways. One deals request does thousands of date sums on the same few
 * hundred days, and Cloudflare's free plan stops a request after 10 ms of computing.
 */
const msOf = new Map<IsoDate, number>();
const isoOf = new Map<number, IsoDate>();
/** Dates can come from a request, so the memory is emptied before it grows large. */
const MAX_KNOWN = 5000;

function toMs(d: IsoDate): number {
  let ms = msOf.get(d);
  if (ms === undefined) {
    if (!isIsoDate(d)) throw new RangeError(`Not a date: ${d}`);
    ms = Date.parse(`${d}T00:00:00Z`);
    if (msOf.size >= MAX_KNOWN) msOf.clear();
    msOf.set(d, ms);
  }
  return ms;
}

export function addDays(d: IsoDate, days: number): IsoDate {
  const ms = toMs(d) + days * DAY_MS;
  let iso = isoOf.get(ms);
  if (iso === undefined) {
    iso = new Date(ms).toISOString().slice(0, 10);
    if (isoOf.size >= MAX_KNOWN) isoOf.clear();
    isoOf.set(ms, iso);
  }
  return iso;
}

export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((toMs(to) - toMs(from)) / DAY_MS);
}

/** Every date from start to end, both included. */
export function dateRange(start: IsoDate, end: IsoDate): IsoDate[] {
  const n = daysBetween(start, end);
  return Array.from({ length: Math.max(n + 1, 0) }, (_, i) => addDays(start, i));
}
