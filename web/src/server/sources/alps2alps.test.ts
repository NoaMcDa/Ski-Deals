import { describe, expect, it } from 'vitest';
import source from './alps2alps';
import { replay } from './testing';
import { SourceError } from './types';
import body from './fixtures/alps2alps.json?raw';

const q = { resortId: 'val-thorens', start: '2027-02-14', nights: 7, adults: 2, from: 'TLV' };

describe('alps2alps', () => {
  it('splits the vehicle price between adults and keeps the cheapest two', async () => {
    const ctx = replay([{ match: 'transfer-options', body }]);
    const offers = await source.search(q, ctx);
    expect(offers).toHaveLength(2);
    expect(offers[0]).toMatchObject({ includes: ['transfer'], pricePerPerson: 486.88, currency: 'EUR', start: '2027-02-14', nights: 7 });
    expect(offers[0]!.pricePerPerson).toBeLessThanOrEqual(offers[1]!.pricePerPerson);
    expect(ctx.calls[0]!.url).toContain('from=airport-1');
    expect(ctx.calls[0]!.url).toContain('return_date=2027-02-21');
  });
  it('returns [] for an unsupported resort', async () => {
    expect(await source.search({ ...q, resortId: 'val-gardena' }, replay([]))).toEqual([]);
  });
  it('throws SourceError on a broken response', async () => {
    await expect(source.search(q, replay([{ match: 'transfer-options', body: '{"x":1}' }]))).rejects.toBeInstanceOf(SourceError);
  });
});
