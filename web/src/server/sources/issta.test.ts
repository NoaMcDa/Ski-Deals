import { describe, expect, it } from 'vitest';
import source, { retry } from './issta';
import { SourceError } from './types';
import { replay } from './testing';
import calendar from './fixtures/issta-calendar.json?raw';
import results from './fixtures/issta-results.html?raw';

// Sunday query; the nearest departure with stock is Saturday 13 March.
const q = { resortId: 'val-thorens', start: '2027-03-14', nights: 7, adults: 2, from: 'TLV' };
const cal = { match: '/ski/calendardates', body: calendar };
const noResults = '<html><body><div class="message-box message-page-background message-box-noresults"><h3>לא מצאנו</h3></div></body></html>';

retry.waitMs = 0;

describe('issta', () => {
  it('parses hotel cards, per person from the party total, with the real departure', async () => {
    const ctx = replay([cal, { match: '/ski/results.aspx', body: results }]);
    const offers = await source.search(q, ctx);
    // data-totalprice 6,138 / 6,458 / 7,338 for 2 adults.
    expect(offers.map((o) => o.pricePerPerson)).toEqual([3069, 3229, 3669]);
    expect(offers[0]).toMatchObject({
      source: 'issta', ref: '48224-2-2027-03-13', start: '2027-03-13', nights: 7, currency: 'EUR',
      title: 'Mmv Les Arolles', lodging: 'half board',
      includes: ['flight', 'lodging', 'transfer', 'liftPass', 'food'],
      url: 'https://www.issta.co.il/ski/details?hid=48224&vid=83&ccode=VTH&fdate=13/03/2027&tdate=20/03/2027&basisid=2&npax=aa',
    });
    expect(offers[1]).toMatchObject({ lodging: 'room only', includes: ['flight', 'lodging', 'transfer', 'liftPass'] });
    expect(offers[2]!.lodging).toBe('breakfast');
    expect(ctx.calls).toHaveLength(2);
    const url = new URL(ctx.calls[1]!.url);
    expect(url.searchParams.get('fdate')).toBe('13/03/27');
    expect(url.searchParams.get('tdate')).toBe('19/03/27');
    expect(url.searchParams.get('resortcode')).toBe('VTH');
    expect(url.searchParams.get('roompax[0].adt')).toBe('2');
  });

  it('returns [] when no departure is within a day, without loading results', async () => {
    const ctx = replay([cal]);
    expect(await source.search({ ...q, start: '2027-02-13' }, ctx)).toEqual([]);
    expect(ctx.calls).toHaveLength(1);
  });

  it('returns [] on the no-results page and for an empty calendar', async () => {
    expect(await source.search(q, replay([cal, { match: '/ski/results.aspx', body: noResults }]))).toEqual([]);
    expect(await source.search(q, replay([{ match: '/ski/calendardates', body: '{"Dates":null,"Status":0}' }]))).toEqual([]);
  });

  it('returns [] for a resort it does not sell', async () => {
    const ctx = replay([]);
    expect(await source.search({ ...q, resortId: 'zermatt' }, ctx)).toEqual([]);
    expect(ctx.calls).toHaveLength(0);
  });

  it('reads an incomplete results page once more before giving up', async () => {
    const ctx = replay([cal, { match: '/ski/results.aspx', body: results }]);
    let first = true;
    const flaky = { fetch: (async (u: RequestInfo | URL, init?: RequestInit) => {
      if (String(u).includes('/ski/results.aspx') && first) {
        first = false;
        return new Response('<html><head><title>Busy</title></head><body></body></html>');
      }
      return ctx.fetch(u, init);
    }) as typeof fetch };
    expect((await source.search(q, flaky)).length).toBe(3);
    const broken = replay([cal, { match: '/ski/results.aspx', body: '<html><head><title>Busy</title></head><body></body></html>' }]);
    await expect(source.search(q, broken)).rejects.toThrow(/neither hotels.*titled "Busy"/);
    expect(broken.calls.filter((c) => c.url.includes('/ski/results.aspx'))).toHaveLength(2);
  });

  it('throws SourceError on a broken response', async () => {
    await expect(source.search(q, replay([{ match: '/ski/calendardates', body: '{"oops":1}' }]))).rejects.toBeInstanceOf(SourceError);
    await expect(source.search(q, replay([cal, { match: '/ski/results.aspx', body: '<html><body>maintenance</body></html>' }]))).rejects.toBeInstanceOf(SourceError);
    await expect(source.search(q, replay([cal, { match: '/ski/results.aspx', body: 'x', status: 503 }]))).rejects.toBeInstanceOf(SourceError);
  });
});
