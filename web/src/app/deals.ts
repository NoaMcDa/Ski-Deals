/**
 * Sample ski deals for a Party: packages and self-assembled trips, priced per person.
 *
 * There is no live search yet. Each Party gets deals generated from a fixed catalog of
 * sample offers, for the start dates that fit the group, so the deal finder and the vote
 * can be tried end to end. Every price is the full trip per person in shekels: anything a
 * package leaves out (the flight for European suppliers, gear, food) is an estimated add-on.
 */
import { addDays, SUPPLIERS_BY_ID, type IsoDate, type Party, type PriceRange, type TripOption } from '../lib';
import { weekdayMon0 } from './format';
import { resortById, type Resort } from './resorts';

export const PARTS = ['Flight', 'Lodging', 'Transfer', 'Lift pass', 'Gear', 'Food'] as const;
/** Where a self-assembled trip books each part. */
const SELF_SOURCES = ['Google Flights', 'Booking.com', 'Alps2Alps', 'Resort site', 'Skiset', 'Estimate'];
/** Parts whose price grows with the number of nights. */
const PER_NIGHT = new Set(['Lodging', 'Lift pass', 'Gear', 'Food']);

const IN = true; // the part is included in the package price
type PartPrice = typeof IN | number;

export interface Offer {
  id: string;
  supplierId: string | null; // null for a self-assembled trip
  resortId: string;
  lodging: string;
  base7: number; // package price for 7 nights, 0 for self-assembled
  parts7: PartPrice[]; // per part: included, or the price for 7 nights
  liftM: number; // metres to the nearest lift, 0 = ski-in, ski-out
  cancelDays: number | null; // free or partial cancellation until N days before; null = non-refundable
  cancelText: string;
}

const o = (id: string, supplierId: string | null, resortId: string, lodging: string, base7: number, parts7: PartPrice[],
  liftM: number, cancelDays: number | null, cancelText: string): Offer =>
  ({ id, supplierId, resortId, lodging, base7, parts7, liftM, cancelDays, cancelText });

const FREE30 = 'Free cancellation until 30 days before';
const SELF_CANCEL = 'Flight non-refundable, lodging free to cancel';

export const OFFERS: readonly Offer[] = [
  o('skideal-vt', 'skideal', 'val-thorens', 'hotel', 6150, [IN, IN, IN, IN, 600, 950], 300, 21, 'Half refunded until 21 days before'),
  o('skideal-lv', 'skideal', 'livigno', 'hotel', 5400, [IN, IN, IN, IN, 550, 900], 350, 21, 'Half refunded until 21 days before'),
  o('pingwin-lm', 'pingwin', 'les-menuires', 'apartment', 6550, [IN, IN, IN, IN, IN, 900], 150, 30, FREE30),
  o('pingwin-so', 'pingwin', 'soelden', 'apartment', 6900, [IN, IN, IN, IN, 600, 900], 200, 30, FREE30),
  o('issta-ce', 'issta', 'cervinia', 'hotel, half board', 6700, [IN, IN, IN, IN, 650, IN], 250, 30, FREE30),
  o('ophir-sa', 'ophir', 'st-anton', 'hotel, half board', 7900, [IN, IN, IN, IN, 700, IN], 400, 45, 'Free cancellation until 45 days before'),
  o('eshet-ti', 'eshet', 'tignes', 'apartment', 7100, [IN, IN, IN, IN, 600, 950], 100, 30, FREE30),
  o('mona-vg', 'mona', 'val-gardena', 'hotel, half board', 6200, [IN, IN, IN, IN, 550, IN], 500, 30, FREE30),
  o('clubmed-vt', 'clubmed', 'val-thorens', 'all-inclusive', 7200, [IN, IN, IN, IN, 700, IN], 0, 45, 'Free cancellation until 45 days before'),
  o('clubmed-gv', 'clubmed', 'grandvalira', 'all-inclusive', 6300, [IN, IN, IN, IN, 650, IN], 0, 45, 'Free cancellation until 45 days before'),
  o('snowtrex-is', 'snowtrex', 'ischgl', 'apartment', 3450, [1700, IN, 380, IN, 520, 900], 250, 30, FREE30),
  o('snowtrex-lp', 'snowtrex', 'la-plagne', 'apartment', 3100, [1650, IN, 380, IN, 520, 900], 300, 30, FREE30),
  o('sunweb-lv', 'sunweb', 'livigno', 'hotel', 3600, [1650, IN, 420, IN, 480, 900], 200, 30, FREE30),
  o('esquiades-gv', 'esquiades', 'grandvalira', 'apartment', 2400, [1500, IN, 350, IN, 450, 850], 600, 14, 'Free cancellation until 14 days before'),
  o('ucpa-ti', 'ucpa', 'tignes', 'all-inclusive with gear', 4200, [1650, IN, 380, IN, IN, IN], 0, 30, FREE30),
  o('skifrance-vt', 'skifrance', 'val-thorens', 'apartment', 3900, [1650, IN, 380, IN, 520, 900], 0, 30, FREE30),
  o('pv-lm', 'pierrevacances', 'les-menuires', 'apartment', 3300, [1650, IN, 380, IN, 520, 900], 150, 30, FREE30),
  o('self-lp', null, 'la-plagne', 'apartment', 0, [1650, 2100, 380, 1250, 520, 900], 400, null, SELF_CANCEL),
  o('self-is', null, 'ischgl', 'apartment', 0, [1700, 2400, 300, 1350, 520, 950], 500, null, SELF_CANCEL),
  o('self-lv', null, 'livigno', 'apartment', 0, [1550, 1800, 450, 950, 450, 850], 300, null, SELF_CANCEL),
  o('self-ze', null, 'zermatt', 'apartment', 0, [1750, 3200, 400, 1700, 600, 1100], 300, null, SELF_CANCEL),
];

