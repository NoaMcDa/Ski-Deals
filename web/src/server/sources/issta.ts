/**
 * Issta ski (issta.co.il): Israeli travel agency selling ski packages with a flight from Tel Aviv.
 *
 * What the price covers: return flight from TLV with a 23 kg bag, hotel for the stay, transfers to the
 * hotel and a lift pass. The hotel pages list "included: flights, transfers to the hotel, ski pass;
 * not included: ski equipment, clothing, lessons", and the flight box says "transfers: included".
 * Food is in only when the card's board basis is half board, full board or all inclusive.
 *
 * Price meaning: each hotel card carries data-totalprice, the total for the whole party (roompax adt =
 * q.adults in one room); the card also shows "average price per person" = total / adults. We divide
 * the total by q.adults ourselves. Prices are in EUR (data-currency "€", and the departure calendar
 * says Currency 1 / "€").
 *
 * Endpoints: GET external.issta.co.il/products/api/ski/calendardates?destinationCode=XXX lists the
 * departure dates that have stock; we pick the one nearest q.start (within 1 day), then GET the
 * server-rendered www.issta.co.il/ski/results.aspx and read the hotel cards. The site matches a stay
 * whose return is on tdate or the day after, so tdate = departure + nights - 1 finds packages of
 * q.nights or one night less (Friday flights to Andorra come back on Thursday). 2 or 3 requests.
 * Only the first page of hotels is read; the site pages with /ski/getmoreresults past 10 hotels.
 */
import { parse } from 'node-html-parser';
import { photo, SourceError, type Currency, type PartKey, type Source, type SourceOffer, type SearchQuery, type SourceContext } from './types';
import { getJson, getText, parsePrice } from './http';
import { addDays } from '../../lib/dates';

const ID = 'issta';
const SITE = 'https://www.issta.co.il';
const API = 'https://external.issta.co.il/products/api/ski';

// Country and resort codes from /products/api/ski/destinations and /ski/resorts?countryCode=..
// Issta also sells Alpe d'Huez (ADH), Bansko, Borovets and Gudauri, which the app does not list.
const RESORTS: Record<string, { dcode: string; code: string }> = {
  'val-thorens': { dcode: 'FR', code: 'VTH' },
  'les-menuires': { dcode: 'FR', code: 'LMU' },
  tignes: { dcode: 'FR', code: 'TGF' },
  grandvalira: { dcode: 'AD', code: 'GVL' },
};

const CURRENCY: Record<string, Currency> = { '€': 'EUR', $: 'USD', '₪': 'ILS', '£': 'GBP' };

// Board basis as printed on the card (Hebrew).
const BOARD: [RegExp, string, boolean][] = [
  [/הכל כלול/, 'all inclusive', true],
  [/פנסיון מלא/, 'full board', true],
  [/חצי פנסיון/, 'half board', true],
  [/ארוחת[- ]?בוקר/, 'breakfast', false],
  [/לינה בלבד/, 'room only', false],
];

interface Calendar { Dates?: { Date?: string }[] | null }

const ddmmyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
const fromDdmmyyyy = (s: string) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000);

/** Departure dates with stock nearest to q.start, at most 1 day away (two on a tie). */
function nearestDepartures(cal: unknown, start: string): string[] {
  const dates = (cal as Calendar | null)?.Dates;
  if (dates === null) return [];
  if (!Array.isArray(dates)) throw new SourceError(ID, 'unexpected calendar response');
  const near = [...new Set(dates.map((d) => (d.Date ?? '').slice(0, 10)))]
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Math.abs(dayDiff(d, start)) <= 1);
  const best = Math.min(...near.map((d) => Math.abs(dayDiff(d, start))));
  return near.filter((d) => Math.abs(dayDiff(d, start)) === best).sort();
}

