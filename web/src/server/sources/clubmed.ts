/**
 * Club Med Israel (clubmed.co.il): all-inclusive ski packages with a flight from Tel Aviv.
 *
 * Price meaning: price.bestPrice(pricePer: per_trip) is the total for the whole party for the stay,
 * in EUR (the Israeli site prices in euros, not shekels; the page labels it "סך עלות", total cost).
 * Checked on 5 Dec 2026: Val Thorens 14-21 Feb 2027 gave 6,574 for 1 adult (single room),
 * 7,734 for 2 and 14,308 for 3, while the calendar's per-person "from" price that day was 3,685.
 * We divide the total by q.adults. The site's "what is included" list for the price: return
 * flights with taxes, transfer to the club, the room, full board and open bar, a 6-day lift pass
 * and ski or snowboard lessons. Rental gear is not included.
 *
 * Endpoint: POST https://graphql.dcx.clubmed/ (public Apollo GraphQL, mutation SearchPrice) with the
 * header accept-language: he-IL, which selects the Israeli market where TLV is a valid departure.
 * One call prices one resort for exact dates and returns the cheapest room only. Clubs start stays
 * on fixed days (Sundays in February 2027 for these three), so we try the asked start, then one
 * day later, then one day earlier: 1 to 3 requests per search.
 */
import { SourceError, type Source, type SourceOffer, type SearchQuery, type SourceContext } from './types';
import { getJson } from './http';
import { addDays } from '../../lib/dates';

const ID = 'clubmed';
const SITE = 'https://www.clubmed.co.il';
const API = 'https://graphql.dcx.clubmed/';

// Product ids are the "productId" each resort page embeds (e.g. /r/tignes/w has "TIGC_WINTER").
// Club Med has no club in Les Menuires, Livigno, Cervinia, Val Gardena, Ischgl, Sölden, St. Anton,
// Zermatt or Grandvalira. Peisey-Vallandry (PVAC_WINTER) is on the Les Arcs side of Paradiski, not
// in La Plagne, so it is left out.
const CLUBS: Record<string, { id: string; name: string; slug: string }> = {
  'val-thorens': { id: 'VTHC', name: 'Val Thorens Sensations', slug: 'val-thorens-sensations/y' },
  'la-plagne': { id: 'PLAC', name: 'La Plagne 2100', slug: 'la-plagne-2100/y' },
  tignes: { id: 'TIGC_WINTER', name: 'Tignes', slug: 'tignes/w' },
};

// A trimmed copy of the site's own SearchPrice mutation (introspection is off, so any schema error
// means it must be re-captured from the browser).
const QUERY = `mutation SearchPrice($id: ID!, $options: SearchPriceOptions, $tagLabel: String!) {
  searchPrice(id: $id, options: $options) {
    productId
    accommodation(tagLabel: $tagLabel) { id title }
    price { bestPriceValue: bestPrice(pricePer: per_trip) termsAndConditions { startDate endDate } }
    noPrice { reason code }
  }
}`;

interface Answer {
  data?: {
    searchPrice?: {
      productId?: string;
      accommodation?: { id?: string; title?: string } | null;
      price?: { bestPriceValue?: number; termsAndConditions?: { startDate?: string; endDate?: string } } | null;
      noPrice?: { reason?: string; code?: string } | null;
    } | null;
  };
  errors?: { message?: string }[];
}

async function price(ctx: SourceContext, clubId: string, start: string, end: string, adults: number) {
  // The query string is ignored by the server; it only makes each call's URL distinct in logs and tests.
  const url = `${API}?op=SearchPrice&id=${clubId}&start=${start}`;
  const body = {
    operationName: 'SearchPrice',
    variables: {
      id: clubId,
      options: {
        adults, children: 0, startDate: start, endDate: end, flexible: null, birthdates: [],
        departureCity: 'TLV', isExclusiveSpacePage: false, shouldGetRealPrice: true,
      },
      tagLabel: 'כלול',
    },
    query: QUERY,
  };
  const res = await getJson<Answer>(ctx, ID, url, {
    body,
    headers: { 'accept-language': 'he-IL', origin: SITE, referer: `${SITE}/` },
  });
  if (res.errors?.length) throw new SourceError(ID, `GraphQL error: ${res.errors[0]?.message ?? 'unknown'}`);
  const sp = res.data?.searchPrice;
  if (!sp) throw new SourceError(ID, 'no searchPrice in answer');
  // An unknown id comes back as some other product (seen: SEYC, Seychelles), so check it.
  if (sp.productId !== clubId) throw new SourceError(ID, `asked for ${clubId}, got ${sp.productId ?? 'nothing'}`);
  if (sp.noPrice || !sp.price) return null;
  const total = sp.price.bestPriceValue;
  if (typeof total !== 'number' || !(total > 0)) throw new SourceError(ID, 'price without bestPriceValue');
  return { total, room: sp.accommodation ?? {} };
}

async function search(q: SearchQuery, ctx: SourceContext): Promise<SourceOffer[]> {
  const club = CLUBS[q.resortId];
  if (!club || q.from !== 'TLV' || q.adults < 1 || q.nights < 1) return [];
  for (const shift of [0, 1, -1]) {
    const start = addDays(q.start, shift);
    const end = addDays(start, q.nights);
    const hit = await price(ctx, club.id, start, end, q.adults);
    if (!hit) continue;
    const params = new URLSearchParams({
      departure_city: 'TLV', start_date: start, end_date: end, adults: String(q.adults), children: '0',
    });
    return [{
      source: ID,
      ref: `${club.id}-${hit.room.id ?? 'room'}`,
      resortId: q.resortId,
      start,
      nights: q.nights,
      title: `Club Med ${club.name}`,
      lodging: 'hotel, all inclusive',
      includes: ['flight', 'transfer', 'lodging', 'liftPass', 'food'],
      pricePerPerson: Math.round(hit.total / q.adults), partyPrice: hit.total,
      currency: 'EUR',
      url: `${SITE}/r/${club.slug}?${params}`,
      room: { checked: true, text: `Club Med priced this stay for ${q.adults} adults.` },
      note: `Total for ${q.adults} divided by ${q.adults}, cheapest room${hit.room.title ? ` (${hit.room.title})` : ''}. Ski lessons included, rental gear not.`,
    }];
  }
  return [];
}

const source: Source = {
  id: ID,
  name: 'Club Med Israel',
  website: 'clubmed.co.il',
  resorts: Object.keys(CLUBS),
  supplies: ['flight', 'transfer', 'lodging', 'liftPass', 'food'],
  supplierId: 'clubmed',
  search,
};

export default source;
