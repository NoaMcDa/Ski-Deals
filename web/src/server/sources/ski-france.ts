/**
 * Ski France (skifrance.co.uk): UK site of the Madame Vacances group, self-catered apartments
 * and chalets in French resorts.
 *
 * Endpoints: GET /ajax/calendar.php?id_lieu=<id>&total_months=24 lists the arrival dates that can
 * be sold (JSON); GET /search/?id=<id>&id_lieu=<id>&force_date=1&date_debut=DD/MM/YYYY&date_fin=...
 * returns server-rendered HTML result cards. Dates must be DD/MM/YYYY.
 *
 * Price: the card's shown price, e.g. "£3,477 / accom.", in GBP for the whole apartment or chalet
 * for the stay (the same number comes back for 2 or 4 people). Lodging only. We divide by
 * q.adults. The card's data-prix attribute is a higher, pre-discount figure and is not used.
 */
import { parse, type HTMLElement } from 'node-html-parser';
import { addDays, daysBetween } from '../../lib';
import { browserHeaders, getJson, getText, parsePrice } from './http';
import { photo, SourceError, type SearchQuery, type Source, type SourceOffer } from './types';

const ID = 'ski-france';
const SITE = 'https://www.skifrance.co.uk';

/**
 * Our resort id to the site's place id (id_category on the resort page
 * /holiday-rentals/france/alps/<slug>/). The site has a Tignes page but it lists no property,
 * and /les-menuires/ redirects to the 3 Valleys page; no other of our resorts is sold.
 */
const PLACES: Record<string, number> = {
  'val-thorens': 172,
  'la-plagne': 138,
};

const NOTHING = 'nothing seems to be available';

const isoToSite = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const siteToIso = (d: string) => `${d.slice(6, 10)}-${d.slice(3, 5)}-${d.slice(0, 2)}`;

/** The query start if it is a sellable arrival day, else the day before or after; null if none. */
export function pickArrival(start: string, sellable: readonly string[]): string | null {
  const set = new Set(sellable);
  return [start, addDays(start, -1), addDays(start, 1)].find((d) => set.has(d)) ?? null;
}

function toOffer(card: HTMLElement, q: SearchQuery): SourceOffer | null {
  const link = card.querySelector('.loc-etab-desc div.bold a');
  const title = link?.text.replace(/\s+/g, ' ').trim();
  const priceEl = card.querySelector('.price-etab-block');
  const ref = /carte_(\d+)/.exec(card.querySelector('[id^="carte_"]')?.id ?? '')?.[1];
  if (!link || !title || !priceEl || !ref) throw new SourceError(ID, 'result card without title, price or id');

  const priceText = priceEl.text.replace(/\s+/g, ' ').trim();
  const amount = parsePrice(priceText.split('/')[0] ?? '');
  if (!(amount > 0)) throw new SourceError(ID, `unreadable price "${priceText}"`);
  // "/ accom." is for the whole unit. Any other wording has not been seen; skip rather than guess.
  if (!/\/\s*accom/i.test(priceText)) return null;

  const kind = (card.getAttribute('class') ?? '').split(/\s+/)[1] ?? '';
  // Hotels on this group's sites can include meals; we only claim lodging, so leave them out.
  if (/hotel/i.test(kind)) return null;

  // "from sat 20/02/2027 to sat 27/02/2027" next to the price.
  const dates = /from\s+\w+\s+(\d\d\/\d\d\/\d{4})\s*to\s+\w+\s+(\d\d\/\d\d\/\d{4})/.exec(card.text);
  if (!dates?.[1] || !dates[2]) throw new SourceError(ID, 'result card without dates');
  const start = siteToIso(dates[1]);
  const nights = daysBetween(start, siteToIso(dates[2]));

  const href = link.getAttribute('href') ?? '';
  return {
    ...photo(/url\(\s*['"]?([^'")]+)/.exec(card.querySelector('.slide-home')?.getAttribute('style') ?? '')?.[1]),
    source: ID,
    ref,
    resortId: q.resortId,
    start,
    nights,
    title,
    lodging: kind ? `self-catered ${kind}` : undefined,
    includes: ['lodging'],
    pricePerPerson: Math.round((amount / q.adults) * 100) / 100, partyPrice: amount,
    currency: 'GBP',
    url: new URL(href, SITE).toString(),
    // The card's filter classes: "ski-in-ski-out" or "direct-access-to-ski-pistes".
    liftM: /\b(ski-in-ski-out|direct-access-to-ski-pistes)\b/.test(card.getAttribute('class') ?? '') ? 0 : undefined,
    note: `From-price for the whole ${kind || 'unit'}, shared by ${q.adults}; the cheapest unit may sleep many more.`,
    room: { checked: false, text: `Ski France shows the price of its cheapest ${kind || 'unit'} here and does not say how many it sleeps.` },
  };
}

const source: Source = {
  id: ID,
  name: 'Ski France',
  website: 'skifrance.co.uk',
  resorts: Object.keys(PLACES),
  supplies: ['lodging'],
  async search(q, ctx) {
    const place = PLACES[q.resortId];
    if (!place) return [];
    const headers = browserHeaders();

    const cal = await getJson<{ avalaible_days?: string[] }>(ctx, ID, `${SITE}/ajax/calendar.php?id_lieu=${place}&total_months=24`, {
      headers: { 'x-requested-with': 'XMLHttpRequest', referer: `${SITE}/` },
    });
    if (!Array.isArray(cal.avalaible_days)) throw new SourceError(ID, 'calendar answer changed shape');
    const arrival = pickArrival(q.start, cal.avalaible_days);
    if (!arrival) return [];

    const p = new URLSearchParams({
      id_lieu: String(place), total_months: '24', id: String(place), id2: '', callcenter: '', force_date: '1',
      date_debut: isoToSite(arrival), date_fin: isoToSite(addDays(arrival, q.nights)), nbp: String(q.adults),
    });
    const html = await getText(ctx, ID, `${SITE}/search/?${p}`, { headers });
    const from = html.indexOf('id="mixItUp"');
    if (from < 0) throw new SourceError(ID, 'search page has no result list');
    const end = html.indexOf('</section>', from);
    const list = html.slice(from, end < 0 ? undefined : end);
    // The page's markup is unbalanced enough that parsing the whole list loses the cards, so each
    // card is cut out at its opening tag and parsed on its own.
    const cards = list.split('<div class="mix ').slice(1).map((chunk) => parse(`<div class="mix ${chunk}`).querySelector('div.mix'));
    if (!cards.length) {
      if (list.includes(NOTHING)) return [];
      throw new SourceError(ID, 'search page has neither results nor the empty message');
    }

    const seen = new Set<string>();
    const offers: SourceOffer[] = [];
    for (const card of cards) {
      if (!card) throw new SourceError(ID, 'unreadable result card');
      const o = toOffer(card, q);
      if (!o || seen.has(o.ref)) continue;
      seen.add(o.ref);
      offers.push(o);
    }
    return offers.sort((a, b) => a.pricePerPerson - b.pricePerPerson).slice(0, 12);
  },
};

export default source;
