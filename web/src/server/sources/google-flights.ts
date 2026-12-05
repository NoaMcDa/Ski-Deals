/**
 * Google Flights: round-trip flights from the departure airport to the resort's airport.
 *
 * Google only shows prices to a real browser, and it flags a network address that calls its
 * internal endpoint directly (about 20 such calls got a home network marked "unusual traffic"
 * for hours). So this source is never called from the server. A collector that runs outside
 * Cloudflare (web/scripts/collect-flights.mjs) opens the ordinary search page in an installed
 * browser, one search at a time with pauses, reads the result rows off the page and posts them
 * to the server, where `parse` below turns them into offers. This is the approach of the
 * owner's price watcher (london.py), which has read Google Flights this way daily.
 *
 * Price: as the page shows it for one adult, round trip, economy, in US dollars (`curr=USD`).
 * Each row is an outbound flight with a "round trip" price; the return is picked on Google.
 */
import { addDays } from '../../lib';
import { RESORT_AIRPORT, SourceError, type BrowserSearch, type Source, type SourceOffer, type SearchQuery } from './types';

const ID = 'google-flights';
const MAX_OFFERS = 5;

const TIME = /^\d{1,2}:\d{2}\s?[AP]M(\+\d)?$/;
const PRICE = /^\$([\d,]+)$/;

/** The search page for a person, and for the collector: the dates and airports in plain words. */
export function searchUrl(q: SearchQuery): string {
  const to = RESORT_AIRPORT[q.resortId] ?? '';
  const words = `Flights to ${to} from ${q.from} on ${q.start} through ${addDays(q.start, q.nights)}`;
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(words)}&hl=en&curr=USD`;
}

/**
 * Result rows (each <li>'s innerText) -> offers, cheapest first.
 * Each result appears twice on the page: a short form split by newlines, which is parsed, and a
 * long run-together form, used only to see the "no overhead bin" note.
 */
export function parseRows(texts: string[], q: SearchQuery): SourceOffer[] {
  const to = RESORT_AIRPORT[q.resortId];
  if (!to) return [];
  const url = searchUrl(q);
  const longForms = texts.filter((t) => !t.trim().includes('\n'));
  const best = new Map<string, SourceOffer>();
  for (const t of texts) {
    const parts = t.split('\n').map((p) => p.trim()).filter(Boolean);
    if (parts.length < 8 || !TIME.test(parts[0]!)) continue;
    const dash = parts.indexOf('–');
    if (dash < 0) continue;
    const arrive = parts[dash + 1], rawAirline = parts[dash + 2], duration = parts[dash + 3];
    const route = parts.find((p) => /^[A-Z]{3}–[A-Z]{3}$/.test(p));
    const stopText = parts.find((p) => p === 'Nonstop' || /^\d+ stops?$/.test(p));
    const priceText = parts.find((p) => PRICE.test(p));
    if (!arrive || !rawAirline || !duration || !route || !stopText || !priceText) continue;
    // Keep only flights on the asked route; a search can also list nearby airports.
    if (route !== `${q.from}–${to}`) continue;
    const stops = stopText === 'Nonstop' ? 0 : Number(stopText.split(' ')[0]);
    const via = stops ? (/\b([A-Z]{3})$/.exec(parts[parts.indexOf(stopText) + 1] ?? '')?.[1] ?? '') : '';
    const price = Number(PRICE.exec(priceText)![1]!.replace(/,/g, ''));
    const airline = rawAirline.replace(/Operated by.*$/, '').trim();
    const depart = parts[0]!;
    const noCabinBag = longForms.some((lf) => lf.startsWith(depart) && lf.includes(airline) && lf.includes(priceText) && lf.includes('overhead bin'));
    const ref = `${depart}|${airline}|${stops}`.replace(/\s+/g, '');
    const prev = best.get(ref);
    if (prev && prev.pricePerPerson <= price) continue;
    best.set(ref, {
      source: ID, ref, resortId: q.resortId, start: q.start, nights: q.nights,
      title: `${airline}, ${stops === 0 ? 'direct' : `${stops} stop${stops > 1 ? 's' : ''}${via ? ` via ${via}` : ''}`}`,
      includes: ['flight'], pricePerPerson: price, currency: 'USD', url,
      note: `Outbound ${depart} to ${arrive}, ${duration}; round-trip price for one adult${noCabinBag ? ', no cabin bag' : ''}`,
    });
  }
  return [...best.values()].sort((a, b) => a.pricePerPerson - b.pricePerPerson).slice(0, MAX_OFFERS);
}

const browser: BrowserSearch = {
  url: searchUrl,
  // Runs in the page: the text of every list item that carries a round-trip price.
  rowsScript: String.raw`[...document.querySelectorAll('li')].map(l => l.innerText).filter(t => /\$[\d,]+/.test(t) && t.includes('round trip'))`,
  readyText: ['departing flights', 'went wrong', 'No results'],
  blockedText: ['unusual traffic', 'not a robot'],
  parse: parseRows,
};

const source: Source = {
  id: ID,
  name: 'Google Flights',
  website: 'google.com/travel/flights',
  resorts: Object.keys(RESORT_AIRPORT),
  supplies: ['flight'],
  browser,
  // One page every 20 seconds at most and 40 a day, answers kept for a day, and a long stop after
  // any robot check: 1 day, then 3, then 7.
  limits: { minGapMs: 20_000, perDay: 40, freshMs: 24 * 3600_000, cooldownMs: [24 * 3600_000, 72 * 3600_000, 7 * 24 * 3600_000] },
  async search() {
    throw new SourceError(ID, 'read by the browser collector, not by the server');
  },
};

export default source;
