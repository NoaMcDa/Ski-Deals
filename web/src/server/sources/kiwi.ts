/**
 * Kiwi.com: round-trip flights from the departure airport to the resort's airport.
 *
 * Endpoint: the GraphQL API that Kiwi's own search page calls, a plain JSON POST (no cookies, no key):
 *   https://api.skypicker.com/umbrella/v2/graphql?featureName=SearchReturnItinerariesQuery
 * Origin and destination are exact airports ("Station:airport:GVA"), outbound leaves on q.start and the
 * return leaves on q.start + q.nights. Sorted by price on Kiwi's side.
 *
 * Price: `priceEur.amount` is in euros and is the total for all travellers (TLV-GVA LOT: 1 adult 288,
 * 2 adults 573, same flights), so we divide by adults. It covers both directions (each itinerary has an
 * outbound and an inbound part) and Kiwi's fees, with no cabin bag and no hold bag (we ask for 0 bags;
 * only a personal item is included). Many cheap results are Kiwi "self-transfer" trips: separate tickets
 * joined by Kiwi, said in the note. Hidden-city, throwaway and airport-change connections are turned off.
 */
import { addDays } from '../../lib';
import { request } from './http';
import { RESORT_AIRPORT, SourceError, type Source, type SourceOffer, type SearchQuery } from './types';

const ID = 'kiwi';
const ENDPOINT = 'https://api.skypicker.com/umbrella/v2/graphql?featureName=SearchReturnItinerariesQuery';
const MAX_OFFERS = 5;

const SEG =
  'sectorSegments { segment { source { localTime station { code slug } } destination { localTime station { code slug } } carrier { name code } code } }';
const QUERY =
  'query SearchReturnItinerariesQuery($search: SearchReturnInput, $filter: ItinerariesFilterInput, $options: ItinerariesOptionsInput) ' +
  '{ returnItineraries(search: $search, filter: $filter, options: $options) { __typename ... on AppError { error: message } ' +
  '... on Itineraries { itineraries { __typename ... on ItineraryReturn { id priceEur { amount } travelHack { isVirtualInterlining } ' +
  `outbound { ${SEG} } inbound { ${SEG} } } } } } }`;

/** The GraphQL variables for one round trip, as the search page sends them (trimmed). */
export function buildBody(from: string, to: string, out: string, back: string, adults: number) {
  const day = (d: string) => ({ start: `${d}T00:00:00`, end: `${d}T23:59:59` });
  return {
    query: QUERY,
    variables: {
      search: {
        itinerary: {
          source: { ids: [`Station:airport:${from}`] },
          destination: { ids: [`Station:airport:${to}`] },
          outboundDepartureDate: day(out),
          inboundDepartureDate: day(back),
        },
        passengers: {
          adults, children: 0, infants: 0,
          adultsHoldBags: Array(adults).fill(0), adultsHandBags: Array(adults).fill(0),
          childrenHoldBags: [], childrenHandBags: [],
        },
        cabinClass: { cabinClass: 'ECONOMY', applyMixedClasses: false },
      },
      filter: {
        allowDifferentStationConnection: false, enableSelfTransfer: true, enableThrowAwayTicketing: false,
        enableTrueHiddenCity: false, transportTypes: ['FLIGHT'], contentProviders: ['KIWI'], limit: 15,
      },
      options: { sortBy: 'PRICE', currency: 'eur', locale: 'en', partner: 'skypicker', partnerMarket: 'il', storeSearch: false },
    },
  };
}

interface Station { code?: string; slug?: string }
interface Segment {
  source?: { localTime?: string; station?: Station };
  destination?: { localTime?: string; station?: Station };
  carrier?: { name?: string; code?: string };
  code?: string;
}
interface Leg { sectorSegments?: { segment?: Segment }[] }
interface Itinerary {
  __typename?: string;
  priceEur?: { amount?: string };
  travelHack?: { isVirtualInterlining?: boolean };
  outbound?: Leg;
  inbound?: Leg;
}
interface Answer {
  data?: { returnItineraries?: { __typename?: string; error?: string; itineraries?: Itinerary[] } | null } | null;
  errors?: { message?: string }[];
}

