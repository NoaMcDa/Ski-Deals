import { describe, expect, it } from 'vitest';
import source from './ucpa';
import { SourceError } from './types';
import { replay } from './testing';
import list from './fixtures/ucpa-list.json?raw';
import detail from './fixtures/ucpa-detail.json?raw';

const q = { resortId: 'val-thorens', start: '2027-02-13', nights: 7, adults: 1, from: 'TLV' };
const recs = [{ match: '/api/products', body: list }, { match: '/api/product/', body: detail }];

describe('ucpa', () => {
  it('uses the dated price, not the season from price', async () => {
    const ctx = replay(recs);
    const offers = await source.search(q, ctx);
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({
      ref: 'product_rdd_2828:2027-02-14', start: '2027-02-14', nights: 6, pricePerPerson: 1150, currency: 'EUR',
      includes: ['lodging', 'food', 'liftPass', 'gear'],
    });
    expect(ctx.calls).toHaveLength(2);
    expect(decodeURIComponent(ctx.calls[0]!.url)).toContain('"destination_center":["val-thorens"]');
  });

  it('says how many places are left, and reports a date with fewer places than adults as having no room', async () => {
    const [one] = await source.search(q, replay(recs));
    expect(one!.room).toEqual({ checked: true, text: 'UCPA has 1 place left.' });
    const two = await source.search({ ...q, adults: 2 }, replay(recs));
    expect(two.map((o) => [o.ref, o.noRoom, o.room])).toEqual([['product_rdd_2828:2027-02-14', '1 place left, 2 needed', undefined]]);
  });

  it('returns [] for a resort it does not sell', async () => {
    expect(await source.search({ ...q, resortId: 'zermatt' }, replay([]))).toEqual([]);
  });

  it('throws SourceError on a broken response', async () => {
    await expect(source.search(q, replay([{ match: '/api/products', body: '{"x":1}' }]))).rejects.toBeInstanceOf(SourceError);
    await expect(source.search(q, replay([recs[0]!, { match: '/api/product/', body: '{"x":1}' }]))).rejects.toBeInstanceOf(SourceError);
  });
});