export interface Part {
  label: string;
  included: boolean;
  price: number; // 0 when included
  source: string; // where a self-assembled part is booked
}

export interface Deal {
  id: string;
  offer: Offer;
  resort: Resort;
  start: IsoDate;
  end: IsoDate;
  nights: number;
  base: number;
  parts: Part[];
  total: number;
  isPackage: boolean;
  kind: TripOption['kind'];
  name: string;
  website: string | null;
  bookings: number;
  badges: string[];
}

export const bookingsText = (d: Deal) => (d.bookings === 1 ? '1 booking' : `${d.bookings} separate bookings`);
export const liftText = (d: Deal) => (d.offer.liftM === 0 ? 'Ski-in, ski-out' : `${d.offer.liftM} m to the nearest lift`);
export const isSkiIn = (d: Deal) => d.offer.liftM === 0;
export const addons = (d: Deal) => d.parts.filter((p) => !p.included);

/** A stable price factor between 0.94 and 1.06 for an offer on a given start date. */
function jitter(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return 0.94 + (h % 1201) / 10000;
}

const round50 = (x: number) => Math.round(x / 50) * 50;

export function makeDeal(offer: Offer, start: IsoDate, nights: number): Deal {
  const scale = nights / 7;
  const f = jitter(`${offer.id}:${start}`);
  const isPackage = offer.supplierId !== null;
  const parts: Part[] = PARTS.map((label, i) => {
    const v = offer.parts7[i] ?? IN;
    const source = isPackage ? '' : (SELF_SOURCES[i] ?? '');
    if (v === IN) return { label, included: true, price: 0, source };
    const price = PER_NIGHT.has(label) ? v * scale : v;
    return { label, included: false, price: round50(price * f), source };
  });
  // About a third of a package price is the flight and transfer, which do not depend on nights.
  const base = round50(offer.base7 * (0.35 + 0.65 * scale) * f);
  const supplier = offer.supplierId ? SUPPLIERS_BY_ID.get(offer.supplierId) : undefined;
  return {
    id: `${offer.id}-${start.replaceAll('-', '')}`,
    offer,
    resort: resortById(offer.resortId),
    start,
    end: addDays(start, nights),
    nights,
    base,
    parts,
    total: base + parts.reduce((s, p) => s + p.price, 0),
    isPackage,
    kind: isPackage ? 'package' : 'self-assembled',
    name: supplier ? supplier.name : isPackage ? offer.supplierId! : 'Build it yourself',
    website: supplier ? supplier.website : null,
    // The package itself plus every part booked on its own; food is not a booking.
    bookings: parts.filter((p) => !p.included && p.label !== 'Food').length + (isPackage ? 1 : 0),
    badges: [],
  };
}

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

function awardBadges(deals: Deal[]) {
  deals.forEach((d) => (d.badges = []));
  if (deals.length === 0) return;
  const by = (xs: Deal[], key: (x: Deal) => number[]): Deal =>
    xs.reduce((best, x) => {
      const a = key(x), b = key(best);
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return (a[i] ?? 0) < (b[i] ?? 0) ? x : best;
      return best;
    });
  const cheapest = by(deals, (d) => [d.total]);
  cheapest.badges.push('Cheapest');
  const flying = deals.filter((d) => d.isPackage && d.parts[0]?.included && d !== cheapest);
  if (flying.length) by(flying, (d) => [addons(d).length, d.total]).badges.push('Best value');
  const rest = deals.filter((d) => d.badges.length === 0);
  if (rest.length) by(rest, (d) => [d.bookings, d.offer.liftM, d.total]).badges.push('Most convenient');
}

/** Every sample deal that matches the Party's suppliers, countries and dates, cheapest first. */
export function dealsForParty(party: Party, starts?: IsoDate[]): Deal[] {
  const s = party.settings;
  const out: Deal[] = [];
  for (const st of starts ?? candidateStarts(party)) {
    for (const offer of OFFERS) {
      if (offer.supplierId === null ? !s.includeSelfAssembled : !s.packageSuppliers.includes(offer.supplierId)) continue;
      const countries = s.destinationCountries;
      if (countries.length && !countries.includes(resortById(offer.resortId).country)) continue;
      out.push(makeDeal(offer, st, s.tripNights));
    }
  }
  // With the ski-in, ski-out preference on (the default), those deals come first.
  const skiFirst = s.skiInSkiOut !== false;
  const rank = (d: Deal) => (skiFirst && isSkiIn(d) ? 0 : 1);
  out.sort((a, b) => rank(a) - rank(b) || a.total - b.total || a.start.localeCompare(b.start));
  awardBadges(out);
  return out;
}

export function findDeal(party: Party, dealId: string): Deal | null {
  const m = /^(.*)-(\d{4})(\d{2})(\d{2})$/.exec(dealId);
  if (!m) return null;
  const offer = OFFERS.find((x) => x.id === m[1]);
  if (!m[2] || !m[3] || !m[4]) return null;
  if (!offer) return null;
  return makeDeal(offer, `${m[2]}-${m[3]}-${m[4]}`, party.settings.tripNights);
}

export function inRanges(price: number, ranges: PriceRange[]): boolean {
  return ranges.some((r) => r.minIls <= price && price <= r.maxIls);
}

export function toOption(d: Deal): TripOption {
  return {
    id: d.id,
    title: `${d.name} · ${d.resort.name}`,
    resort: d.resort.name,
    country: d.resort.country,
    start: d.start,
    nights: d.nights,
    pricePerPersonIls: d.total,
    kind: d.kind,
    ...(d.offer.supplierId ? { supplierId: d.offer.supplierId } : {}),
  };
}
