/**
 * Skiset (skiset.com): ski and snowboard rental shops in the resorts, booked online at a web price.
 * Price meaning: web price for ONE adult (men's range) for a skis + boots + poles pack, for the
 * rental days (nights - 1, starting the day after the first night). Not a party total, so no
 * division by adults. Currency is read from the page (EUR, CHF for Zermatt). Packs are named by
 * level: Eco and Decouverte are entry level, Sensation is mid level, Excellence is high level.
 * Flow (PHP session, one shop per search): GET resort page for the cookie, POST /ajaxmotor/checkmotor
 * (resort_id, shop_id, first_day, duration), GET /booking and read the pack list.
 * Prices were the same in the shops compared per resort, so one shop per resort is queried.
 */
import { parse } from 'node-html-parser';
import { addDays } from '../../lib';
import { CookieJar, browserHeaders, parsePrice } from './http';
import { SourceError, type Currency, type Source, type SourceOffer } from './types';

const ID = 'skiset';
const BASE = 'https://www.skiset.com';

/** Page slug, Skiset resort id (hidden input motor_resort_id on the resort page) and a shop id from the resort's shop list. */
const RESORT: Record<string, { slug: string; resort: number; shop: number }> = {
  'val-thorens': { slug: 'val-thorens', resort: 17, shop: 151 },
  'les-menuires': { slug: 'les-menuires', resort: 15, shop: 77 },
  'la-plagne': { slug: 'plagne-centre', resort: 8, shop: 108 },
  tignes: { slug: 'tignes', resort: 45, shop: 687 },
  zermatt: { slug: 'zermatt', resort: 119, shop: 276 },
  livigno: { slug: 'livigno', resort: 1381, shop: 517 },
  cervinia: { slug: 'cervinia', resort: 179, shop: 373 },
  'val-gardena': { slug: 'val-gardena-selva', resort: 1749, shop: 474 },
  ischgl: { slug: 'ischgl', resort: 163, shop: 335 },
  soelden: { slug: 'solden-hochsolden', resort: 150, shop: 404 },
  'st-anton': { slug: 'st-anton', resort: 1492, shop: 674 },
  grandvalira: { slug: 'soldeu', resort: 105, shop: 171 },
};

const LEVEL: Record<string, string> = {
  Eco: 'entry level', 'Découverte': 'entry level, beginner', Sensation: 'mid level, intermediate', Excellence: 'high level',
};

/** Parses the adult men's ski packs (catalog 1, category 1) from the /booking page. */
export function parsePacks(html: string): { name: string; price: number; currency: Currency; boots: boolean }[] {
  const box = parse(html).querySelector('#material_1_1');
  if (!box) throw new SourceError(ID, 'booking page has no pack list');
  const out: { name: string; price: number; currency: Currency; boots: boolean }[] = [];
  for (const item of box.querySelectorAll('.item')) {
    const name = item.querySelector('.offer')?.text.trim() ?? '';
    const raw = item.querySelector('.price.web .value')?.text ?? '';
    const price = parsePrice(raw);
    if (!name || !Number.isFinite(price) || price <= 0) continue;
    const currency: Currency = raw.includes('CHF') ? 'CHF' : raw.includes('€') ? 'EUR' : (null as never);
    if (!currency) throw new SourceError(ID, 'unknown currency on booking page');
    out.push({ name, price, currency, boots: !!item.querySelector('input[data-composition="shoes"][checked]') });
  }
  return out;
}

const source: Source = {
  id: ID,
  name: 'Skiset',
  website: 'skiset.com',
  resorts: Object.keys(RESORT),
  supplies: ['gear'],
  async search(q, ctx) {
    const r = RESORT[q.resortId];
    if (!r) return [];
    const days = Math.max(1, q.nights - 1);
    const first = addDays(q.start, 1);
    const jar = new CookieJar(ctx, ID);
    const xhr = { ...browserHeaders({ origin: BASE }), 'x-requested-with': 'XMLHttpRequest' };
    await jar.text(`${BASE}/station-ski/${r.slug}`);
    const form = new URLSearchParams({ resort_id: String(r.resort), shop_id: String(r.shop), first_day: first, duration: String(days) });
    const setRes = await jar.fetch(`${BASE}/ajaxmotor/checkmotor`, { method: 'POST', headers: xhr, body: form });
    let set: { data?: { responsecode?: number; message?: string } };
    try { set = await setRes.json(); } catch { throw new SourceError(ID, 'search call did not answer JSON'); }
    if (set.data?.responsecode !== 200) throw new SourceError(ID, `search refused: ${set.data?.message ?? 'unknown'}`);
    const html = await jar.text(`${BASE}/booking`, { headers: browserHeaders() });
    const offers: SourceOffer[] = [];
    for (const p of parsePacks(html)) {
      if (!p.boots || !LEVEL[p.name]) continue;
      offers.push({
        source: ID, ref: `${r.resort}-${r.shop}-${p.name}-${first}-${days}`, resortId: q.resortId, start: q.start, nights: q.nights,
        title: `Ski rental ${p.name}: skis, boots and poles (${LEVEL[p.name]})`,
        includes: ['gear'], pricePerPerson: p.price, currency: p.currency,
        url: `${BASE}/station-ski/${r.slug}`,
        note: `Web price for 1 adult, ${days} ski days from ${first}; adult men's range.`,
      });
    }
    return offers.sort((a, b) => a.pricePerPerson - b.pricePerPerson).slice(0, 12);
  },
};
export default source;
