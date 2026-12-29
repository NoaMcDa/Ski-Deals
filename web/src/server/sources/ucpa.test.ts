import { beforeEach, describe, expect, it } from 'vitest';
import source, { forgetRecent } from './ucpa';
import { arrayIn } from './http';
import { SourceError } from './types';
import { replay } from './testing';
import list from './fixtures/ucpa-list.json?raw';
import detail from './fixtures/ucpa-detail.json?raw';

const q = { resortId: 'val-thorens', start: '2027-02-13', nights: 7, adults: 1, from: 'TLV' };
const recs = [{ match: '/api/products', body: list }, { match: '/api/product/', body: detail }];

describe('ucpa', () => {
  beforeEach(forgetRecent);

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

  it('reads a product once for all of a trip\'s start dates', async () => {
    const ctx = replay(recs);
    const first = await source.search(q, ctx);
    expect(await source.search(q, ctx)).toEqual(first);
    expect(await source.search({ ...q, start: '2027-02-21' }, ctx)).toEqual([]);
    expect(ctx.calls.filter((c) => c.url.includes('/api/product/'))).toHaveLength(1);
    expect(ctx.calls.filter((c) => c.url.includes('/api/products?'))).toHaveLength(3);
  });

  it('returns [] for a resort it does not sell', async () => {
    expect(await source.search({ ...q, resortId: 'zermatt' }, replay([]))).toEqual([]);
  });

  it('throws SourceError on a broken response', async () => {
    await expect(source.search(q, replay([{ match: '/api/products', body: '{"x":1}' }]))).rejects.toBeInstanceOf(SourceError);
    await expect(source.search(q, replay([recs[0]!, { match: '/api/product/', body: '{"x":1}' }]))).rejects.toBeInstanceOf(SourceError);
  });
});

describe('reading one array out of a large answer', () => {
  it('gives the same as parsing the whole text, whatever the strings hold', () => {
    const want = [{ a: 'x]"\\[', b: [1, [2]] }, 'é"', []];
    const text = JSON.stringify({ before: '"other":[', want, after: [{ c: ']' }] });
    expect(arrayIn(text, 'want')).toEqual(want);
    expect(arrayIn(JSON.stringify({ want }, null, 2), 'want')).toEqual(want);
  });

  it('gives null when it cannot be sure', () => {
    expect(arrayIn('{"x":1}', 'want')).toBeNull();
    expect(arrayIn('{"want":{"a":1}}', 'want')).toBeNull();
    expect(arrayIn('{"in":{"want":[1]},"want":[2]}', 'want')).toBeNull();
    expect(arrayIn('{"want":[1,2', 'want')).toBeNull();
  });
});