function parseResults(html: string, q: SearchQuery): SourceOffer[] {
  const root = parse(html);
  const cards = root.querySelectorAll('div.result[data-totalprice]');
  if (!cards.length) {
    if (root.querySelector('.message-box-noresults')) return [];
    const title = (root.querySelector('title')?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
    throw new SourceError(ID, `results page has neither hotels nor a no-results message (${html.length} characters${title ? `, titled "${title}"` : ''})`);
  }
  const out: SourceOffer[] = [];
  for (const card of cards) {
    const link = card.querySelector('h2.hotel-name a');
    const href = link?.getAttribute('href') ?? '';
    const total = parsePrice(card.getAttribute('data-totalprice') ?? '');
    const currency = CURRENCY[(card.getAttribute('data-currency') ?? '').trim()];
    if (!href || !(total > 0)) throw new SourceError(ID, 'hotel card without link or price');
    if (!currency) throw new SourceError(ID, `unknown currency "${card.getAttribute('data-currency')}"`);
    const u = new URL(href, SITE);
    const start = fromDdmmyyyy(u.searchParams.get('fdate') ?? '');
    const end = fromDdmmyyyy(u.searchParams.get('tdate') ?? '');
    if (!start || !end) throw new SourceError(ID, 'hotel link without dates');
    const boardText = card.querySelector('.board-basis-text')?.text ?? '';
    const board = BOARD.find(([re]) => re.test(boardText));
    const includes: PartKey[] = ['flight', 'lodging', 'transfer', 'liftPass'];
    if (board?.[2]) includes.push('food');
    const airline = card.querySelector('input.GA4-Attributes')?.getAttribute('data-product-item_brand')?.trim();
    out.push({
      ...photo(card.querySelector('.images-main-slider img')?.getAttribute('src')),
      source: ID,
      ref: `${card.getAttribute('data-hid')}-${u.searchParams.get('basisid') ?? ''}-${start}`,
      resortId: q.resortId,
      start,
      nights: dayDiff(end, start),
      title: (link?.getAttribute('title') ?? link?.text ?? '').trim(),
      lodging: board?.[1] ?? (boardText.replace(/[•\s]+/g, ' ').trim() || undefined),
      includes,
      pricePerPerson: Math.round(total / q.adults), partyPrice: total,
      currency,
      url: u.toString(),
      note: `flight from Tel Aviv${airline ? ` with ${airline}` : ''}, 23 kg bag, transfers and lift pass included`,
      room: { checked: true, text: `Issta priced this stay for ${q.adults} travelling together.` },
    });
  }
  return out;
}

async function searchDeparture(q: SearchQuery, ctx: SourceContext, dcode: string, code: string, dep: string) {
  const p = new URLSearchParams({
    dcode, resortcode: code, fdate: ddmmyy(dep), tdate: ddmmyy(addDays(dep, q.nights - 1)),
    'roompax[0].adt': String(q.adults), departurecitycode: 'TLV',
  });
  const page = () => getText(ctx, ID, `${SITE}/ski/results.aspx?${p}`, { headers: { 'accept-language': 'he-IL,he;q=0.9,en;q=0.8' } });
  try {
    return parseResults(await page(), q);
  } catch (e) {
    // Now and then the site answers a burst of searches with a page that has neither hotels nor
    // a no-results message; the same address read a moment later is complete. Read it once more.
    if (!(e instanceof SourceError) || !/neither hotels/.test(e.message)) throw e;
    await new Promise((r) => setTimeout(r, retry.waitMs));
    return parseResults(await page(), q);
  }
}

/** How long to wait before reading an incomplete results page again. Tests set it to 0. */
export const retry = { waitMs: 1500 };

const source: Source = {
  id: ID,
  name: 'Issta',
  website: 'issta.co.il',
  resorts: Object.keys(RESORTS),
  supplies: ['flight', 'lodging', 'transfer', 'liftPass', 'food'],
  supplierId: 'issta',
  async search(q, ctx) {
    const r = RESORTS[q.resortId];
    if (!r || q.from !== 'TLV' || q.adults < 1 || q.nights < 2) return [];
    const cal = await getJson(ctx, ID, `${API}/calendardates?destinationCode=${r.code}&from=null`);
    const best = new Map<string, SourceOffer>();
    for (const dep of nearestDepartures(cal, q.start)) {
      for (const o of await searchDeparture(q, ctx, r.dcode, r.code, dep)) {
        if ((best.get(o.ref)?.pricePerPerson ?? Infinity) > o.pricePerPerson) best.set(o.ref, o);
      }
    }
    return [...best.values()].sort((a, b) => a.pricePerPerson - b.pricePerPerson).slice(0, 12);
  },
};

export default source;
