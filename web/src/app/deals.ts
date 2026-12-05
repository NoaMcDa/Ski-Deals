/**
 * Deals for a Party: packages and self-assembled trips, priced per person.
 *
 * Deals are built on the server (server/assemble.ts) from prices fetched live from travel
 * sites (server/sources) and arrive here as plain JSON. Every price is the full trip per
 * person in shekels: anything a package leaves out is added from another live source, or
 * from an estimate when no source covers it, and marked as such.
 */
import { addDays, type IsoDate, type Party, type PriceRange, type TripOption } from '../lib';
import { weekdayMon0 } from './format';
import type { Resort } from './resorts';

export const PARTS = ['Flight', 'Lodging', 'Transfer', 'Lift pass', 'Gear', 'Food'] as const;
export type PartLabel = (typeof PARTS)[number];

export interface Part {
  label: PartLabel;
  included: boolean;
  price: number; // shekels per person; 0 when included
  source: string; // the site this part's price comes from; '' when included in the package
  estimate: boolean; // true when no site gave a price and a rule of thumb was used
  title?: string; // what was priced, e.g. "easyJet, direct"
  url?: string; // where to book it
}

/** The lodging or package the deal is built around, as the site listed it. */
export interface DealOffer {
  id: string;
  source: string; // source id, e.g. "clubmed"
  supplierId: string | null; // null for a self-assembled trip
  resortId: string;
  title: string; // hotel or residence name
  lodging: string; // title plus board or type, for cards
  liftM: number | null; // metres to the nearest lift, 0 = ski-in, ski-out, null = the site does not say
  cancelDays: number | null;
  cancelText: string;
  url: string;
  note?: string;
}

export interface Deal {
  id: string;
  offer: DealOffer;
  resort: Resort;
  start: IsoDate;
  end: IsoDate;
  nights: number;
  base: number; // package price per person in shekels; 0 for self-assembled
  parts: Part[];
  total: number;
  isPackage: boolean;
  kind: TripOption['kind'];
  name: string;
  website: string | null;
  bookings: number;
  badges: string[];
}

/** What the server answers for a Party's deals, with how far the search has got. */
export interface DealsView {
  deals: Deal[];
  /** Searches (one site, one resort, one week) needed for this Party. */
  /** `deferred` searches wait for a rate-limited site's next turn; they do not hold up the search. */
  jobs: { total: number; done: number; failed: number; pending: number; deferred: number };
  sources: {
    id: string; name: string; done: number; failed: number; pending: number; deferred: number; offers: number;
    lastError: string | null;
    /** Set while a rate-limited site is paused after a refusal. */
    pausedUntil: string | null;
  }[];
  /** Shekels per unit of each currency, and the day they are from. */
  rates: { date: string; perUnit: Record<string, number>; fallback: boolean };
  /** Prices are per person for this many sharing. */
  people: number;
  /** The transfer is one vehicle shared by this many (the Party's members, 2 to 8). */
  group: number;
  /** When the newest price was fetched. */
  fetchedAt: string | null;
}

export const bookingsText = (d: Deal) => (d.bookings === 1 ? '1 booking' : `${d.bookings} separate bookings`);
export const liftText = (d: Deal) =>
  d.offer.liftM === null ? 'Distance to the lift not stated' : d.offer.liftM === 0 ? 'Ski-in, ski-out' : `${d.offer.liftM} m to the nearest lift`;
export const isSkiIn = (d: Deal) => d.offer.liftM === 0;
export const addons = (d: Deal) => d.parts.filter((p) => !p.included);

/** Start dates to search: the ones that fit everyone, else Saturdays that fit the window. */
export function candidateStarts(party: Party, limit = 3): IsoDate[] {
  let starts = party.possibleStartDates();
  if (starts.length === 0) {
    const s = party.settings;
    const last = addDays(s.windowEnd, -s.tripNights);
    for (let d = s.windowStart; d <= last; d = addDays(d, 1)) starts.push(d);
  }
  // Prefer Saturday departures, the usual changeover day.
  const sat = starts.filter((d) => weekdayMon0(d) === 5);
  starts = sat.length ? sat : starts;
  return starts.slice(0, limit);
}

export function inRanges(price: number, ranges: PriceRange[]): boolean {
  return ranges.some((r) => r.minIls <= price && price <= r.maxIls);
}

export function toOption(d: Deal): TripOption {
  return {
    id: d.id,
    title: `${d.name} · ${d.offer.title}`,
    resort: d.resort.name,
    country: d.resort.country,
    start: d.start,
    nights: d.nights,
    pricePerPersonIls: d.total,
    kind: d.kind,
    ...(d.offer.supplierId ? { supplierId: d.offer.supplierId } : {}),
  };
}
