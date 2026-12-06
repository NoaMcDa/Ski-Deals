/**
 * Sunweb UK (sunweb.co.uk): ski holidays sold as lodging plus lift pass, here with TransportType=SelfDrive
 * so there is no flight and no transfer in the price.
 *
 * Price meaning: price.totalPrice is for the whole party of q.adults sharing one room, in GBP, and
 * price.averagePrice is that total divided by the party (rounded). We divide totalPrice by adults
 * ourselves. Each result is a hotel or apartment for one date; the lift pass is reported in
 * price.includedServices.skipass ("Lift pass included"), and the meal plan code says what food is in
 * (LG/LO lodging only, HP half board, VP full board, AI all inclusive).
 *
 * Endpoint: GET /api/sitecore/SearchApi/GetSearchResponse?...  It needs contextItemId (the search
 * page's Sitecore id), which is read from the public /ski/search page at run time. Travellers are
 * sent as one date of birth per adult, grouped by room: Participants[room][person].
 *
 * A party of more than 2 is asked for in up to three room layouts (all in one unit, rooms of two
 * with a three or a single for an odd one, two equal halves), because each layout returns different
 * accommodation: 5 in one unit finds large apartments, 3 + 2 finds hotels and smaller apartments.
 * Each accommodation keeps its cheapest layout. One search = 1 page request + 1 per layout.
 */
import { photo, saysOnSlopes, SourceError, type PartKey, type Source, type SourceOffer, type SearchQuery, type SourceContext } from './types';
import { getJson, getText } from './http';

const ID = 'sunweb';
const ORIGIN = 'https://www.sunweb.co.uk';

// City ids come from the endpoint's own filter lists (requiredFilters=Country+Region+City).
const CITIES: Record<string, number[]> = {
  'val-thorens': [760],
  'les-menuires': [729],
  'la-plagne': [738],
  tignes: [748],
  livigno: [1215],
  cervinia: [6197152],
  'val-gardena': [1238, 1237, 1236], // Selva, Ortisei, Santa Cristina
  ischgl: [243],
  soelden: [277],
  'st-anton': [225],
  grandvalira: [24371, 24370, 184, 27142, 24372], // Soldeu, El Tarter, Encamp, Canillo, Pas de la Casa
  // zermatt: not sold by Sunweb
};

const FOOD_PLANS = new Set(['HP', 'VP', 'FB', 'AI']);
const MEAL_LABEL: Record<string, string> = { LG: 'lodging only', LO: 'lodging only', HP: 'half board', VP: 'full board', FB: 'full board', AI: 'all inclusive', BB: 'bed and breakfast' };

interface Result {
  id: number;
  name: string;
  /** Selling points, e.g. "Ski-in, ski-out access", "Just 150m from the ski lift", "Spa facilities". */
  usps?: string[];
  images?: string[];
  urlWithFilters?: string;
  url?: string;
  price?: {
    totalPrice?: number;
    onRequest?: boolean;
    includedServices?: { skipass?: string };
    acmInformation?: { departureDateRaw?: string; durationRaw?: number; mealplanCode?: string };
  };
}

/**
 * What the selling points say about the way to the slopes. Ski-in, ski-out wording and being on the
 * slopes themselves ("On the slopes", "Directly on the piste") give 0 metres, a stated distance gives
 * that many; anything vaguer ("Close to the slopes") is passed on in Sunweb's words.
 */
export function slopeFrom(usps: string[] | undefined): { liftM?: number; slopeText?: string } {
  const about = (usps ?? []).map((u) => u.trim())
    .filter((u) => /\b(ski[- ]?in|slopes?|pistes?|lift|gondola)\b/i.test(u) && !/\b(views?|school|bus)\b/i.test(u));
  const skiIn = about.find((u) => /ski[- ]?in\b.{0,3}ski[- ]?out/i.test(u));
  if (skiIn) return { liftM: 0, slopeText: skiIn };
  const stated = about.some((u) => /\d\s*(?:m|metres?|meters?)\b/i.test(u));
  const onSlopes = about.find(saysOnSlopes);
  if (onSlopes && !stated) return { liftM: 0, slopeText: onSlopes };
  for (const u of about) {
    const m = u.match(/(\d{1,4})\s*(?:m|metres?|meters?)\b/i);
    if (m) return { liftM: Number(m[1]), slopeText: u };
  }
  return about[0] ? { slopeText: about[0] } : {};
}

const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

