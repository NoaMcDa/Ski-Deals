/**
 * The contract every deal source follows. A source asks one outside site for prices for one
 * resort and one week, and returns them in this common shape. Sources only use `fetch`, so
 * they run on Cloudflare (Pages Functions) as well as in tests.
 */
import type { IsoDate } from '../../lib';

export type Currency = 'ILS' | 'EUR' | 'GBP' | 'USD' | 'CHF';

/** The six parts of a trip's price. */
export type PartKey = 'flight' | 'lodging' | 'transfer' | 'liftPass' | 'gear' | 'food';
export const PART_KEYS: readonly PartKey[] = ['flight', 'lodging', 'transfer', 'liftPass', 'gear', 'food'];

export interface SearchQuery {
  /** A resort id from app/resorts.ts, e.g. "val-thorens". */
  resortId: string;
  /** First night. */
  start: IsoDate;
  nights: number;
  /** People sharing; prices come back per person for this many. */
  adults: number;
  /** Departure airport, IATA code, e.g. "TLV". */
  from: string;
}

/**
 * The cheapest `max` offers of each start day, cheapest first. For a site that also answers with
 * neighbouring days: one cut over all of them could drop every stay on the day that was asked for.
 */
export function cheapestPerDay(offers: SourceOffer[], max = 12): SourceOffer[] {
  const taken = new Map<IsoDate, number>();
  return [...offers].sort((a, b) => a.pricePerPerson - b.pricePerPerson).filter((o) => {
    const n = (taken.get(o.start) ?? 0) + 1;
    taken.set(o.start, n);
    return n <= max;
  });
}

