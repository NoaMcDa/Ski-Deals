import { describe, expect, it } from 'vitest';
import source from './sunweb';
import { SourceError } from './types';
import { replay } from './testing';
import body from './fixtures/sunweb.json?raw';
import page from './fixtures/sunweb-page.html?raw';

const q = { resortId: 'livigno', start: '2027-02-13', nights: 7, adults: 2, from: 'TLV' };
const pageRec = { match: '/ski/search', body: page };

describe('sunweb', () => {
  it('parses offers, cheapest first, with per person price and real dates', async () => {
    const ctx = replay([pageRec, { match: 'GetSearchResponse', body }]);
    const offers = await source.search(q, ctx);
    expect(offers.map((o) => o.pricePerPerson)).toEqual([985, 1046, 1274]);
    expect(offers[0]).toMatchObject({ source: 'sunweb', start: '2027-02-14', nights: 7, currency: 'GBP', includes: ['lodging', 'liftPass'] });
    expect(offers[2]!.includes).toEqual(['lodging', 'liftPass', 'food']);
    expect(offers[0]!.url).toMatch(/^https:\/\/www\.sunweb\.co\.uk\/ski\/italy\/livigno/);
    const call = ctx.calls.find((c) => c.url.includes('GetSearchResponse'))!;
    expect(call.url).toContain('City%5B0%5D=1215');
    expect(call.url).toContain('contextItemId=6c9cd880-6368-4729-8a1e-84710df166cf');
    expect(call.url).toContain('Participants%5B0%5D%5B1%5D');
  });

  it('returns [] for a resort it does not sell', async () => {
    expect(await source.search({ ...q, resortId: 'zermatt' }, replay([]))).toEqual([]);
  });

  it('throws SourceError on a broken response', async () => {
    const ctx = replay([pageRec, { match: 'GetSearchResponse', body: '{"oops":1}' }]);
    await expect(source.search(q, ctx)).rejects.toBeInstanceOf(SourceError);
    await expect(source.search(q, replay([pageRec, { match: 'GetSearchResponse', body: 'x', status: 500 }]))).rejects.toBeInstanceOf(SourceError);
  });
});
