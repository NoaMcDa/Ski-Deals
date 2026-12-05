import { describe, expect, it } from 'vitest';
import source from './liftpass-paradiski';
import { replay } from './testing';
import { SourceError } from './types';
import body from './fixtures/liftpass-paradiski.json?raw';

const q = { resortId: 'la-plagne', start: '2027-02-13', nights: 7, adults: 2, from: 'TLV' };
const rec = (b: string) => replay([{ match: '/api/catalog', body: '{}' }, { match: '/api/product-offers', method: 'POST', body: b }]);

describe('liftpass-paradiski', () => {
  it('returns the La Plagne and Paradiski passes in euros', async () => {
    const ctx = rec(body);
    const offers = await source.search(q, ctx);
    expect(offers.map((o) => o.pricePerPerson)).toEqual([370, 412]);
    expect(offers[1]).toMatchObject({ currency: 'EUR', includes: ['liftPass'], title: expect.stringContaining('Paradiski') });
    const sent = JSON.parse(ctx.calls[1]!.body);
    expect(sent.startDate).toBe('2027-02-14');
    expect(sent.commercialValidityId).toBe('6J');
  });

  it('returns [] for an unsupported resort and for an empty answer', async () => {
    expect(await source.search({ ...q, resortId: 'zermatt' }, rec(body))).toEqual([]);
    expect(await source.search(q, rec('{}'))).toEqual([]);
  });

  it('throws SourceError on a broken response', async () => {
    await expect(source.search(q, rec('<html>'))).rejects.toBeInstanceOf(SourceError);
    await expect(source.search(q, rec('{"a":1}'))).rejects.toBeInstanceOf(SourceError);
  });
});
