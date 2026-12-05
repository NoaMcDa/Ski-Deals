import { describe, expect, it } from 'vitest';
import source from './liftpass-3vallees';
import { replay } from './testing';
import { SourceError } from './types';
import body from './fixtures/liftpass-3vallees.json?raw';

const q = { resortId: 'val-thorens', start: '2027-02-13', nights: 7, adults: 2, from: 'TLV' };

describe('liftpass-3vallees', () => {
  it('returns both passes for val-thorens, cheapest first', async () => {
    const ctx = replay([{ match: 'GetSelecteurResults', method: 'POST', body }]);
    const offers = await source.search(q, ctx);
    expect(offers.map((o) => o.pricePerPerson)).toEqual([367.5, 421]);
    expect(offers[0]).toMatchObject({ currency: 'EUR', includes: ['liftPass'], start: '2027-02-13', nights: 7 });
    const sent = JSON.parse(ctx.calls[0]!.body);
    expect(sent.objSelecteurSelection.strOrderItem_ValidFrom).toBe('14/02/2027');
    expect(sent.objSelecteurSelection.intValidityCategory_typageQte).toBe(6);
  });

  it('returns only the 3 Vallees pass for les-menuires', async () => {
    const offers = await source.search({ ...q, resortId: 'les-menuires' }, replay([{ match: 'GetSelecteurResults', body }]));
    expect(offers.map((o) => o.pricePerPerson)).toEqual([421]);
  });

  it('returns [] for an unsupported resort', async () => {
    expect(await source.search({ ...q, resortId: 'zermatt' }, replay([]))).toEqual([]);
  });

  it('throws SourceError on a broken response', async () => {
    await expect(source.search(q, replay([{ match: 'GetSelecteurResults', body: '{"x":1}' }]))).rejects.toBeInstanceOf(SourceError);
  });
});
