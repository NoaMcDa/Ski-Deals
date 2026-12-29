/**
 * Ski Deal (skideal.co.il): Israeli tour operator selling week packages with a flight from Tel Aviv
 * (its own charter to Grenoble or Transavia to Lyon for France; other charters for Italy, Austria,
 * Andorra).
 *
 * Price meaning: each package row shows a "from" price in EUR per person, for the whole package,
 * at the occupancy the hotel's list states once for all its rows: "מחיר למבוגר בחדר זוגי" (per adult
 * in a double room, so 2) or "מחיר לאדם ע"ב 4 בדירה" (per person based on 4 in the apartment), etc.
 * The search takes no traveller count and each hotel has one occupancy, so the price is not
 * divided; when the stated occupancy differs from q.adults the offer's note says so. A quote for
 * other party sizes exists only behind the site's order form (name, phone, email), not used here.
 * Included, per the hotel's own "הרכב החבילה" list: flight with taxes, transfers, the nights, a
 * 6-day lift pass, and for some hotels half or full board (read per hotel). Rental gear is not.
 *
 * Endpoint: POST https://www.skideal.co.il/wp-json/skideal/v1/vacation-query-packages (form) with
 * sites=<resort ids from GET /wp-json/skideal/v1/sites?website=1> and a date range. It answers
 * {status, data:{html}} with up to 12 hotels per page; the hotel's date list carries every row of its
 * season, so rows are filtered here. Departures are weekly (mostly Saturdays): we keep the row
 * starting within one day of q.start with q.nights nights. 1 request, more only past 12 hotels.
 */
import { parse, type HTMLElement } from 'node-html-parser';
import { photo, SourceError, type PartKey, type Source, type SourceOffer, type SearchQuery, type SourceContext } from './types';
import { getJson, parsePrice } from './http';
import { addDays, daysBetween } from '../../lib/dates';

const ID = 'skideal';
const SITE = 'https://www.skideal.co.il';
const API = `${SITE}/wp-json/skideal/v1/vacation-query-packages`;
const PAGE_SIZE = 12;

// Ids from GET /wp-json/skideal/v1/sites?website=1 (5 Dec 2026). Not sold: la-plagne, val-gardena
// ("Sella Ronda" there is Campitello in Val di Fassa), soelden, zermatt. Grandvalira is sold as its
// Pas de la Casa and Canillo sectors. Les Menuires and Livigno had no dated rows on 5 Dec 2026.
const SITES: Record<string, number[]> = {
  'val-thorens': [1715],
  'les-menuires': [18988],
  tignes: [9334],
  cervinia: [32179],
  livigno: [11950],
  ischgl: [1381],
  'st-anton': [2179],
  grandvalira: [2254, 28039],
};

interface Odyssey { date?: string; endDate?: string; name?: string; internalId?: number | string }

const israelHour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23' });
/** Midnight in Israel as the site serialises it: 2027-02-12T22:00:00.000Z in winter (UTC+2), 21:00 from late March (UTC+3). */
const israelMidnight = (d: string) => {
  const winter = `${addDays(d, -1)}T22:00:00.000Z`;
  return israelHour.format(new Date(winter)) === '00' ? winter : `${addDays(d, -1)}T21:00:00.000Z`;
};
/** "20/02/2027" to "2027-02-20". */
const fromDmy = (s = '') => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };

/** What the hotel's package list says is in the price. */
function contents(items: string[]): { includes: PartKey[]; board: string } {
  const has = (re: RegExp) => items.some((t) => re.test(t));
  const includes: PartKey[] = [];
  if (has(/טיס/)) includes.push('flight');
  if (has(/העברות/)) includes.push('transfer');
  if (has(/לילות/)) includes.push('lodging');
  if (has(/סקי.?פס|ski.?pass/i)) includes.push('liftPass');
  const full = has(/ארוח[^.]{0,20}צהריים[^.]{0,10}ערב|פנסיון מלא|הכל כלול/);
  const half = full || has(/ארוח[^.]{0,20}ערב|חצי פנסיון/);
  if (half) includes.push('food');
  const board = full ? 'full board' : half ? 'half board' : has(/ארוח\S*\s+בוקר/) ? 'breakfast' : '';
  return { includes, board };
}

