import { describe, expect, it } from 'vitest';
import source from './clubmed';
import { SourceError } from './types';
import { replay } from './testing';
import priced from './fixtures/clubmed.json?raw';
import noSale from './fixtures/clubmed-nosale.json?raw';

// Recorded 5 Dec 2026: Tignes, 2 adults. Saturday 13 Feb is not sold; Sunday 14 Feb is.
const q = { resortId: 'tignes', start: '2027-02-13', nights: 7, adults: 2, from: 'TLV' };

describe('clubmed', () => {
  it('moves to the next sellable day and divides the party total', async () => {
    const ctx = replay([
      { match: 'start=2027-02-13', body: noSale },
      { match: 'start=2027-02-14', body: priced },
    ]);
    const offers = await source.search(q, ctx);
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({
      source: 'clubmed', ref: 'TIGC_WINTER-C2', resortId: 'tignes', start: '2027-02-14', nights: 7,
      pricePerPerson: 4603, currency: 'EUR', title: 'Club Med Tignes',
      includes: ['flight', 'transfer', 'lodging', 'liftPass', 'food'],
    });
    expect(offers[0]!.url).toBe(
      'https://www.clubmed.co.il/r/tignes/w?departure_city=TLV&start_date=2027-02-14&end_date=2027-02-21&adults=2&children=0',
    );
    expect(ctx.calls).toHaveLength(2);
    const sent = JSON.parse(ctx.calls[1]!.body);
    expect(sent.variables).toMatchObject({ id: 'TIGC_WINTER', options: { adults: 2, startDate: '2027-02-14', endDate: '2027-02-21', departureCity: 'TLV' } });
  });

  it('returns [] when no day within one of the start is sold', async () => {
    const ctx = replay([{ match: 'graphql.dcx.clubmed', body: noSale }]);
    expect(await source.search(q, ctx)).toEqual([]);
    expect(ctx.calls).toHaveLength(3);
  });

  it('returns [] for a resort it does not sell', async () => {
    expect(await source.search({ ...q, resortId: 'zermatt' }, replay([]))).toEqual([]);
  });

  it('throws SourceError on a broken response', async () => {
    await expect(source.search(q, replay([{ match: 'graphql', body: '{"data":{}}' }]))).rejects.toBeInstanceOf(SourceError);
    await expect(source.search(q, replay([{ match: 'graphql', body: '{"errors":[{"message":"bad"}]}' }]))).rejects.toBeInstanceOf(SourceError);
    await expect(source.search(q, replay([{ match: 'graphql', body: priced.replace('TIGC_WINTER', 'SEYC') }]))).rejects.toBeInstanceOf(SourceError);
    await expect(source.search(q, replay([{ match: 'graphql', body: 'x', status: 500 }]))).rejects.toBeInstanceOf(SourceError);
  });
});
