import { describe, expect, it } from 'vitest';
import source, { layouts, slopeFrom } from './sunweb';
import { cheapestPerDay, SourceError, type SourceOffer } from './types';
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

  it('asks for a larger party in several room layouts and keeps each stay once', async () => {
    expect([2, 3, 4, 5, 6, 7].map(layouts)).toEqual([
      [[2]], [[3], [2, 1]], [[4], [2, 2]], [[5], [3, 2], [2, 2, 1]], [[6], [2, 2, 2], [3, 3]], [[7], [3, 2, 2], [2, 2, 2, 1]]]);
    const ctx = replay([pageRec, { match: 'GetSearchResponse', body }]);
    const offers = await source.search({ ...q, adults: 5 }, ctx);
    const asked = ctx.calls.filter((c) => c.url.includes('GetSearchResponse')).map((c) => decodeURIComponent(c.url));
    expect(asked).toHaveLength(3);
    expect(asked[0]).toContain('Participants[0][4]');
    expect(asked[1]).toContain('Participants[1][1]');
    expect(asked[1]).not.toContain('Participants[0][3]');
    expect(asked[2]).toContain('Participants[2][0]');
    // The same three stays come back for each layout here, so each is listed once, with the first layout.
    expect(offers).toHaveLength(3);
    expect(offers[0]!.room).toEqual({ checked: true, text: 'one room or apartment for all 5, on sale on Sunweb when searched.' });
    expect((await source.search(q, replay([pageRec, { match: 'GetSearchResponse', body }])))[0]!.room!.text).toBe('one room or apartment for all 2, on sale on Sunweb when searched.');
  });

  it('reads the way to the slopes from the selling points', async () => {
    const offers = await source.search(q, replay([pageRec, { match: 'GetSearchResponse', body }]));
    expect(offers.map((o) => [o.title, o.liftM, o.slopeText])).toEqual([
      ['Montivas Lodge', undefined, 'Close to the slopes'],
      ['Casa Letizia', 150, 'Just 150m from the ski lift'],
      ['Hotel Intermonti', 0, 'Ski-in, ski-out access'],
    ]);
    expect(slopeFrom(['Great skiing', 'Ski school just 200m away', 'Large wellness centre of 1000 m²', '100m from Belle Plagne center'])).toEqual({});
    expect(slopeFrom(['Slopes just 200m away'])).toEqual({ liftM: 200, slopeText: 'Slopes just 200m away' });
    expect(slopeFrom(['Ski-in/ski-out for maximum skiing convenience']).liftM).toBe(0);
    expect(slopeFrom(undefined)).toEqual({});
    // On the slopes themselves is ski-in, ski-out; time, a walk or a stated distance is not.
    for (const on of ['On the slopes', 'Directly on the slopes', 'Directly on the piste', 'Right on the slopes',
      'Directly on the Combe de Thorens slopes', 'Perfect location on the slopes', 'Head straight onto the slopes in the morning']) {
      expect([on, slopeFrom(['Spa facilities', on]).liftM]).toEqual([on, 0]);
    }
    for (const off of ['Directly by the slopes', 'By the piste', 'Right by the ski slopes', 'Next to the piste and the ski lift', 'Top location right by the slopes', 'Close to the slopes', "You'll be on the slopes in no time", 'Walking distance from the slopes', 'A short walk from the slopes',
      'Ski lift around the corner', 'Very centrally located near slopes and lifts', 'Close to the ski lift']) {
      expect([off, slopeFrom([off]).liftM]).toEqual([off, undefined]);
    }
    expect(slopeFrom(['On the slopes', 'Just 150m from the ski lift']).liftM).toBe(150);
    expect(slopeFrom(['Directly by the slopes', 'Only 20 metres from the ski lift'])).toEqual({ liftM: 20, slopeText: 'Only 20 metres from the ski lift' });
  });

  it('keeps the stays of the day asked for when a neighbouring day has 12 cheaper ones', () => {
    const stay = (start: string, pricePerPerson: number) => ({ ref: `${start}-${pricePerPerson}`, start, pricePerPerson }) as SourceOffer;
    const kept = cheapestPerDay([stay('2027-02-13', 900), ...Array.from({ length: 15 }, (_, i) => stay('2027-02-14', 500 + i)), stay('2027-02-13', 800)]);
    expect(kept.filter((o) => o.start === '2027-02-13').map((o) => o.pricePerPerson)).toEqual([800, 900]);
    expect(kept.filter((o) => o.start === '2027-02-14')).toHaveLength(12);
    expect(kept[0]!.pricePerPerson).toBe(500);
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
