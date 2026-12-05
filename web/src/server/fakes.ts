/** Stand-in deal sources for tests: fixed prices, no network. */
import { SourceError, type PartKey, type SearchQuery, type Source, type SourceOffer } from './sources/types';

/** A source that answers from a fixed price list and counts its searches. */
export function fake(id: string, resorts: string[], includes: PartKey[], price: number, currency: SourceOffer['currency'],
  extra: Partial<Source> & { fail?: boolean; liftM?: number } = {}): Source & { calls: SearchQuery[]; fail?: boolean } {
  const calls: SearchQuery[] = [];
  return {
    id, name: id, website: `${id}.example`, resorts, supplies: includes, calls, ...extra,
    async search(q) {
      calls.push(q);
      if (this.fail) throw new SourceError(id, 'site answered 403');
      if (!resorts.includes(q.resortId)) return [];
      return [{ source: id, ref: `${q.resortId}-a`, resortId: q.resortId, start: q.start, nights: q.nights, title: `${id} ${q.resortId}`,
        lodging: includes.includes('lodging') ? 'apartment' : undefined, includes, pricePerPerson: price, currency,
        url: `https://${id}.example/x`, ...(extra.liftM !== undefined ? { liftM: extra.liftM } : {}) }];
    },
  };
}

/** Club Med (package in shekels), a lodging site, flights, one lift pass, and a site that is down. Rates: 1 EUR = 4 shekels. */
export function fakeSources() {
  return [
    fake('clubmed', ['val-thorens'], ['flight', 'lodging', 'transfer', 'liftPass', 'food'], 9000, 'ILS', { supplierId: 'clubmed', liftM: 0 }),
    fake('sunweb', ['val-thorens', 'livigno'], ['lodging', 'liftPass'], 500, 'GBP', { supplierId: 'sunweb' }),
    fake('residence', ['val-thorens', 'la-plagne'], ['lodging'], 400, 'EUR'),
    fake('flights', ['val-thorens', 'la-plagne', 'livigno'], ['flight'], 300, 'EUR'),
    fake('pass', ['val-thorens'], ['liftPass'], 350, 'EUR'),
    fake('broken', ['val-thorens'], ['gear'], 100, 'EUR', { fail: true }),
  ];
}
