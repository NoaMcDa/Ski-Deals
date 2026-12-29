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

/** What a site quoted, before it became a rounded shekel price per person. */
export interface Quote {
  currency: string; // e.g. "GBP"
  perPerson: number; // one person's price in that currency
  total?: number; // the site's price for everyone sharing (room, apartment, booking or vehicle), when it quotes a total
  sharedBy?: number; // how many people `total` was divided between
}

export interface Part {
  label: PartLabel;
  included: boolean;
  price: number; // shekels per person; 0 when included
  source: string; // the site this part's price comes from; '' when included in the package
  estimate: boolean; // true when no site gave a price and a rule of thumb was used
  title?: string; // what was priced, e.g. "easyJet, direct"
  url?: string; // where to book it
  quote?: Quote; // what the site quoted for this part
  basis?: string; // for an estimate: what the figure is based on
}

/** The lodging or package the deal is built around, as the site listed it. */
export interface DealOffer {
  id: string;
  source: string; // source id, e.g. "clubmed"
  supplierId: string | null; // null for a self-assembled trip
  resortId: string;
  title: string; // hotel or residence name
  lodging: string; // title plus board or type, for cards
  liftM: number | null; // metres to the slopes or the nearest lift, 0 = ski-in, ski-out, null = the site gives no distance
  image?: string; // a photo of the accommodation, from the site
  slopeText?: string; // the site's own words about the way to the slopes, e.g. "Directly by the slopes"
  cancelDays: number | null;
  cancelText: string;
  url: string;
  quote?: Quote; // what the site quoted for the package or lodging
  note?: string;
  /** How the group fits: `checked` is false when the site could not be asked about that many people. */
  room?: { checked: boolean; text: string };
}

/** A stay a site showed to have no room for the group, with the reason in a few words. */
export interface HiddenStay {
  id: string;
  title: string;
  resort: string;
  site: string;
  start: IsoDate;
  end: IsoDate;
  why: string;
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
  /** Stays left out because the site showed there is no room for the group. */
  hidden?: HiddenStay[];
  /** The start dates searched. The browser asks for the deals of one start date at a time. */
  starts: IsoDate[];
  /** Whether ski-in, ski-out deals come first. */
  skiFirst: boolean;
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
  /** Stays are searched and priced for this many: the members who filled in, never fewer than 2. */
  people: number;
  /** The transfer is one vehicle shared by this many (the same people, up to 8). */
  group: number;
  /** When the newest price was fetched. */
  fetchedAt: string | null;
  /** After a round of searches: the start dates whose deals may have changed in it. */
  changed?: IsoDate[];
}

export const bookingsText = (d: Deal) => (d.bookings === 1 ? '1 booking' : `${d.bookings} separate bookings`);
export const isSkiIn = (d: Deal) => d.offer.liftM === 0;
export const addons = (d: Deal) => d.parts.filter((p) => !p.included);

/** An amount in its own currency, e.g. "£1,112" or "€40.50". */
export function money(amount: number, currency: string): string {
  const digits = Number.isInteger(amount) ? 0 : 2;
  if (currency === 'ILS') return '₪' + amount.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount);
}

/**
 * The arithmetic behind a per-person price: what the site quotes, how many share it, and the exchange
 * rate (`rate` is shekels per one unit of the quote's currency).
 */
export function quoteText(q: Quote, rate: number | undefined): string {
  const each = money(q.perPerson, q.currency);
  const sum = q.total && q.sharedBy && q.sharedBy > 1
    ? `${money(q.total, q.currency)} for ${q.sharedBy} people ÷ ${q.sharedBy} = ${each} each`
    : `${each} per person`;
  if (q.currency === 'ILS' || !rate) return sum;
  return `${sum}, at ${money(1, q.currency)} = ₪${rate.toFixed(2)}`;
}

/** The parts inside a package's price, in words: "lodging, lift pass, gear". */
export const includedText = (d: Deal) => d.parts.filter((p) => p.included).map((p) => p.label.toLowerCase()).join(', ');

/** A walk to the slopes in ski boots, carrying skis: about 70 metres a minute. */
const WALK_M_PER_MIN = 70;
export const walkMinutes = (metres: number) => Math.max(1, Math.round(metres / WALK_M_PER_MIN));

