import { describe, expect, it } from 'vitest';
import source, { pickArrival } from './ski-france';
import { replay } from './testing';
import { SourceError } from './types';
import calendar from './fixtures/ski-france.calendar.json?raw';
import page from './fixtures/ski-france.html?raw';

const q = { resortId: 'la-plagne', start: '2027-02-14', nights: 7, adults: 2, from: 'TLV' };
const CAL = { match: '/ajax/calendar.php', body: calendar };

describe('ski-france', () => {
  it('picks a sellable arrival and parses the cards, per person, cheapest first', async () => {
    const ctx = replay([CAL, { match: '/search/', body: page }]);
    const offers = await source.search(q, ctx);

    expect(ctx.calls[0]!.url).toContain('id_lieu=138');
    const search = new URL(ctx.calls[1]!.url);
    // Sunday 14 Feb is not sold; Saturday 13 Feb is.
    expect(search.searchParams.get('date_debut')).toBe('13/02/2027');
    expect(search.searchParams.get('date_fin')).toBe('20/02/2027');
    expect(search.searchParams.get('id')).toBe('138');

    expect(offers.map((o) => o.ref)).toEqual(['14324', '47', '14375']);
    expect(offers[0]).toMatchObject({
      source: 'ski-france',
      resortId: 'la-plagne',
      start: '2027-02-13',
      nights: 7,
      title: 'Les Lodges des Alpages',
      lodging: 'self-catered apartment',
      includes: ['lodging'],
      pricePerPerson: 908, // £1,816 for the apartment / 2
      currency: 'GBP',
      url: 'https://www.skifrance.co.uk/holiday-rentals/france/alps/la-plagne/les-lodges-des-alpages/?date_debut=13/02/2027&duree=7&nbp=2',
    });
    expect(offers[1]).toMatchObject({ title: 'Les Chalets des Alpages', pricePerPerson: 1772, liftM: 0 });
  });

  it('returns [] for a resort it does not sell, without asking the site', async () => {
    const ctx = replay([]);
    expect(await source.search({ ...q, resortId: 'tignes' }, ctx)).toEqual([]);
    expect(ctx.calls).toHaveLength(0);
  });

  it('returns [] when no arrival within a day is sellable, without searching', async () => {
    const ctx = replay([CAL]);
    expect(await source.search({ ...q, start: '2027-01-12' }, ctx)).toEqual([]);
    expect(ctx.calls).toHaveLength(1);
  });

  it('returns [] on the site\'s "nothing available" page', async () => {
    const empty = '<section class="bg-gris search-result"><div id="mixItUp"><div class="center">Oops, We’re sorry but nothing seems to be available.</div></div></section>';
    const ctx = replay([CAL, { match: '/search/', body: empty }]);
    expect(await source.search(q, ctx)).toEqual([]);
  });

  it('throws SourceError when the page or calendar changed shape', async () => {
    await expect(source.search(q, replay([CAL, { match: '/search/', body: '<html><body>Maintenance</body></html>' }]))).rejects.toBeInstanceOf(SourceError);
    await expect(source.search(q, replay([{ match: '/ajax/calendar.php', body: '{"days":[]}' }]))).rejects.toBeInstanceOf(SourceError);
    await expect(source.search(q, replay([{ match: '/ajax/calendar.php', status: 403, body: 'denied' }]))).rejects.toBeInstanceOf(SourceError);
  });

  it('prefers the query date, then the day before, then the day after', () => {
    expect(pickArrival('2027-02-13', ['2027-02-13', '2027-02-14'])).toBe('2027-02-13');
    expect(pickArrival('2027-02-14', ['2027-02-13', '2027-02-15'])).toBe('2027-02-13');
    expect(pickArrival('2027-02-12', ['2027-02-13'])).toBe('2027-02-13');
    expect(pickArrival('2027-02-10', ['2027-02-13'])).toBeNull();
  });
});
