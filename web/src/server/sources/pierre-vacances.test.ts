import { describe, expect, it } from 'vitest';
import source, { saturdayStart } from './pierre-vacances';
import { replay } from './testing';
import { SourceError } from './types';
import body from './fixtures/pierre-vacances.json?raw';
import page from './fixtures/pierre-vacances.html?raw';

const q = { resortId: 'val-thorens', start: '2027-02-14', nights: 7, adults: 2, from: 'TLV' };
const PAGE = { match: 'de_location-val-thorens', body: page };

describe('pierre-vacances', () => {
  it('reads the token from the page and parses offers, cheapest first, per person', async () => {
    const ctx = replay([PAGE, { match: 'master-search-api.groupepvcp.com/v1/search/results', body }]);
    const offers = await source.search(q, ctx);

    const api = ctx.calls.find((c) => c.url.includes('master-search-api'))!;
    const u = new URL(api.url);
    expect(u.searchParams.get('token')).toBe('TESTTOKEN123');
    // Sunday 14 Feb moves to the Saturday changeover.
    expect(u.searchParams.get('facet[DATE]')).toBe('2027-02-13');
    expect(u.searchParams.get('facet[DATEEND]')).toBe('2027-02-20');
    expect(u.searchParams.getAll('facet[DESTINATION][]')).toEqual(['187']);

    expect(offers.map((o) => o.ref)).toEqual(['VTM25', 'VTK24NR', 'VTL25']);
    expect(offers[0]).toMatchObject({
      source: 'pierre-vacances',
      resortId: 'val-thorens',
      start: '2027-02-13',
      nights: 7,
      title: 'Résidence Le Machu Pichu',
      includes: ['lodging'],
      pricePerPerson: 1480.5, // 2961 EUR for the apartment / 2
      currency: 'EUR',
      liftM: 0,
      cancelText: 'free cancellation until 31 days before',
      image: 'https://photos.pierreetvacances.com/admin/fp2/photos/panopv/800x450/AAA_83962_panopv.jpg',
    });
    // The widest size is preferred; a result with only smaller ones uses those, and one with none has no photo.
    expect(offers[1]!.image).toBe('https://photos.pierreetvacances.com/admin/fp2/photos/43/500x375/AAA_179904_43.jpg');
    expect(offers[2]!.image).toBeUndefined();
    expect(offers[0]!.url).toBe(
      'https://www.pierreetvacances.com/fr-fr/fp_VTM_location-le-machu-pichu?season=WINTER&hc=VTM25&duree=7&dated=2027-02-13&dateuser=1&nba=2&nbc=0&nbb=0',
    );
  });

  it('reports apartments too small for the party as having no room, after the ones that fit', async () => {
    const ctx = replay([PAGE, { match: 'master-search-api', body }]);
    const offers = await source.search({ ...q, adults: 5 }, ctx);
    expect(offers.map((o) => [o.ref, o.noRoom])).toEqual([['VTM25', undefined], ['VTL25', undefined], ['VTK24NR', 'Apartment sleeps 4']]);
    expect(offers[0]!.pricePerPerson).toBe(592.2);
    expect(offers[0]!.room).toEqual({ checked: true, text: 'one apartment that sleeps 5.' });
  });

  it('returns [] for a resort it does not sell or a midweek start, without asking the site', async () => {
    const ctx = replay([]);
    expect(await source.search({ ...q, resortId: 'zermatt' }, ctx)).toEqual([]);
    expect(await source.search({ ...q, start: '2027-02-17' }, ctx)).toEqual([]);
    expect(ctx.calls).toHaveLength(0);
  });

  it('throws SourceError when the API answers with an error', async () => {
    const err = JSON.stringify({ status: 'error', messages: { code: 500, value: 'User not found' }, results: [] });
    const ctx = replay([PAGE, { match: 'master-search-api', status: 500, body: err }]);
    await expect(source.search(q, ctx)).rejects.toBeInstanceOf(SourceError);
    // It read the token again before giving up.
    expect(ctx.calls.some((c) => c.url.includes('de_location'))).toBe(true);
  });

  it('throws SourceError when the shape changed', async () => {
    const ctx = replay([PAGE, { match: 'master-search-api', body: '{"status":"success","results":{"results":{"x":{"foo":1}}}}' }]);
    await expect(source.search(q, ctx)).rejects.toBeInstanceOf(SourceError);
  });

  it('snaps Friday and Sunday to Saturday only', () => {
    expect(saturdayStart('2027-02-12')).toBe('2027-02-13');
    expect(saturdayStart('2027-02-13')).toBe('2027-02-13');
    expect(saturdayStart('2027-02-14')).toBe('2027-02-13');
    expect(saturdayStart('2027-02-15')).toBeNull();
  });
});
