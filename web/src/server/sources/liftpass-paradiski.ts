/**
 * La Plagne and Paradiski adult lift passes, from the official La Plagne shop
 * (skipass-laplagne.com, a single-page shop that also sells the Paradiski area pass).
 * Price: one adult, whole pass for (nights - 1) consecutive ski days starting the day after
 * the first night, in EUR (the API gives euro cents; netPrice is the pass only, without the
 * optional insurance and card extras). Per person, so not scaled by q.adults.
 * Endpoint: POST /api/product-offers, one JSON request after one GET /api/catalog that picks
 * up the CDN cookies. Two requests per search.
 */
import type { IsoDate } from '../../lib';
import { CookieJar, browserHeaders } from './http';
import { SourceError, type Source, type SourceOffer } from './types';

const ID = 'liftpass-paradiski';
const ORIGIN = 'https://www.skipass-laplagne.com';
const AGE = 35;

/** domainId in the shop's answer: LP is La Plagne only, PK is the whole Paradiski area. */
const DOMAINS: Record<string, string> = { LP: 'La Plagne lift pass', PK: 'Paradiski lift pass' };

interface Offer {
  offerType?: string;
  domainId?: string;
  validityId?: string;
  startDate?: string;
  packs?: { productPerUser?: { productId?: number; netPrice?: number }[] }[];
}

function addDay(iso: string): IsoDate {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10) as IsoDate;
}

const source: Source = {
  id: ID,
  name: 'La Plagne / Paradiski lift pass',
  website: 'skipass-laplagne.com',
  resorts: ['la-plagne'],
  supplies: ['liftPass'],
  async search(q, ctx) {
    if (!this.resorts.includes(q.resortId)) return [];
    const days = q.nights - 1;
    if (days < 1) return [];
    const first = addDay(q.start);
    const jar = new CookieJar(ctx, ID);
    const headers = browserHeaders({ origin: ORIGIN, accept: 'application/json' });
    await jar.fetch(`${ORIGIN}/api/catalog`, { headers }).then((r) => r.body?.cancel());
    const text = await jar.text(`${ORIGIN}/api/product-offers?lang=en`, {
      method: 'POST',
      headers,
      body: {
        participants: [{ age: AGE, requestUserId: '1' }],
        activityId: 'SKI', validityId: '', commercialValidityId: `${days}J`,
        startDate: first, searchUpsell: false, searchSimulated: false,
      },
    });
    let json: { OFFER?: { configurations?: { offers?: Offer[] }[] } };
    try {
      json = JSON.parse(text);
    } catch {
      throw new SourceError(ID, 'shop did not answer JSON');
    }
    // An empty object means this duration is not sold for these dates.
    if (!json.OFFER) {
      if (Object.keys(json).length === 0) return [];
      throw new SourceError(ID, 'unexpected response shape');
    }
    const offers: SourceOffer[] = [];
    const seen = new Set<string>();
    for (const cfg of json.OFFER.configurations ?? []) {
      for (const o of cfg.offers ?? []) {
        const title = DOMAINS[o.domainId ?? ''];
        const u = o.packs?.[0]?.productPerUser?.[0];
        if (o.offerType !== 'OFFER' || !title || !u?.netPrice || o.validityId !== `${days}J`) continue;
        const ref = `${o.domainId}-${u.productId ?? o.validityId}-${first}`;
        if (seen.has(ref)) continue;
        seen.add(ref);
        offers.push({
          source: ID, ref, resortId: q.resortId, start: q.start, nights: q.nights,
          title: `${title}, ${days} days, adult`,
          includes: ['liftPass'],
          pricePerPerson: u.netPrice / 100,
          currency: 'EUR',
          url: `${ORIGIN}/en`,
          note: `Adult, ${days} consecutive ski days from ${first}`,
        });
      }
    }
    return offers.sort((a, b) => a.pricePerPerson - b.pricePerPerson).slice(0, 12);
  },
};

export default source;
