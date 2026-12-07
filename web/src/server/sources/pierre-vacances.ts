/**
 * Pierre & Vacances (pierreetvacances.com): French apartment residences, some hotels.
 *
 * Endpoint: GET https://master-search-api.groupepvcp.com/v1/search/results, the group search API
 * the site's own pages call. It needs a public token that the site prints in its pages as
 * SEARCH_TOKEN; we read it from a destination page at run time (and again if the API refuses it).
 * Akamai sits in front: it answers 403 unless the request carries a full browser header set
 * (Accept, Accept-Language, Accept-Encoding, Sec-Fetch-*, and Origin/Referer on the API call).
 *
 * Price: cache.price.promo, the price the site shows, in EUR, for the whole apartment or room for
 * the stay (the same number comes back for 1, 2 or 4 adults), on the flexible fare. Lodging only:
 * breakfast and restaurant are paid extras, tourist tax is extra. We divide by q.adults.
 * A unit that sleeps fewer than q.adults: an apartment or studio is reported as having no room;
 * a hotel room is priced as the number of rooms the party needs, marked as not checked, because
 * the search does not say how many rooms are free.
 * Ski weeks run Saturday to Saturday; a Friday or Sunday start is moved to the Saturday.
 * Photo: each result carries "photo", one path per size ("800x450": "fp2/photos/panopv/800x450/…jpg"),
 * served from photos.pierreetvacances.com/admin/. We keep one wide size that suits the deal card.
 */
import { addDays, daysBetween } from '../../lib';
import { browserHeaders, getJson, getText } from './http';
import { photo, SourceError, type SearchQuery, type Source, type SourceContext, type SourceOffer } from './types';

const ID = 'pierre-vacances';
const SITE = 'https://www.pierreetvacances.com';
const API = 'https://master-search-api.groupepvcp.com/v1/search/results';
/** A light public page that carries SEARCH_TOKEN. */
const TOKEN_PAGE = `${SITE}/fr-fr/de_location-val-thorens`;
const PHOTOS = 'https://photos.pierreetvacances.com/admin/';
/** Sizes of the result photo, best for the card first: wide ones, then 4:3. */
const PHOTO_SIZES = ['800x450', '800x600', '500x375', '330x248', '320x180'];

/**
 * Our resort id to the site's destination ids, from results.filter.destination.values in the
 * API's own answer. La Plagne is split into villages. Andorra is one destination; we keep only
 * the towns on the Grandvalira ski area (see GRANDVALIRA_TOWNS).
 */
const DESTINATIONS: Record<string, number[]> = {
  'val-thorens': [187],
  'les-menuires': [103],
  // Aime-la-Plagne, Belle Plagne, Plagne Montalbert, Plagne Soleil
  'la-plagne': [1, 23, 691, 133],
  tignes: [176], // Tignes Val Claret
  grandvalira: [312], // Andorre
};
const GRANDVALIRA_TOWNS = /pas de la ca|tarter|soldeu|canillo|grau roig|encamp/i;

