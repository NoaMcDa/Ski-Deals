/**
 * Google Flights: round-trip flights from the departure airport to the resort's airport.
 *
 * Endpoint: the page's own RPC, a plain form POST (no cookies, no token) to
 *   https://www.google.com/_/FlightsFrontendUi/data/travel.frontend.flights.FlightsFrontendService/GetShoppingResults?hl=en&curr=EUR
 * with one field, f.req: a positional, protobuf-style JSON array (see buildFreq). The answer starts
 * with ")]}'"; the payload is the third item of the ["wrb.fr", null, "<json>"] entry.
 *
 * Price: `curr=EUR` forces euros (checked: the per-result token carries the currency code, which we
 * verify). Google's number is the total for all travellers (1 adult LOT 281 EUR, 2 adults 562 EUR, same
 * flight), so we divide by adults. Each result is an outbound option with a "round trip from" price:
 * the return flight is picked later on Google, but the price covers both ways (the same LOT outbound
 * costs 156 EUR one way and 281 EUR round trip).
 */
import { addDays } from '../../lib';
import { request } from './http';
import { RESORT_AIRPORT, SourceError, type Source, type SourceOffer, type SearchQuery } from './types';

const ID = 'google-flights';
const CURRENCY = 'EUR';
const ENDPOINT =
  'https://www.google.com/_/FlightsFrontendUi/data/travel.frontend.flights.FlightsFrontendService/GetShoppingResults';
const MAX_OFFERS = 5;
const TRANSIENT = 'Google answered an error';

/** One leg: [[[origin, 0]]], [[[destination, 0]]] (0 = IATA airport), date at index 6; the rest as the browser sends it. */
function leg(from: string, to: string, date: string): unknown[] {
  return [[[[from, 0]]], [[[to, 0]]], null, 0, null, null, date, null, null, null, null, null, null, null, 3];
}

/**
 * The f.req form value for a round trip. inner[1][2] = 1 is round trip, inner[1][5] = 1 economy,
 * inner[1][6] = [adults, children, infants on lap, infants in seat], inner[1][13] = the two legs.
 * The inner array is JSON inside a JSON string.
 */
export function buildFreq(from: string, to: string, out: string, back: string, adults: number): string {
  const inner = [
    null,
    [null, null, 1, null, [], 1, [adults, 0, 0, 0], null, null, null, null, null, null,
      [leg(from, to, out), leg(to, from, back)], null, null, null, 1],
    0, 0, 0, 1,
  ];
  return JSON.stringify([null, JSON.stringify(inner)]);
}

/** A link that opens the same search on Google Flights (the page's own `tfs` protobuf, base64url). */
export function searchUrl(from: string, to: string, out: string, back: string, adults: number): string {
  const enc = new TextEncoder();
  const varint = (n: number): number[] => {
    const b: number[] = [];
    while (n > 0x7f) { b.push((n & 0x7f) | 0x80); n >>>= 7; }
    b.push(n);
    return b;
  };
  const bytes = (num: number, data: number[]) => [...varint((num << 3) | 2), ...varint(data.length), ...data];
  const int = (num: number, v: number) => [...varint(num << 3), ...varint(v)];
  const str = (num: number, s: string) => bytes(num, [...enc.encode(s)]);
  const flight = (date: string, a: string, b: string) => bytes(3, [...str(2, date), ...bytes(13, str(2, a)), ...bytes(14, str(2, b))]);
  const msg = [
    ...flight(out, from, to), ...flight(back, to, from),
    ...Array.from({ length: adults }, () => int(8, 1)).flat(), // one entry per adult
    ...int(9, 1), // economy
    ...int(19, 1), // round trip
  ];
  const tfs = btoa(String.fromCharCode(...msg)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `https://www.google.com/travel/flights/search?tfs=${tfs}&hl=en&curr=${CURRENCY}`;
}

const arr = (x: unknown): unknown[] | undefined => (Array.isArray(x) ? x : undefined);

/** Finds the wrb.fr payload and parses it; throws when the answer is an error or unreadable. */
function payload(text: string): unknown[] {
  const body = text.replace(/^\)\]\}'\s*/, '');
  for (const line of body.split('\n')) {
    if (!line.trim().startsWith('[')) continue;
    let outer: unknown;
    try { outer = JSON.parse(line); } catch { continue; }
    for (const entry of arr(outer) ?? []) {
      const e = arr(entry);
      if (!e || e[0] !== 'wrb.fr') continue;
      if (typeof e[2] !== 'string') {
        const code = arr(e[5])?.[0];
        throw new SourceError(ID, `${TRANSIENT}${code !== undefined ? ` (${String(code)})` : ''}`);
      }
      try {
        const inner = JSON.parse(e[2]) as unknown;
        if (Array.isArray(inner)) return inner;
      } catch { /* fall through */ }
      throw new SourceError(ID, 'unreadable payload');
    }
  }
  throw new SourceError(ID, 'no wrb.fr payload in the answer');
}

