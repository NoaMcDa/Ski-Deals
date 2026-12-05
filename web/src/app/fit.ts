/** How well an option or a deal fits the members who filled in, for labels on cards. */
import { addDays, dateRange, isComplete, rangeContains, type Party, type PriceRange } from '../lib';

export interface Fit {
  counted: number; // members who filled in dates and budget
  canGo: number; // of those, free on every day of the trip
  budgetOk: number; // of those, with a picked range that contains the price
}

export function fitFor(party: Party, start: string, nights: number, price: number): Fit {
  const members = [...party.members.values()].filter(isComplete);
  const days = dateRange(start, addDays(start, nights));
  let canGo = 0;
  let budgetOk = 0;
  for (const m of members) {
    const free = party.freeDays(m.id);
    if (days.every((d) => free.has(d))) canGo++;
    const ranges = [...m.priceRangePicks].map((i) => party.settings.priceRanges[i]).filter((r): r is PriceRange => !!r);
    if (ranges.some((r) => rangeContains(r, price))) budgetOk++;
  }
  return { counted: members.length, canGo, budgetOk };
}

/** The span covered by the shared ranges, e.g. ₪6,000–8,000, or null if nothing is shared. */
export function sharedSpan(ranges: PriceRange[]): [number, number] | null {
  if (ranges.length === 0) return null;
  return [Math.min(...ranges.map((r) => r.minIls)), Math.max(...ranges.map((r) => r.maxIls))];
}