/** People the stated price assumes: "בחדר זוגי" is 2, "ע"ב 4 בדירה" is 4, "בחדר ל-3" is 3. */
function occupancy(sub: string): number | undefined {
  if (/זוגי/.test(sub)) return 2;
  const m = /ע["״]ב\s*(\d+)|ל-?\s*(\d+)/.exec(sub);
  return m ? Number(m[1] ?? m[2]) : undefined;
}

async function page(q: SearchQuery, ctx: SourceContext, sites: number[], n: number): Promise<HTMLElement> {
  const form = new URLSearchParams({
    budget: '0,100000',
    sites: sites.join(','),
    all_selected: 'false',
    date: JSON.stringify({ start: israelMidnight(addDays(q.start, -2)), end: israelMidnight(addDays(q.start, 2)) }),
    types: JSON.stringify({ week: true, weekend: true, weekday: true }),
    custom: '1',
    page: String(n),
    sort_price: '-1',
    sort_rating: '-1',
  });
  const res = await getJson<{ data?: { html?: unknown } }>(ctx, ID, API, { body: form, headers: { origin: SITE, referer: `${SITE}/` } });
  const html = res?.data?.html;
  if (typeof html !== 'string' || !html.includes('hotel-grid')) throw new SourceError(ID, 'answer has no hotel grid');
  return parse(html);
}

async function search(q: SearchQuery, ctx: SourceContext): Promise<SourceOffer[]> {
  const sites = SITES[q.resortId];
  if (!sites || q.from !== 'TLV' || q.nights < 1) return [];
  const offers = new Map<string, SourceOffer>();
  for (let n = 1; n <= 3; n++) {
    const root = await page(q, ctx, sites, n);
    const cards = root.querySelectorAll('.hotel-grid-item');
    for (const card of cards) {
      const hid = card.querySelector('.available-dates')?.getAttribute('data-hotel');
      const link = card.querySelector('a.item-block')?.getAttribute('href') ?? '';
      const name = card.querySelector('.item-name')?.text.trim() ?? '';
      const dates = root.querySelector(`.hotel-packages-modal-${hid}`);
      const list = root.querySelector(`.hotel-contents-modal-${hid}`);
      if (!hid || !dates || !list) throw new SourceError(ID, 'hotel card without its date or contents list');
      const sub = dates.querySelector('.sub-title')?.text.trim() ?? '';
      const { includes, board } = contents(list.querySelectorAll('.package-list li').map((li) => li.text));
      if (!includes.includes('flight') || !includes.includes('lodging')) continue;
      const people = occupancy(sub);
      const apartment = /דיר/.test(sub);
      let best: { o: Odyssey; start: string; price: number; diff: number } | undefined;
      for (const row of dates.querySelectorAll('.package-item')) {
        let o: Odyssey;
        try { o = JSON.parse(row.querySelector('[data-odyssey]')?.getAttribute('data-odyssey') ?? '') as Odyssey; } catch { throw new SourceError(ID, 'unreadable data-odyssey'); }
        const start = fromDmy(o.date);
        const end = fromDmy(o.endDate);
        if (!start || !end) throw new SourceError(ID, 'package row without dates');
        const diff = Math.abs(daysBetween(q.start, start));
        if (diff > 1 || daysBetween(start, end) !== q.nights) continue;
        const price = parsePrice(row.querySelector('.package-price .price span')?.text ?? '');
        if (!(price > 0)) continue;
        if (!best || diff < best.diff || (diff === best.diff && price < best.price)) best = { o, start, price, diff };
      }
      if (!best) continue;
      const basis = people === undefined ? `occupancy as the site states it: "${sub}"`
        : people === q.adults ? `${people} sharing` : `${people} sharing the ${apartment ? 'apartment' : 'room'}, not ${q.adults}; the site quotes other party sizes only on request`;
      const ref = String(best.o.internalId ?? `${hid}-${best.start}`);
      offers.set(ref, {
        source: ID,
        ref,
        resortId: q.resortId,
        start: best.start,
        nights: q.nights,
        title: (best.o.name ? parse(best.o.name).text : name).trim(),
        lodging: [apartment ? 'apartment' : 'hotel', board].filter(Boolean).join(', '),
        includes,
        pricePerPerson: best.price,
        currency: 'EUR',
        url: link.startsWith('https://') ? link : SITE,
        note: `"From" price per person, based on ${basis}.`,
        room: { checked: false, text: `Ski Deal does not say what is free${people ? `; its price is for ${people} sharing the ${apartment ? 'apartment' : 'room'}` : ''}.` },
        // The hotel's description on the card sometimes says "ski in\out".
        ...(/ski[- ]?in\s*[\\/&,-]*\s*(?:ski[- ]?)?out/i.test(card.text) ? { liftM: 0 } : {}),
        ...photo(/url\(\s*['"]?([^'")]+)/.exec(card.querySelector('.item-thumbnail-image')?.getAttribute('style') ?? '')?.[1]),
      });
    }
    if (cards.length < PAGE_SIZE) break;
  }
  return [...offers.values()].sort((a, b) => a.pricePerPerson - b.pricePerPerson).slice(0, 12);
}

const source: Source = {
  id: ID,
  name: 'Ski Deal',
  website: 'skideal.co.il',
  resorts: Object.keys(SITES),
  supplies: ['flight', 'transfer', 'lodging', 'liftPass', 'food'],
  supplierId: 'skideal',
  search,
};

export default source;