/** How close the stay is to the slopes, for a card. `site` is named when it does not publish the distance. */
export function liftText(d: Deal, site?: string | null): string {
  const m = d.offer.liftM;
  if (m === null) {
    if (d.offer.slopeText) return `${site ?? 'The site'} says: “${d.offer.slopeText}”`;
    return site ? `Distance to the slopes is not stated by ${site}` : 'Distance to the slopes not stated';
  }
  if (m === 0) return 'On the slopes: ski-in, ski-out';
  const metres = m >= 1000 ? `${(m / 1000).toLocaleString('en-US')} km` : `${m} m`;
  return `${metres} from the slopes or lift, about ${walkMinutes(m)} min on foot`;
}

/** The airline of a flight part. Flight sources title their offers "<airline>[ / <airline>], <stops>". */
export function airlineOf(p: Part): string {
  if (p.label !== 'Flight' || p.estimate || !p.title) return '';
  return p.title.split(',')[0]!.trim();
}

/** One thing to book for a deal, with where to book it. */
export interface Booking {
  label: PartLabel | 'Package';
  /** What is being booked, e.g. the residence or "LOT, direct out, 1 stop back". */
  what: string;
  /** The site's name as shown to people. */
  site: string;
  /** Shekels per person. */
  price: number;
  /** Where to book it. Absent when no site gave a live price. */
  url?: string;
  /** True when the price is a rule of thumb and `url` (if any) is only a place to look. */
  estimate: boolean;
  /** What the site quoted, for showing how the per-person price was reached. */
  quote?: Quote;
}

/** A file name for a deal's export, e.g. "ski-deal-les-menuires-travelski-2027-02-13.md". */
export function dealFileName(d: Deal): string {
  const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `ski-deal-${slug(d.resort.name)}-${slug(d.name)}-${d.start}.md`;
}

/**
 * One deal as a Markdown document: what it is, the price per person and how it is made up, where
 * to book each part, and the small print. For saving or sending to the group.
 */
export function dealMarkdown(d: Deal, view: { rates: { date: string; perUnit: Record<string, number> }; people: number; group: number }): string {
  const shekels = (n: number) => '₪' + Math.round(n).toLocaleString('en-US');
  const cell = (s: string) => s.replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
  const rate = (q?: Quote) => (q ? quoteText(q, view.rates.perUnit[q.currency]) : '');
  const lines: string[] = [];
  lines.push(`# ${d.offer.title}, ${d.resort.name}`, '');
  lines.push(`**${shekels(d.total)} per person, all in** · ${d.start} to ${d.end} (${d.nights} nights) · ${d.isPackage ? 'Package' : 'Self-assembled'} from ${d.name}`, '');
  if (d.offer.image) lines.push(`![${cell(d.offer.title)}](${d.offer.image})`, '');
  lines.push(`- **Resort:** ${d.resort.name}, ${d.resort.country}`);
  lines.push(`- **Stay:** ${d.offer.lodging}`);
  lines.push(`- **Slopes:** ${liftText(d, d.website)}`);
  lines.push(`- **Priced for:** ${view.people} people sharing; the transfer is split by ${view.group}`);
  if (d.offer.room) lines.push(`- **Room for ${view.people}:** ${d.offer.room.checked ? '' : 'not checked. '}${d.offer.room.text}`);
  if (d.badges.length) lines.push(`- **Marked as:** ${d.badges.join(', ')}`);
  lines.push('', '## Price per person', '', '| Part | Price | From | Notes |', '| --- | ---: | --- | --- |');
  if (d.isPackage) lines.push(`| Package (${includedText(d)}) | ${shekels(d.base)} | ${cell(d.name)} | ${cell(rate(d.offer.quote))} |`);
  for (const p of d.parts) {
    if (p.included) continue;
    const from = p.estimate ? 'Estimate' : cell(p.source);
    const notes = p.estimate ? (p.basis ?? 'Rule of thumb, not a live price') : [p.title, rate(p.quote)].filter(Boolean).join('; ');
    lines.push(`| ${p.label} | ${shekels(p.price)}${p.estimate ? ' est.' : ''} | ${from} | ${cell(notes)} |`);
  }
  lines.push(`| **Total** | **${shekels(d.total)}** | | |`, '');
  lines.push('## Where to book', '');
  bookingList(d).forEach((b, i) => {
    const where = b.url ? `[${b.site || 'link'}](${b.url})` : (b.site || 'at the resort');
    lines.push(`${i + 1}. **${b.label}**: ${b.estimate ? 'no live price yet; look on ' : ''}${where}${b.what && !b.estimate ? ` (${cell(b.what)})` : ''}, ${shekels(b.price)}${b.estimate ? ' est.' : ''} per person`);
  });
  lines.push('', '## Small print', '');
  if (d.offer.cancelText) lines.push(`- ${d.offer.cancelText}`);
  if (d.offer.note) lines.push(`- ${d.offer.note}`);
  lines.push(`- Prices were fetched live from each site and converted to shekels at the rates of ${view.rates.date}. "est." marks a figure that is not a live price. Check each site before booking.`);
  return lines.join('\n') + '\n';
}

