import { describe, expect, it } from 'vitest';
import source from './travelski';
import { SourceError } from './types';
import { replay } from './testing';
import body from './fixtures/travelski.json?raw';

const q = { resortId: 'val-thorens', start: '2027-02-13', nights: 7, adults: 2, from: 'TLV' };
const empty = '{"totalProducts":0,"pageIndex":0,"pageCount":0,"pageSize":100}';

describe('travelski', () => {
  it('parses offers, per person from the room total, cheapest first', async () => {
    const ctx = replay([{ match: '/se/search/product', method: 'POST', body }]);
    const offers = await source.search(q, ctx);
    // pricePerLogement / 2 adults, not the API's pricePerPerson (which divides by the room's capacity).
    expect(offers.map((o) => o.pricePerPerson)).toEqual([1736, 2019, 2885, 4658]);
    expect(offers[0]).toMatchObject({
      source: 'travelski', ref: '177864-2027-02-13', start: '2027-02-13', nights: 7, currency: 'GBP',
      title: "Résidence le Chamois d'Or 3*", includes: ['lodging', 'liftPass'], liftM: 0,
    });
    expect(offers[0]!.url).toBe('https://www.uk.travelski.com/residence/location/residence-le-chamois-d-or-3-177864#packCode=PF&prest_id_source=825136&BeginDate=13/02/2027&EndDate=20/02/2027&dated=1');
    expect(offers[1]!.includes).toEqual(['lodging', 'liftPass', 'food']);
    expect(offers[2]!.liftM).toBe(50);
    expect(ctx.calls).toHaveLength(1);
    const sent = JSON.parse(ctx.calls[0]!.body);
    expect(sent).toMatchObject({ engineId: 124, beginDate: '2027-02-13', endDate: '2027-02-20', station: [23], packages: ['PF', 'PFP'] });
    expect(sent.capacity[0]).toBe(2);
  });

  it('tries a day either side when the dates have nothing, then returns []', async () => {
    const ctx = replay([{ match: '/se/search/product', body: empty }]);
    expect(await source.search(q, ctx)).toEqual([]);
    expect(ctx.calls.map((c) => JSON.parse(c.body).beginDate)).toEqual(['2027-02-13', '2027-02-14', '2027-02-12']);
  });

  it('returns [] for a resort it does not sell', async () => {
    const ctx = replay([]);
    expect(await source.search({ ...q, resortId: 'zermatt' }, ctx)).toEqual([]);
    expect(ctx.calls).toHaveLength(0);
  });

  it('throws SourceError on a broken response', async () => {
    await expect(source.search(q, replay([{ match: '/se/search/product', body: '{"message":"x"}' }]))).rejects.toBeInstanceOf(SourceError);
    await expect(source.search(q, replay([{ match: '/se/search/product', body: 'Forbidden', status: 403 }]))).rejects.toBeInstanceOf(SourceError);
  });
});