/** Turns the payload into offers. inner[2][0] are the "best" results, inner[3][0] the others. */
export function parseOffers(text: string, q: SearchQuery, url: string): SourceOffer[] {
  const inner = payload(text);
  const items = [...(arr(arr(inner[2])?.[0]) ?? []), ...(arr(arr(inner[3])?.[0]) ?? [])];
  const best = new Map<string, SourceOffer>();
  for (const raw of items) {
    const item = arr(raw);
    const info = arr(item?.[0]);
    const priceBox = arr(arr(item?.[1])?.[0]);
    const legs = arr(info?.[2]);
    const airlines = arr(info?.[1])?.filter((a): a is string => typeof a === 'string') ?? [];
    const total = priceBox?.[priceBox.length - 1];
    const token = arr(item?.[1])?.[1];
    if (!info || !legs?.length || !airlines.length) throw new SourceError(ID, 'result shape changed');
    if (typeof total !== 'number') continue; // no price shown for this option
    if (typeof token === 'string' && !decodes(token).includes(CURRENCY)) throw new SourceError(ID, 'price is not in EUR');
    const flights = legs.map((l) => arr(arr(l)?.[22])).map((f) => `${String(f?.[0] ?? '')}${String(f?.[1] ?? '')}`);
    const stops = legs.length - 1;
    const ref = flights.join('|');
    const dep = arr(info[5]);
    const time = dep ? `${String(dep[0] ?? 0).padStart(2, '0')}:${String(dep[1] ?? 0).padStart(2, '0')}` : '';
    const offer: SourceOffer = {
      source: ID,
      ref,
      resortId: q.resortId,
      start: q.start,
      nights: q.nights,
      title: `${[...new Set(airlines)].join(' / ')}, ${stops === 0 ? 'direct' : `${stops} stop${stops > 1 ? 's' : ''}`}`,
      includes: ['flight'],
      pricePerPerson: Math.round((total / q.adults) * 100) / 100,
      currency: CURRENCY,
      url,
      note: `Round-trip price shown with the outbound flight ${flights.join(' + ')}${time ? ` at ${time}` : ''}; the return flight is chosen on Google.`,
    };
    const prev = best.get(ref);
    if (!prev || offer.pricePerPerson < prev.pricePerPerson) best.set(ref, offer);
  }
  return [...best.values()].sort((a, b) => a.pricePerPerson - b.pricePerPerson).slice(0, MAX_OFFERS);
}

function decodes(token: string): string {
  try { return atob(token.replace(/-/g, '+').replace(/_/g, '/')); } catch { return ''; }
}

const source: Source = {
  id: ID,
  name: 'Google Flights',
  website: 'google.com/travel/flights',
  resorts: Object.keys(RESORT_AIRPORT),
  supplies: ['flight'],
  // About 20 requests within a few minutes got a home network flagged as "unusual traffic" for
  // hours, which also blocked ordinary browser use of Google Flights there. So: one request every
  // 5 minutes at most, 12 a day, answers kept for 2 days, and a long stop after any refusal.
  limits: { minGapMs: 5 * 60_000, perDay: 12, freshMs: 48 * 3600_000, cooldownMs: [24 * 3600_000, 72 * 3600_000, 7 * 24 * 3600_000] },
  async search(q, ctx) {
    const to = RESORT_AIRPORT[q.resortId];
    if (!to || to === q.from) return [];
    const back = addDays(q.start, q.nights);
    const url = searchUrl(q.from, to, q.start, back, q.adults);
    // One request and no retry: a bare error code ([13] or [9]) is how Google starts refusing, and
    // asking again only makes the refusal last longer. The server backs off (see `limits`).
    const res = await request(ctx, ID, `${ENDPOINT}?hl=en&curr=${CURRENCY}`, {
      headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' },
      body: new URLSearchParams({ 'f.req': buildFreq(q.from, to, q.start, back, q.adults) }),
    });
    return parseOffers(await res.text(), q, url);
  },
};

export default source;