/** Where to look for a part when no site gave a live price for it. */
const WHERE_TO_LOOK: Partial<Record<PartLabel, { site: string; url: string }>> = {
  Flight: { site: 'Kiwi.com', url: 'https://www.kiwi.com' },
  Transfer: { site: 'Alps2Alps', url: 'https://www.alps2alps.com' },
  Gear: { site: 'Skiset', url: 'https://www.skiset.com' },
};

/** Where each resort's lift pass is sold, for when no site gave a live price: the resort's or lift company's own page. */
const LIFT_PASS_SHOP: Record<string, { site: string; url: string }> = {
  'val-thorens': { site: 'valthorens.com', url: 'https://ski.valthorens.com/en/find-your-lift-pass' },
  'les-menuires': { site: 'lesmenuires.com', url: 'https://lesmenuires.com/en/ski-passes' },
  'la-plagne': { site: 'skipass-laplagne.com', url: 'https://www.skipass-laplagne.com/en' },
  tignes: { site: 'skipass-tignes.com', url: 'https://www.skipass-tignes.com/en/ski-passes' },
  livigno: { site: 'skipasslivigno.com', url: 'https://www.skipasslivigno.com/en/skipass-shop-online/' },
  cervinia: { site: 'cervinia.it', url: 'https://www.cervinia.it/en/shop-e-promo' },
  'val-gardena': { site: 'valgardena.it', url: 'https://www.valgardena.it/en/winter-holidays-dolomites/ski-passes/' },
  ischgl: { site: 'ischgl.com', url: 'https://www.ischgl.com/en/winter/operating-times-prices' },
  soelden: { site: 'soelden.com', url: 'https://www.soelden.com/ski-pass-prices' },
  'st-anton': { site: 'skiarlberg.at', url: 'https://www.skiarlberg.at/en/st-anton/tickets-season-times/webshop' },
  zermatt: { site: 'matterhornparadise.ch', url: 'https://www.matterhornparadise.ch/en/book/tickets/ski-pass-winter' },
  grandvalira: { site: 'grandvalira.com', url: 'https://www.grandvalira.com/en/ski-pass' },
};

/** Everything a person has to book for this deal, in the order of the trip. Its length is `d.bookings`. */
export function bookingList(d: Deal): Booking[] {
  const out: Booking[] = [];
  if (d.isPackage) {
    out.push({ label: 'Package', what: d.offer.title, site: d.name, price: d.base, url: d.offer.url, estimate: false, ...(d.offer.quote ? { quote: d.offer.quote } : {}) });
  }
  for (const p of d.parts) {
    if (p.included || p.label === 'Food') continue;
    if (p.estimate) {
      const look = p.label === 'Lift pass' ? LIFT_PASS_SHOP[d.resort.id] : WHERE_TO_LOOK[p.label];
      out.push({ label: p.label, what: 'No live price yet', site: look?.site ?? '', price: p.price, estimate: true, ...(look ? { url: look.url } : {}) });
    } else {
      out.push({ label: p.label, what: p.title ?? '', site: p.source, price: p.price, estimate: false, ...(p.url ? { url: p.url } : {}), ...(p.quote ? { quote: p.quote } : {}) });
    }
  }
  return out;
}

export type DealSort = 'recommended' | 'price' | 'lift';