/** A photo address worth keeping: https only, of a sane length. */
export const photo = (url: string | null | undefined): { image?: string } =>
  (url && /^https:\/\/[^\s"'<>]{8,400}$/.test(url.trim()) ? { image: url.trim() } : {});

/**
 * Whether a site's words put the stay on the slopes themselves, which is ski-in, ski-out:
 * "On the slopes", "Directly on the piste", "Ski-in/ski-out". Being by or next to the slopes
 * ("Directly by the slopes") does not count: how far that is depends on the place, so only a
 * stated distance says. Words about time or a walk ("on the slopes in no time") do not count either.
 */
export function saysOnSlopes(text: string | null | undefined): boolean {
  const t = text ?? '';
  if (/ski[- ]?in\b.{0,3}ski[- ]?out/i.test(t)) return true;
  if (/\b(no time|close|near|walk|minutes?|short|around)\b/i.test(t)) return false;
  return /\b(?:on|onto)\s+(?:the\s+)?(?:[\w'’-]+\s+){0,4}?(?:ski\s+)?(?:slopes?|pistes?)\b/i.test(t);
}

export interface SourceOffer {
  /** The source's id. */
  source: string;
  /** Unique within the source for this query, stable across runs (e.g. the site's product code). */
  ref: string;
  resortId: string;
  /** The dates this price is really for. May differ from the query if the site only sells other changeover days. */
  start: IsoDate;
  nights: number;
  /** Hotel, residence, airline or product name as the site shows it. */
  title: string;
  /** Short lodging description for the card, e.g. "apartment", "hotel, half board". Lodging offers only. */
  lodging?: string;
  /** Which parts of the trip this price covers. A flight source returns ['flight']; a package may return several. */
  includes: PartKey[];
  /** Price for ONE person for the whole stay, in `currency`. Divide party totals by `adults`. */
  pricePerPerson: number;
  /**
   * The price the site quotes for everyone sharing (the whole room, apartment, booking or vehicle), in
   * `currency`, when `pricePerPerson` is that total divided by `adults`. Leave out when the site quotes per person.
   */
  partyPrice?: number;
  currency: Currency;
  /** A link a person can open to see or book this offer. */
  url: string;
  /** Metres to the slopes or the nearest lift; 0 means ski-in, ski-out. Leave out when the site does not say. */
  liftM?: number;
  /** The site's own words about the way to the slopes, e.g. "Directly by the slopes", when it gives no clear distance. */
  slopeText?: string;
  /** A photo of the accommodation from the site's own answer (an https address), when it gives one. */
  image?: string;
  /** Cancellation terms in a few words, when the site states them. */
  cancelText?: string;
  /** Anything a reader must know about this price, e.g. "from price for the season". */
  note?: string;
  /**
   * How the people of the search (`adults`) fit in this stay. `checked` is true when the site itself
   * answered for that many people (it priced the unit or rooms for them, or counted the places left),
   * and false when the site cannot be asked, so a reader knows to check before booking.
   */
  room?: RoomFit;
  /**
   * Set when the site shows there is no room for the people of the search: why, in a few words
   * ("Apartment sleeps 4"). Such an offer is never a deal; it is listed among the hidden stays.
   */
  noRoom?: string;
}

export interface RoomFit {
  checked: boolean;
  /** The rest of a sentence that starts "Room for all 5:" or "Room for 5 not checked." */
  text: string;
}

export interface SourceContext {
  /** Use this instead of the global fetch, so tests can replay recorded responses. */
  fetch: typeof fetch;
}

export interface Source {
  id: string;
  /** Site name as shown to people. */
  name: string;
  /** Home page, without protocol, e.g. "clubmed.co.il". */
  website: string;
  /** Resort ids this source can search. `search` returns [] for anything else. */
  resorts: readonly string[];
  /** Every part any of this source's offers can include. */
  supplies: readonly PartKey[];
  /** The app's package supplier id (lib/suppliers.ts) when this source sells packages; absent for single parts. */
  supplierId?: string;
  /**
   * For a site that punishes frequent automated requests (it may flag the whole network
   * address). The server then asks it rarely, never retries, and stops for a long time after
   * any refusal. Sources without limits are asked whenever an answer is missing or stale.
   */
  limits?: SourceLimits;
  /**
   * For a site that only shows prices to a real browser. The server never calls `search` for
   * such a source. A collector outside Cloudflare asks the server for the next search, opens
   * the page in a browser, and posts back what it read.
   */
  browser?: BrowserSearch;
  /**
   * For a site that refuses Cloudflare's servers outright but answers an ordinary computer.
   * The server never calls `search` for such a source. A collector outside Cloudflare
   * (web/scripts/collect-offsite.ts) runs `search` itself and posts the offers.
   */
  offsite?: true;
  /**
   * Runs one search. Returns [] when the site has nothing for these dates.
   * Throws SourceError when the site refuses, changes shape, or times out.
   */
  search(q: SearchQuery, ctx: SourceContext): Promise<SourceOffer[]>;
}

export interface BrowserSearch {
  /** The page to open. */
  url(q: SearchQuery): string;
  /** JavaScript evaluated in the page; must return an array of strings (one per result row). */
  rowsScript: string;
  /** The page has finished when its text contains any of these. */
  readyText: readonly string[];
  /** The site is showing a robot check when its text contains any of these. */
  blockedText: readonly string[];
  /** Turns the strings the collector read into offers. */
  parse(rows: string[], q: SearchQuery): SourceOffer[];
}

export interface SourceLimits {
  /** Shortest time between two requests to the site, across all Parties. */
  minGapMs: number;
  /** Most requests in one calendar day (UTC). */
  perDay: number;
  /** How long a good answer is reused; longer than the default, to ask less often. */
  freshMs: number;
  /** How long to stop after the 1st, 2nd, 3rd... refusal in a row; the last value repeats. */
  cooldownMs: readonly number[];
}

export class SourceError extends Error {
  constructor(public source: string, message: string) {
    super(`${source}: ${message}`);
  }
}

/** The airport each resort's transfers leave from (IATA code). */
export const RESORT_AIRPORT: Record<string, string> = {
  'val-thorens': 'GVA', 'les-menuires': 'GVA', 'la-plagne': 'GVA', tignes: 'GVA', zermatt: 'GVA',
  livigno: 'BGY', cervinia: 'TRN', 'val-gardena': 'VRN',
  ischgl: 'INN', soelden: 'INN', 'st-anton': 'INN', grandvalira: 'BCN',
};
