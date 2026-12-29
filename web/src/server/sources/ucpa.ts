/**
 * UCPA (ucpa.com): French sport holiday association. Its ski stays are all-inclusive from a sports
 * village: shared lodging, full board, lift pass and ski or snowboard gear (lessons only in some
 * packs). No flight, and the price used here is the one without UCPA's own coach or train transport.
 *
 * Price meaning: per person, in EUR, for the whole stay. The list price from /api/products is only a
 * season "from" price, so for each product we read the dated entry in offersWithoutTransportInfo of
 * GET /api/product/{uuid} (price, available_stock). An entry with fewer places left than adults is
 * reported as having no room.
 * Stays are Sunday to Saturday (6 nights), so we search one day either side of the query start.
 *
 * Requests: 1 list call plus one detail call (about 1.2 MB each) for at most 4 products, fewer when
 * another start date asked about the same products in the last few minutes.
 */
import { SourceError, type Source, type SourceOffer, type SearchQuery } from './types';
import { arrayIn, getJson, getJsonText, parseJson } from './http';

const ID = 'ucpa';
const ORIGIN = 'https://www.ucpa.com';
const MAX_DETAILS = 4;

// destination_center slugs from the facets of /api/products. UCPA has no village in the other resorts.
const CENTERS: Record<string, string[]> = {
  'val-thorens': ['val-thorens'],
  tignes: ['tignes'],
  'la-plagne': ['la-plagne-1800', 'la-plagne-le-france'],
};

interface Item {
  uuid?: string;
  url?: string;
  product_name?: string;
  product_nights_duration?: number;
  price?: number;
}
interface DatedOffer {
  date?: number;
  price?: number;
  vendable?: boolean;
  available?: boolean;
  available_stock?: number;
  pN?: number;
}

/**
 * The dated prices of products read a moment ago, by address. One product's answer holds every date, so the
 * searches of a Party's other start dates need no second copy of it. Kept only while this server instance lives.
 */
const recent = new Map<string, { at: number; dated: unknown }>();
const RECENT_MS = 10 * 60_000;
const MAX_RECENT = 60;

/** Empties the memory of products read a moment ago, so each test starts from nothing. */
export const forgetRecent = () => recent.clear();

const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

export function parseList(body: unknown): Item[] {
  const items = (body as { productsGlobalSearch?: { items?: Item[] } } | null)?.productsGlobalSearch?.items;
  if (!Array.isArray(items)) throw new SourceError(ID, 'unexpected product list');
  return items;
}

export function parseDetail(body: unknown, item: Item, q: SearchQuery): SourceOffer[] {
  const dated = (body as { offersWithoutTransportInfo?: DatedOffer[] } | null)?.offersWithoutTransportInfo;
  if (!Array.isArray(dated)) throw new SourceError(ID, 'unexpected product detail');
  const lo = addDays(q.start, -1);
  const hi = addDays(q.start, 1);
  const out: SourceOffer[] = [];
  for (const o of dated) {
    if (typeof o.date !== 'number' || !o.price || o.price <= 0) continue;
    if (o.vendable === false || o.available === false) continue;
    const left = o.available_stock ?? 0;
    if (left < 1) continue;
    const start = new Date(o.date * 1000).toISOString().slice(0, 10);
    if (start < lo || start > hi) continue;
    out.push({
      source: ID, ref: `${item.uuid}:${start}`, resortId: q.resortId, start,
      nights: o.pN ?? item.product_nights_duration ?? q.nights,
      title: (item.product_name ?? 'UCPA ski stay').trim(),
      lodging: 'sports village, full board',
      includes: ['lodging', 'food', 'liftPass', 'gear'],
      pricePerPerson: Math.round(o.price), currency: 'EUR',
      url: ORIGIN + (item.url ?? '/sejours'),
      note: `${left} places left; without UCPA coach or train`,
      ...(left < q.adults ? { noRoom: `${left} ${left === 1 ? 'place' : 'places'} left, ${q.adults} needed` }
        : { room: { checked: true, text: `UCPA has ${left} ${left === 1 ? 'place' : 'places'} left.` } }),
    });
  }
  return out;
}

const source: Source = {
  id: ID,
  name: 'UCPA',
  website: 'ucpa.com',
  resorts: Object.keys(CENTERS),
  supplies: ['lodging', 'food', 'liftPass', 'gear'],
  supplierId: 'ucpa',
  async search(q, ctx) {
    const centers = CENTERS[q.resortId];
    if (!centers) return [];
    const filters = {
      context: '1-1-1', type_item: ['1'], activity_label: ['ski-alpin'],
      date_start_min: [ddmmyyyy(addDays(q.start, -1))], date_start_max: [ddmmyyyy(addDays(q.start, 1))],
      availability: [true], age_list: Array.from({ length: q.adults }, () => '30'),
      destination_center: centers,
    };
    const list = new URLSearchParams({ filters: JSON.stringify(filters), start: '0', boutique: 'segment_tous;', workspace: 'speedboat' });
    const items = parseList(await getJson(ctx, ID, `${ORIGIN}/api/products?${list}`))
      .filter((i) => i.uuid && typeof i.product_nights_duration === 'number' && Math.abs(i.product_nights_duration - q.nights) <= 1)
      .sort((a, b) => (a.price ?? 1e9) - (b.price ?? 1e9))
      .slice(0, MAX_DETAILS);

    const offers = new Map<string, SourceOffer>();
    for (const item of items) {
      const detail = new URLSearchParams({ agency: '', baseUrl: ORIGIN, showParticipants: 'false', locale: 'fr', workspace: 'speedboat' });
      const url = `${ORIGIN}/api/product/${encodeURIComponent(item.uuid!)}?${detail}`;
      const known = recent.get(url);
      let dated = known && Date.now() - known.at < RECENT_MS ? known.dated : undefined;
      if (!dated) {
        const text = await getJsonText(ctx, ID, url);
        // Only the dated prices are read out of the 1.2 MB answer.
        dated = arrayIn(text, 'offersWithoutTransportInfo')
          ?? parseJson<{ offersWithoutTransportInfo?: unknown } | null>(ID, url, text)?.offersWithoutTransportInfo;
      }
      for (const o of parseDetail({ offersWithoutTransportInfo: dated }, item, q)) offers.set(o.ref, o);
      if (dated !== known?.dated) {
        if (recent.size >= MAX_RECENT) recent.clear();
        recent.set(url, { at: Date.now(), dated });
      }
    }
    return [...offers.values()].sort((a, b) => a.pricePerPerson - b.pricePerPerson).slice(0, 12);
  },
};

export default source;