/** Orders deals for the list. `recommended` keeps the server's order (ski-in, ski-out first when the Party asks for it). */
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
  if (flying.length) by(flying, (d) => [d.parts.filter((p) => !p.included).length, d.total]).badges.push('Best value');
  const rest = deals.filter((d) => d.badges.length === 0);
  if (rest.length) by(rest, (d) => [d.bookings, d.offer.liftM ?? 9999, d.total]).badges.push('Most convenient');
}

/**
 * Puts deals in the recommended order (ski-in, ski-out first when the Party prefers it, then by
 * price) and awards the badges across all of them. Used by the server for one list and by the
 * browser after it joins the lists of several start dates.
 */
export function orderDeals(deals: Deal[], skiFirst: boolean): Deal[] {
  const rank = (d: Deal) => (skiFirst && isSkiIn(d) ? 0 : 1);
  deals.sort((a, b) => rank(a) - rank(b) || a.total - b.total || a.start.localeCompare(b.start));
  awardBadges(deals);
  return deals;
}

export function sortDeals(deals: Deal[], sort: DealSort): Deal[] {
  if (sort === 'recommended') return deals;
  // Stays with a distance first, then those the site only describes in words, then the rest.
  const lift = (d: Deal) => d.offer.liftM ?? (d.offer.slopeText ? 100_000 : 200_000);
  return [...deals].sort((a, b) =>
    (sort === 'lift' ? lift(a) - lift(b) : 0) || a.total - b.total || a.start.localeCompare(b.start));
}

/**
 * The most start dates searched for one Party: two weeks of start days. Every start date costs one
 * search on every site for every resort, and the sites refuse a caller that asks too much.
 */
export const MAX_STARTS = 14;

/**
 * Start dates to search: every day the trip can start on (any weekday) that fits everyone who filled
 * in, or every day in the window while nobody has. When no date fits everyone and the admin chose
 * so, only the dates the most members can make. Saturdays come first, because most Alpine
 * lodging changes over on Saturday, so those weeks are searched and shown first.
 */
export function candidateStarts(party: Party, limit = MAX_STARTS): IsoDate[] {
  const starts = party.possibleStartDates();
  if (starts.length === 0 && party.settings.mostPeopleDates) starts.push(...party.bestStartDates().map((o) => o.start));
  if (starts.length === 0) {
    const s = party.settings;
    const last = addDays(s.windowEnd, -s.tripNights);
    for (let d = s.windowStart; d <= last; d = addDays(d, 1)) starts.push(d);
  }
  const notSaturday = (d: IsoDate) => (weekdayMon0(d) === 5 ? 0 : 1);
  return [...starts].sort((a, b) => notSaturday(a) - notSaturday(b) || a.localeCompare(b)).slice(0, limit);
}

/** One place to stay from one site, on every start date it is on sale for. */
export interface Stay {
  key: string;
  /** The stay's best deal by the order the deals came in. */
  best: Deal;
  /** One deal per start date, in date order. */
  options: Deal[];
}

/** The same accommodation, from the same site, covering the same parts of the trip. */
export const stayKey = (d: Deal) => `${d.offer.source}|${d.resort.id}|${d.offer.lodging}|${includedText(d)}`;

/**
 * Groups deals that are the same stay on different dates, so a list shows one card per stay with
 * its dates as choices. Stays keep the order of their best deal in `deals`.
 */
export function groupStays(deals: Deal[]): Stay[] {
  const by = new Map<string, Stay>();
  for (const d of deals) {
    const key = stayKey(d);
    const g = by.get(key);
    if (!g) by.set(key, { key, best: d, options: [d] });
    // Two offers of one stay for the same date: the first (better placed) one stands for both.
    else if (!g.options.some((o) => o.start === d.start)) g.options.push(d);
  }
  for (const g of by.values()) g.options.sort((a, b) => a.start.localeCompare(b.start));
  return [...by.values()];
}

export function inRanges(price: number, ranges: PriceRange[]): boolean {
  return ranges.some((r) => r.minIls <= price && price <= r.maxIls);
}

/**
 * The vote option made from this deal, if there is one. Options added before the nights were part
 * of every deal's id have an id without them, so those are matched by the nights they hold.
 */
export function optionOf(party: Party, d: Pick<Deal, 'id' | 'nights'>): TripOption | undefined {
  const old = party.options.get(d.id.replace(/~\d+n~(?=\d{8}$)/, '~'));
  return party.options.get(d.id) ?? (old?.nights === d.nights ? old : undefined);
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