async function contextItemId(ctx: SourceContext): Promise<string> {
  const html = await getText(ctx, ID, `${ORIGIN}/ski/search`);
  const m = html.match(/"SearchPage\.searchPageId":"([0-9a-f-]{36})"/i) ?? html.match(/contextItemId["'=:\s]+([0-9a-f-]{36})/i);
  if (!m) throw new SourceError(ID, 'search page id not found');
  return m[1]!;
}

/** The room layouts to ask for, e.g. 5 people: [5], [3, 2], [2, 2, 1]. */
export function layouts(people: number): number[][] {
  if (people <= 2) return [[people]];
  const twos = Array.from({ length: Math.floor(people / 2) }, () => 2);
  const all = people % 2 === 0
    ? [[people], twos, [people / 2, people / 2]]
    : [[people], [3, ...twos.slice(1)], [...twos, 1]];
  const seen = new Set<string>();
  return all.filter((l) => !seen.has(l.join()) && !!seen.add(l.join()));
}

const layoutText = (l: number[]) => (l.length === 1
  ? `one room or apartment for all ${l[0]}, on sale on Sunweb when searched.`
  : `${l.length} rooms or apartments (${l.join(' + ')}), on sale on Sunweb when searched.`);

function parseResults(body: unknown, q: SearchQuery, layout: number[] = [q.adults]): SourceOffer[] {
  const results = (body as { results?: Result[] } | null)?.results;
  if (!Array.isArray(results)) throw new SourceError(ID, 'unexpected search response');
  const out = new Map<string, SourceOffer>();
  for (const r of results) {
    const p = r.price;
    const info = p?.acmInformation;
    const date = info?.departureDateRaw?.slice(0, 10);
    if (!p || p.onRequest || !date || !info?.durationRaw || !p.totalPrice || p.totalPrice <= 0) continue;
    const meal = info.mealplanCode ?? '';
    const includes: PartKey[] = ['lodging'];
    if (/included/i.test(p.includedServices?.skipass ?? '')) includes.push('liftPass');
    if (FOOD_PLANS.has(meal)) includes.push('food');
    const path = r.urlWithFilters ?? r.url ?? '';
    const ref = `${r.id}:${date}:${meal}`;
    out.set(ref, {
      source: ID, ref, resortId: q.resortId, start: date, nights: info.durationRaw - 1,
      title: r.name.trim(), lodging: MEAL_LABEL[meal] ?? meal,
      includes, pricePerPerson: Math.round(p.totalPrice / q.adults), partyPrice: p.totalPrice, currency: 'GBP',
      url: path ? ORIGIN + path : `${ORIGIN}/ski/search`,
      note: 'self-drive, no flight or transfer',
      room: { checked: true, text: layoutText(layout) },
      ...slopeFrom(r.usps),
      // The address is the full-size original (over 1 MB); the site's image server scales it on request.
      ...photo(r.images?.[0] ? `${r.images[0].split('?')[0]}?width=640&mode=crop&scale=both` : undefined),
    });
  }
  return [...out.values()];
}

const source: Source = {
  id: ID,
  name: 'Sunweb',
  website: 'sunweb.co.uk',
  resorts: Object.keys(CITIES),
  supplies: ['lodging', 'liftPass', 'food'],
  supplierId: 'sunweb',
  async search(q, ctx) {
    const cities = CITIES[q.resortId];
    if (!cities) return [];
    const id = await contextItemId(ctx);
    const born = new Date(Date.now() - 30 * 365.25 * 86_400_000).toISOString().slice(0, 10);
    const best = new Map<string, SourceOffer>();
    for (const layout of layouts(q.adults)) {
      const params = new URLSearchParams();
      params.set('Duration[0]', `${q.nights + 1}-${q.nights + 1}`);
      // Search one day either side so a Friday or Sunday changeover is found too.
      params.set('DepartureDate[0]', addDays(q.start, -1));
      params.set('DepartureDate[1]', addDays(q.start, 1));
      layout.forEach((n, room) => { for (let i = 0; i < n; i++) params.set(`Participants[${room}][${i}]`, born); });
      params.set('TransportType', 'SelfDrive');
      cities.forEach((c, i) => params.set(`City[${i}]`, String(c)));
      params.set('contextItemId', id);
      params.set('limit', '50');
      params.set('offset', '0');
      const body = await getJson(ctx, ID, `${ORIGIN}/api/sitecore/SearchApi/GetSearchResponse?${params}`, { headers: { accept: 'application/json' } });
      for (const o of parseResults(body, q, layout)) {
        if ((best.get(o.ref)?.pricePerPerson ?? Infinity) > o.pricePerPerson) best.set(o.ref, o);
      }
    }
    return [...best.values()].sort((a, b) => a.pricePerPerson - b.pricePerPerson).slice(0, 12);
  },
};

export default source;
