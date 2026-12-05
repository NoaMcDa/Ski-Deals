/** Calendar dates as ISO strings ("2027-02-08"), handled in UTC so time zones never shift a day. */

export type IsoDate = string;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export function isIsoDate(value: string): boolean {
  if (!ISO.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function toMs(d: IsoDate): number {
  if (!isIsoDate(d)) throw new RangeError(`Not a date: ${d}`);
  return Date.parse(`${d}T00:00:00Z`);
}

export function addDays(d: IsoDate, days: number): IsoDate {
  return new Date(toMs(d) + days * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((toMs(to) - toMs(from)) / DAY_MS);
}

/** Every date from start to end, both included. */
export function dateRange(start: IsoDate, end: IsoDate): IsoDate[] {
  const n = daysBetween(start, end);
  return Array.from({ length: Math.max(n + 1, 0) }, (_, i) => addDays(start, i));
}