const EXTRA_HEADERS = { 'accept-encoding': 'gzip, deflate, br', 'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate', 'sec-fetch-site': 'none', 'sec-fetch-user': '?1', 'upgrade-insecure-requests': '1' };
const API_HEADERS = { ...browserHeaders({ origin: SITE, lang: 'fr-FR,fr;q=0.9', accept: 'application/json, text/plain, */*' }), 'accept-encoding': 'gzip, deflate, br', 'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'cors', 'sec-fetch-site': 'cross-site' };

interface Price { raw?: number }
interface Item {
  cache: { offerCode: string; housingCode: string; date: string; dateEnd: string; maxPersons: string; hasStock?: number; bfCode?: string;
    price: { promo?: Price; original?: Price } };
  offer: { longName?: string; name: string; url: string; uri: string };
  housing: { name: string; housingType?: { name: string }; housingFormula?: { code: string } };
  city?: { name: string };
  picto?: { code: string; paying: string }[];
  photo?: Record<string, unknown>;
  brandedFares?: { code: string; flexDate: string }[];
}
interface Answer { status?: string; results?: { results?: Record<string, Item> | Item[] } }

let cachedToken: string | undefined;

async function fetchToken(ctx: SourceContext): Promise<string> {
  const html = await getText(ctx, ID, TOKEN_PAGE, { headers: { ...browserHeaders({ lang: 'fr-FR,fr;q=0.9' }), ...EXTRA_HEADERS } });
  const m = /SEARCH_TOKEN:\s*'([A-Za-z0-9]+)'/.exec(html);
  if (!m?.[1]) throw new SourceError(ID, 'search token not found in page');
  return m[1];
}

/** Moves a Friday or Sunday start to the Saturday; null for other weekdays. */
export function saturdayStart(start: string): string | null {
  const day = new Date(`${start}T00:00:00Z`).getUTCDay();
  if (day === 6) return start;
  if (day === 5) return addDays(start, 1);
  if (day === 0) return addDays(start, -1);
  return null;
}

function apiUrl(token: string, ids: number[], start: string, end: string, adults: number): string {
  const p = new URLSearchParams({
    c: 'PEV_GEO', sort: 'price', asc: 'asc', page: '1', nb: '30', univers: 'pev', language: 'fr', market: 'fr', token,
    currency: 'EUR', type: 'DESTINATION', item: String(ids[0]), perso: '0', dateuser: '1',
    'facet[DATE]': start, 'facet[DATEEND]': end,
    'facet[PARTICIPANTSPV][adult]': String(adults), 'facet[PARTICIPANTSPV][child]': '0', 'facet[PARTICIPANTSPV][baby]': '0',
  });
  for (const id of ids) p.append('facet[DESTINATION][]', String(id));
  return `${API}?${p}`;
}

/** The address of the result's photo in the first size it has; undefined when it has none. */
function photoUrl(it: Item): string | undefined {
  const path = PHOTO_SIZES.map((size) => it.photo?.[size]).find((p): p is string => typeof p === 'string' && /^[\w./-]+\.(jpe?g|png|webp)$/i.test(p));
  return path ? PHOTOS + path : undefined;
}

const BOARD = new Set(['PDJT', 'DEMIPENSION', 'PENSIONCOMPLETE', 'PDJTINCLU', 'DPINCLU']);

function toOffer(it: Item, q: SearchQuery): SourceOffer | null {
  const c = it.cache;
  const total = c.price.promo?.raw ?? c.price.original?.raw;
  if (!total || !(total > 0) || !c.housingCode) return null;
  // A meal plan in the price would make this more than lodging; skip those few.
  if ((it.picto ?? []).some((p) => BOARD.has(p.code) && p.paying === '0')) return null;
  if (q.resortId === 'grandvalira' && !GRANDVALIRA_TOWNS.test(it.city?.name ?? '')) return null;
  const hotel = it.housing.housingFormula?.code === 'Hotel';
  const kind = hotel ? 'hotel room' : /studio/i.test(it.housing.housingType?.name ?? '') ? 'studio' : 'apartment';
  const fare = it.brandedFares?.find((f) => f.code === c.bfCode);
  const flex = Number(fare?.flexDate);
  const sleeps = Number(c.maxPersons) || 0;
  const small = sleeps > 0 && sleeps < q.adults;
  const rooms = small && hotel ? Math.ceil(q.adults / sleeps) : 1;
  const party = Math.round(total * rooms * 100) / 100;
  return {
    source: ID,
    ref: c.housingCode,
    resortId: q.resortId,
    start: c.date,
    nights: daysBetween(c.date, c.dateEnd),
    title: it.offer.longName || it.offer.name,
    lodging: `${kind}, sleeps ${c.maxPersons}${hotel ? ', room only' : ''}`,
    includes: ['lodging'],
    pricePerPerson: Math.round((party / q.adults) * 100) / 100, partyPrice: party,
    currency: 'EUR',
    url: `${SITE}/fr-fr/${it.offer.url}${it.offer.uri.replace(/nba=\d+/, `nba=${q.adults}`)}`,
    liftM: (it.picto ?? []).some((p) => p.code === 'SKIPIED') ? 0 : undefined,
    cancelText: fare?.code === 'BASIC' ? 'non-refundable' : flex > 0 ? `free cancellation until ${flex} days before` : undefined,
    note: rooms > 1
      ? `Price of ${rooms} hotel rooms (${it.housing.name}, ${total} each), shared by ${q.adults}. Tourist tax extra.`
      : `Price for the whole ${kind} (${it.housing.name}), shared by ${q.adults}. Tourist tax extra.`,
    ...photo(photoUrl(it)),
    ...(small && !hotel ? { noRoom: `${kind[0]!.toUpperCase()}${kind.slice(1)} sleeps ${sleeps}` }
      : rooms > 1 ? { room: { checked: false, text: `It takes ${rooms} rooms that sleep ${sleeps} each, and Pierre & Vacances does not say how many are free.` } }
      : sleeps ? { room: { checked: true, text: `one ${kind} that sleeps ${sleeps}.` } } : {}),
  };
}

const source: Source = {
  id: ID,
  // Akamai refuses Cloudflare's servers at the connection handshake (even robots.txt is 403 there,
  // with the same headers that get 200 from Node, curl and Python). So an off-site collector runs it.
  offsite: true,
  limits: { minGapMs: 3_000, perDay: 150, freshMs: 12 * 3600_000, cooldownMs: [6 * 3600_000, 24 * 3600_000] },
  name: 'Pierre & Vacances',
  website: 'pierreetvacances.com',
  resorts: Object.keys(DESTINATIONS),
  supplies: ['lodging'],
  async search(q, ctx) {
    const ids = DESTINATIONS[q.resortId];
    if (!ids) return [];
    const start = saturdayStart(q.start);
    if (!start) return [];
    const end = addDays(start, q.nights);

    let answer: Answer | undefined;
    for (let attempt = 0; attempt < 2 && !answer; attempt++) {
      const fresh = !cachedToken;
      cachedToken ??= await fetchToken(ctx);
      try {
        answer = await getJson<Answer>(ctx, ID, apiUrl(cachedToken, ids, start, end, q.adults), { headers: API_HEADERS });
      } catch (e) {
        // A stale token is answered with HTTP 500 "User not found": read the page again once.
        cachedToken = undefined;
        if (fresh || attempt === 1) throw e;
      }
    }
    if (answer?.status !== 'success' || !answer.results) throw new SourceError(ID, 'unexpected answer from search API');
    const items = Object.values(answer.results.results ?? {});

    const seen = new Set<string>();
    const offers: SourceOffer[] = [];
    for (const it of items) {
      if (!it?.cache?.price || !it.offer) throw new SourceError(ID, 'result without price or offer');
      if (it.cache.date !== start) continue;
      const o = toOffer(it, q);
      if (!o || seen.has(o.ref)) continue;
      seen.add(o.ref);
      offers.push(o);
    }
    offers.sort((a, b) => a.pricePerPerson - b.pricePerPerson);
    return [...offers.filter((o) => !o.noRoom).slice(0, 12), ...offers.filter((o) => o.noRoom).slice(0, 12)];
  },
};

export default source;
