/**
 * Travelski UK (uk.travelski.com): self-catered residences, hotels and clubs in the French Alps sold as
 * packs, with no flight and no transfer. We take two packs: PF = lodging + lift pass, and PFP = lodging +
 * lift pass + ski hire ("free equipment"), as decoded from the site's own searchbox bundle. Clubs sold
 * with board ("Pension complète" etc. in the residence or room name) also include food.
 *
 * Price meaning: pricePerLogement is the price of the whole room or apartment for the stay, packs
 * included, and is what the site shows as the total. The API's pricePerPerson divides that by the
 * room's full capacity (a 4-bed studio taken by 2 shows half the real per-head price), so we ignore
 * it and divide pricePerLogement by q.adults, as the site's own result card does. The numbers carry
 * no currency; the UK site (engine 124) shows and charges them in GBP (its terms quote fees in £).
 * The French site shows the same numbers in EUR, so do not mix the two.
 *
 * Endpoint: POST https://api.travelski.com/se/search/product (JSON, no cookie or key). Place ids come
 * from GET /se/search/geodata/1. The API only returns stays that start and end on the exact dates sent,
 * so when the query dates give fewer than 3 offers we also try one day later, then one day earlier
 * (Saturday is the main changeover; 1 to 3 requests).
 */
import { photo, SourceError, type PartKey, type Source, type SourceOffer, type SearchQuery, type SourceContext } from './types';
import { getJson } from './http';
import { addDays } from '../../lib/dates';

const ID = 'travelski';
const SITE = 'https://www.uk.travelski.com';
const API = 'https://api.travelski.com/se/search/product?size=100&start=0&agg=lihePack&orderBy=price&sort=asc';
const ENGINE_UK = 124; // from https://www.uk.travelski.com/resultpage/config/env

// From /se/search/geodata/1. The UK engine sells nothing in Grandvalira, the only other place we know.
const PLACES: Record<string, { station: number[] } | { parentStation: number[] }> = {
  'val-thorens': { station: [23] },
  'les-menuires': { parentStation: [10027] },
  'la-plagne': { parentStation: [4] },
  tignes: { parentStation: [110033] },
};

const PACKS: Record<string, PartKey[]> = { PF: ['lodging', 'liftPass'], PFP: ['lodging', 'liftPass', 'gear'] };

// Board named in the residence or room name ("Pension complète", "Demi-pension", "Half board").
const FOOD = /pension|half board|full board|all inclusive|tout compris/i;

// Slope-distance criteria ids from the searchbox bundle, in metres.
const DISTANCE: Record<string, number> = { '291': 0, '716': 50, '717': 100, '285': 200, '822': 300, '286': 500, '287': 1000 };

interface Prestation {
  id: string;
  name?: string;
  pricePerLogement?: number;
  startDate?: string;
  endDate?: string;
  duration?: number;
  skipass?: number;
  capacity?: number;
  codePackage?: string;
  cancelationUntil?: string;
}
interface Product {
  liheId: string;
  name: string;
  productPageUrl?: string;
  image?: string;
  imageMedium?: string;
  criterias?: string[];
  prestations?: Prestation[];
}

const nightsBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

function parseProducts(body: unknown, q: SearchQuery): SourceOffer[] {
  const today = new Date().toISOString().slice(0, 10);
  const data = body as { totalProducts?: number; products?: Product[] } | null;
  if (!data || typeof data.totalProducts !== 'number') throw new SourceError(ID, 'unexpected search response');
  if (data.totalProducts === 0 || !data.products) return [];
  if (!Array.isArray(data.products)) throw new SourceError(ID, 'unexpected search response');
  const best = new Map<string, SourceOffer>();
  for (const p of data.products) {
    const dists = (p.criterias ?? []).map((c) => DISTANCE[c]).filter((d): d is number => d !== undefined);
    for (const x of p.prestations ?? []) {
      const food = FOOD.test(`${p.name} ${x.name ?? ''}`);
      const parts = PACKS[x.codePackage ?? ''];
      if (!parts || !x.pricePerLogement || x.pricePerLogement <= 0 || !x.startDate || !x.endDate) continue;
      if ((x.capacity ?? 0) < q.adults) continue;
      // One offer per residence: its cheapest room and pack for this party. PFP often costs the same
      // as PF (the hire is a free extra), so on a tie the pack with more in it wins.
      const ref = `${p.liheId}-${x.startDate}`;
      const pricePerPerson = Math.round(x.pricePerLogement / q.adults);
      const prev = best.get(ref);
      if (prev && (prev.pricePerPerson < pricePerPerson || (prev.pricePerPerson === pricePerPerson && prev.includes.length >= parts.length + (food ? 1 : 0)))) continue;
      const hash = new URLSearchParams({ packCode: x.codePackage!, prest_id_source: x.id });
      const d = (iso: string) => iso.split('-').reverse().join('/');
      const url = `${SITE}${p.productPageUrl ?? ''}#${hash}&BeginDate=${d(x.startDate)}&EndDate=${d(x.endDate)}&dated=1`;
      best.set(ref, {
        source: ID, ref, resortId: q.resortId, start: x.startDate,
        nights: x.duration ?? nightsBetween(x.startDate, x.endDate),
        title: p.name.trim(),
        lodging: (x.name ?? '').trim() || undefined,
        includes: food ? [...parts, 'food'] : [...parts],
        pricePerPerson, partyPrice: x.pricePerLogement, currency: 'GBP', url,
        liftM: dists.length ? Math.min(...dists) : undefined,
        ...photo(p.imageMedium ?? p.image),
        cancelText: x.cancelationUntil && x.cancelationUntil >= today ? `free cancellation until ${x.cancelationUntil}` : undefined,
        note: `${x.skipass ?? 6}-day lift pass${parts.includes('gear') ? ' and ski hire' : ''}; room sleeps ${x.capacity}, price shared by ${q.adults}`,
        room: { checked: true, text: `one unit that sleeps ${x.capacity}.` },
      });
    }
  }
  return [...best.values()].sort((a, b) => a.pricePerPerson - b.pricePerPerson).slice(0, 12);
}

async function searchDates(q: SearchQuery, ctx: SourceContext, start: string): Promise<SourceOffer[]> {
  const capacity = Array.from({ length: Math.max(20 - q.adults + 1, 1) }, (_, i) => q.adults + i);
  const body = {
    engineId: ENGINE_UK, beginDate: start, endDate: addDays(start, q.nights), ...PLACES[q.resortId],
    capacity, packages: Object.keys(PACKS), criteria: [],
  };
  const res = await getJson(ctx, ID, API, { body, headers: { origin: SITE, referer: `${SITE}/` } });
  return parseProducts(res, q);
}

const source: Source = {
  id: ID,
  name: 'Travelski',
  website: 'uk.travelski.com',
  resorts: Object.keys(PLACES),
  supplies: ['lodging', 'liftPass', 'gear', 'food'],
  supplierId: 'travelski',
  async search(q, ctx) {
    if (!PLACES[q.resortId] || q.adults < 1 || q.adults > 20) return [];
    const all: SourceOffer[] = [];
    for (const shift of [0, 1, -1]) {
      all.push(...(await searchDates(q, ctx, addDays(q.start, shift))));
      if (all.length >= 3) break;
    }
    return all.sort((a, b) => a.pricePerPerson - b.pricePerPerson).slice(0, 12);
  },
};

export default source;