const segs = (leg?: Leg): Segment[] => (leg?.sectorSegments ?? []).map((s) => s.segment ?? {});
const flightNo = (s: Segment) => `${s.carrier?.code ?? ''}${s.code ?? ''}`;
const stops = (n: number) => (n <= 1 ? 'direct' : `${n - 1} stop${n > 2 ? 's' : ''}`);
const hhmm = (t?: string) => t?.slice(11, 16) ?? '';

/** Kiwi's own results page for the same search; airport slugs come from the answer. */
export function searchUrl(fromSlug: string, toSlug: string, out: string, back: string, adults: number): string {
  return `https://www.kiwi.com/en/search/results/${fromSlug}/${toSlug}/${out}/${back}/?adults=${adults}&currency=eur`;
}

export function parseOffers(answer: Answer, q: SearchQuery, to: string): SourceOffer[] {
  const res = answer.data?.returnItineraries;
  if (!res) throw new SourceError(ID, answer.errors?.[0]?.message?.slice(0, 120) ?? 'no returnItineraries in the answer');
  if (res.__typename === 'AppError') throw new SourceError(ID, `Kiwi answered an error: ${res.error ?? ''}`.trim());
  if (!Array.isArray(res.itineraries)) throw new SourceError(ID, 'result shape changed');
  const back = addDays(q.start, q.nights);
  const best = new Map<string, SourceOffer>();
  for (const it of res.itineraries) {
    if (it.__typename !== 'ItineraryReturn') continue;
    const out = segs(it.outbound);
    const inb = segs(it.inbound);
    const total = Number(it.priceEur?.amount);
    if (!out.length || !inb.length || !Number.isFinite(total)) throw new SourceError(ID, 'result shape changed');
    const first = out[0]!;
    const arrive = out[out.length - 1]!;
    // Only trips that really leave from q.from and land at the resort's airport.
    if (first.source?.station?.code !== q.from || arrive.destination?.station?.code !== to) continue;
    const ref = `${out.map(flightNo).join('+')}|${inb.map(flightNo).join('+')}`;
    const airlines = [...new Set([...out, ...inb].map((s) => s.carrier?.name).filter((n): n is string => !!n))];
    const selfTransfer = it.travelHack?.isVirtualInterlining === true;
    const offer: SourceOffer = {
      source: ID,
      ref,
      resortId: q.resortId,
      start: q.start,
      nights: q.nights,
      title: `${airlines.join(' / ')}, ${stops(out.length)} out, ${stops(inb.length)} back`,
      includes: ['flight'],
      pricePerPerson: Math.round((total / q.adults) * 100) / 100, partyPrice: total,
      currency: 'EUR',
      url: searchUrl(first.source?.station?.slug ?? q.from.toLowerCase(), arrive.destination?.station?.slug ?? to.toLowerCase(),
        q.start, back, q.adults),
      note:
        `Out ${out.map(flightNo).join(' + ')} at ${hhmm(first.source?.localTime)}, lands ${to} ${arrive.destination?.localTime?.slice(0, 16).replace('T', ' ') ?? ''}; ` +
        `back ${inb.map(flightNo).join(' + ')} at ${hhmm(inb[0]!.source?.localTime)}. No cabin or hold bag in the price.` +
        (selfTransfer ? ' Self-transfer: separate tickets joined by Kiwi.' : ''),
    };
    const prev = best.get(ref);
    if (!prev || offer.pricePerPerson < prev.pricePerPerson) best.set(ref, offer);
  }
  return [...best.values()].sort((a, b) => a.pricePerPerson - b.pricePerPerson).slice(0, MAX_OFFERS);
}

const source: Source = {
  id: ID,
  name: 'Kiwi.com',
  website: 'kiwi.com',
  resorts: Object.keys(RESORT_AIRPORT),
  supplies: ['flight'],
  async search(q, ctx) {
    const to = RESORT_AIRPORT[q.resortId];
    if (!to || to === q.from) return [];
    const back = addDays(q.start, q.nights);
    // A query Kiwi no longer accepts comes back as status 400, which request() turns into a SourceError.
    const res = await request(ctx, ID, ENDPOINT, {
      headers: { origin: 'https://www.kiwi.com', referer: 'https://www.kiwi.com/', accept: 'application/json' },
      body: buildBody(q.from, to, q.start, back, q.adults),
    });
    let answer: Answer;
    try {
      answer = (await res.json()) as Answer;
    } catch {
      throw new SourceError(ID, 'Kiwi did not answer JSON');
    }
    return parseOffers(answer, q, to);
  },
};

export default source;
