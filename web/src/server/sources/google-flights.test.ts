import { describe, expect, it } from 'vitest';
import source, { buildFreq, searchUrl } from './google-flights';
import { replay } from './testing';
import { SourceError } from './types';
import body from './fixtures/google-flights.txt?raw';

const q = { resortId: 'val-thorens', start: '2027-02-13', nights: 7, adults: 2, from: 'TLV' };

describe('google-flights f.req', () => {
  it('builds the positional round-trip request the site accepted', () => {
    // Exactly what the research replayed against the live RPC (TLV-GVA, 1 adult).
    expect(buildFreq('TLV', 'GVA', '2027-02-14', '2027-02-21', 1)).toBe(
      '[null,"[null,[null,null,1,null,[],1,[1,0,0,0],null,null,null,null,null,null,' +
        '[[[[[\\"TLV\\",0]]],[[[\\"GVA\\",0]]],null,0,null,null,\\"2027-02-14\\",null,null,null,null,null,null,null,3],' +
        '[[[[\\"GVA\\",0]]],[[[\\"TLV\\",0]]],null,0,null,null,\\"2027-02-21\\",null,null,null,null,null,null,null,3]],' +
        'null,null,null,1],0,0,0,1]"]',
    );
  });

  it('puts travellers and dates in their slots', () => {
    const inner = JSON.parse(JSON.parse(buildFreq('TLV', 'INN', '2027-03-13', '2027-03-20', 3))[1]);
    expect(inner[1][2]).toBe(1);
    expect(inner[1][6]).toEqual([3, 0, 0, 0]);
    expect(inner[1][13][0][6]).toBe('2027-03-13');
    expect(inner[1][13][1][6]).toBe('2027-03-20');
    expect(inner[1][13][0][1]).toEqual([[['INN', 0]]]);
    expect(inner[1][13][1][0]).toEqual([[['INN', 0]]]);
  });

  it('builds the human search link that opened the same search', () => {
    expect(searchUrl('TLV', 'GVA', '2027-02-13', '2027-02-20', 2)).toBe(
      'https://www.google.com/travel/flights/search?tfs=GhoSCjIwMjctMDItMTNqBRIDVExWcgUSA0dWQRoaEgoyMDI3LTAyLTIwagUSA0dWQXIFEgNUTFZAAUABSAGYAQE&hl=en&curr=EUR',
    );
  });
});

describe('google-flights search', () => {
  it('parses offers per person, cheapest first', async () => {
    const ctx = replay([{ match: 'GetShoppingResults', method: 'POST', body }]);
    const offers = await source.search(q, ctx);
    expect(ctx.calls).toHaveLength(1);
    expect(ctx.calls[0]!.url).toContain('curr=EUR');
    expect(decodeURIComponent(ctx.calls[0]!.body)).toContain('\\"2027-02-20\\"');
    expect(offers.map((o) => [o.ref, o.title, o.pricePerPerson])).toEqual([
      ['LO156|LO415', 'LOT, 1 stop', 281],
      ['LX253|LX2802', 'SWISS, 1 stop', 343.5],
      ['LH687|LH1222', 'Lufthansa, 1 stop', 354.5],
      ['AF975|AF1242', 'Air France, 1 stop', 362],
      ['LH683|LH2386', 'Lufthansa, 1 stop', 399],
    ]);
    const first = offers[0]!;
    expect(first).toMatchObject({ source: 'google-flights', resortId: 'val-thorens', start: '2027-02-13', nights: 7, currency: 'EUR', includes: ['flight'] });
    expect(first.note).toMatch(/Round-trip price/);
    expect(first.url).toMatch(/^https:\/\/www\.google\.com\/travel\/flights\/search\?tfs=/);
  });

  it('returns [] for a resort without an airport', async () => {
    const ctx = replay([]);
    expect(await source.search({ ...q, resortId: 'nowhere' }, ctx)).toEqual([]);
    expect(ctx.calls).toHaveLength(0);
  });

  it('throws SourceError on an error answer or a broken body', async () => {
    const err = `)]}'\n\n[["wrb.fr",null,null,null,null,[13]]]\n`;
    const ctx = replay([{ match: 'GetShoppingResults', body: err }]);
    await expect(source.search(q, ctx)).rejects.toBeInstanceOf(SourceError);
    expect(ctx.calls).toHaveLength(1); // never retried
    await expect(source.search(q, replay([{ match: 'GetShoppingResults', body: '<html>sorry</html>' }]))).rejects.toBeInstanceOf(SourceError);
    await expect(source.search(q, replay([{ match: 'GetShoppingResults', status: 429, body: '' }]))).rejects.toBeInstanceOf(SourceError);
  });
});
