import { describe, expect, it } from 'vitest';
import source, { buildBody } from './kiwi';
import { replay } from './testing';
import { SourceError } from './types';
import body from './fixtures/kiwi.json?raw';

// Recorded TLV-BGY for 1 adult, 2027-02-13 to 2027-02-20, trimmed to 4 itineraries.
const q = { resortId: 'livigno', start: '2027-02-13', nights: 7, adults: 1, from: 'TLV' };

describe('kiwi request', () => {
  it('asks for exact airports, both dates, all adults and no bags', () => {
    const v = buildBody('TLV', 'GVA', '2027-02-13', '2027-02-20', 2).variables;
    expect(v.search.itinerary.source.ids).toEqual(['Station:airport:TLV']);
    expect(v.search.itinerary.destination.ids).toEqual(['Station:airport:GVA']);
    expect(v.search.itinerary.outboundDepartureDate.start).toBe('2027-02-13T00:00:00');
    expect(v.search.itinerary.inboundDepartureDate.end).toBe('2027-02-20T23:59:59');
    expect(v.search.passengers.adults).toBe(2);
    expect(v.search.passengers.adultsHoldBags).toEqual([0, 0]);
    expect(v.options.currency).toBe('eur');
  });
});

describe('kiwi search', () => {
  it('parses round trips cheapest first, with a link to the same search', async () => {
    const ctx = replay([{ match: 'umbrella/v2/graphql', method: 'POST', body }]);
    const offers = await source.search(q, ctx);
    expect(ctx.calls).toHaveLength(1);
    const sent = JSON.parse(ctx.calls[0]!.body);
    expect(sent.variables.search.itinerary.destination.ids).toEqual(['Station:airport:BGY']);
    expect(sent.variables.search.itinerary.inboundDepartureDate.start).toBe('2027-02-20T00:00:00');
    expect(offers.map((o) => [o.ref, o.pricePerPerson])).toEqual([
      ['W46924+FR3562|FR6175+W46527', 189],
      ['W46924+FR3562|FR259+W43257', 207],
      ['W46924+FR3562|FR3164+W62325', 209],
      ['W46924+FR3562|FR1319+W48402', 210],
    ]);
    const o = offers[0]!;
    expect(o).toMatchObject({ source: 'kiwi', currency: 'EUR', includes: ['flight'], start: '2027-02-13', nights: 7 });
    expect(o.title).toContain('1 stop out, 1 stop back');
    expect(o.note).toContain('Self-transfer');
    expect(o.url).toBe(
      'https://www.kiwi.com/en/search/results/ben-gurion-tel-aviv-israel/orio-al-serio-international-milan-italy/2027-02-13/2027-02-20/?adults=1&currency=eur',
    );
  });

  it('divides the party total by adults', async () => {
    const offers = await source.search({ ...q, adults: 2 }, replay([{ match: 'graphql', body }]));
    expect(offers[0]!.pricePerPerson).toBe(94.5);
  });

  it('drops trips that land at another airport', async () => {
    const ctx = replay([{ match: 'graphql', body }]);
    // Same answer but the query asked for Verona: none of the BGY trips may be returned.
    expect(await source.search({ ...q, resortId: 'val-gardena' }, ctx)).toEqual([]);
  });

  it('returns [] for a resort without an airport and makes no request', async () => {
    const ctx = replay([]);
    expect(await source.search({ ...q, resortId: 'nowhere' }, ctx)).toEqual([]);
    expect(ctx.calls).toHaveLength(0);
  });

  it('returns [] when Kiwi has no trips', async () => {
    const empty = JSON.stringify({ data: { returnItineraries: { __typename: 'Itineraries', itineraries: [] } } });
    expect(await source.search(q, replay([{ match: 'graphql', body: empty }]))).toEqual([]);
  });

  it('throws SourceError on an error answer or a changed shape', async () => {
    const appError = JSON.stringify({ data: { returnItineraries: { __typename: 'AppError', error: 'bad input' } } });
    await expect(source.search(q, replay([{ match: 'graphql', body: appError }]))).rejects.toThrow(SourceError);
    await expect(source.search(q, replay([{ match: 'graphql', body: '{"data":null}' }]))).rejects.toThrow(SourceError);
    await expect(source.search(q, replay([{ match: 'graphql', body: '<html>' }]))).rejects.toThrow(SourceError);
    await expect(source.search(q, replay([{ match: 'graphql', status: 400, body: '{}' }]))).rejects.toThrow(SourceError);
  });
});
