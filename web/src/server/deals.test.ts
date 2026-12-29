import { describe, expect, it, vi } from 'vitest';
import { Party, priceRange } from '../lib';
import { collectNext, collectPlan, collectResult, dealsView, findDeal, MemoryCache, refreshDeals, type DealDeps } from './deals';
import { fake, fakeSources } from './fakes';
import type { Source } from './sources/types';

const RATES = { amount: 1, base: 'EUR', date: '2026-12-04', rates: { ILS: 4, GBP: 0.8, USD: 1, CHF: 1 } };

function setup(over: Partial<Party['settings']> = {}) {
  const party = new Party('a', 'Admin', {
    title: 'Ski week', description: '', windowStart: '2027-02-13', windowEnd: '2027-02-20', tripNights: 7, departureAirport: 'TLV',
    priceRanges: [priceRange(4000, 12000)], packageSuppliers: ['clubmed', 'sunweb'], includeSelfAssembled: true,
    destinationCountries: ['France', 'Italy'], skiInSkiOut: true, ...over,
  });
  const sources = fakeSources();
  const now = { t: Date.parse('2026-12-05T10:00:00Z') };
  const deps: DealDeps = {
    cache: new MemoryCache(), sources, now: () => new Date(now.t),
    ctx: { fetch: (async () => new Response(JSON.stringify(RATES))) as typeof fetch },
  };
  const run = async () => {
    let v = await refreshDeals(party, deps);
    for (let i = 0; i < 20 && v.jobs.pending > 0; i++) v = await refreshDeals(party, deps);
    return v;
  };
  return { party, sources, deps, now, run };
}

describe('live deals', () => {
  it('starts with every search pending and no deals', async () => {
    const { party, deps } = setup();
    const v = await dealsView(party, deps);
    expect(v.deals).toEqual([]);
    expect(v.jobs.pending).toBe(v.jobs.total);
    // Flights are searched once per airport: Val Thorens and La Plagne share Geneva.
    expect(v.sources.find((s) => s.id === 'flights')!.pending).toBe(2);
  });

  it('with a set start and end date, leaves out stays that reach past them', async () => {
    const stays = (window: Partial<Party['settings']>) => {
      const { party, deps, run } = setup(window);
      deps.sources = [{ ...fakeSources()[2]!, search: async (q) => ['2027-02-13', '2027-02-14'].map((start) => ({
        source: 'residence', ref: start, resortId: q.resortId, start, nights: 7, title: start, includes: ['lodging'], pricePerPerson: 400, currency: 'EUR', url: 'https://residence.example/x' })) }];
      return run().then(() => dealsView(party, deps)).then((v) => [...new Set(v.deals.map((d) => d.start))]);
    };
    expect(await stays({ windowStart: '2027-02-13', windowEnd: '2027-02-20' })).toEqual(['2027-02-13']);
    // Inside a longer window the neighbouring day is a trip the group can take.
    expect(await stays({ windowStart: '2027-02-13', windowEnd: '2027-02-21' })).toEqual(['2027-02-13', '2027-02-14']);
  });

  it('leaves out weeks after a resort closes its lifts', async () => {
    // Les Menuires plans to close on 18 April 2027, Val Thorens on 2 May.
    const searched = async (windowStart: string, windowEnd: string) => {
      const { deps, run } = setup({ windowStart, windowEnd });
      const stay = fake('residence', ['les-menuires', 'val-thorens'], ['lodging'], 400, 'EUR');
      deps.sources = [stay];
      const v = await run();
      return { asked: stay.calls.map((q) => q.resortId).sort(), deals: v.deals.map((d) => d.resort.id).sort() };
    };
    const both = ['les-menuires', 'val-thorens'];
    expect(await searched('2027-04-10', '2027-04-17')).toEqual({ asked: both, deals: both });
    expect(await searched('2027-04-17', '2027-04-24')).toEqual({ asked: ['val-thorens'], deals: ['val-thorens'] });
  });

  it('does not repeat its date sums for every site, so a long window stays inside the time Cloudflare allows', async () => {
    const { party, deps } = setup({ windowStart: '2027-02-01', windowEnd: '2027-04-30' });
    const sites = Array.from({ length: 14 }, (_, i) => fake(`site-${i}`, ['les-menuires', 'val-thorens', 'la-plagne', 'livigno'], ['lodging'], 400, 'EUR'));
    deps.sources = sites;
    await dealsView(party, deps, false);
    const sums = vi.spyOn(Date.prototype, 'toISOString');
    const v = await dealsView(party, deps, false);
    const count = sums.mock.calls.length;
    sums.mockRestore();
    expect(v.jobs.total).toBeGreaterThan(700);
    expect(count).toBeLessThan(50);
  });

  it('builds full per-person prices in shekels from several sites', async () => {
    const { run } = setup();
    const v = await run();
    expect(v.jobs.pending).toBe(0);
    expect(v.rates).toMatchObject({ date: '2026-12-04', fallback: false });
    const by = (source: string, resort: string) => v.deals.find((d) => d.offer.source === source && d.resort.id === resort)!;

    // Club Med covers all but gear. The gear site is down, so gear is an estimate: 6 days x 28 EUR x 4.
    const club = by('clubmed', 'val-thorens');
    expect(club.base).toBe(9000);
    expect(club.parts.find((p) => p.label === 'Gear')).toMatchObject({ included: false, estimate: true, price: 670 });
    expect(club.total).toBe(9670);
    expect(club.bookings).toBe(2);

    // Sunweb: 500 GBP = 2,500 shekels with the lift pass in; flight 1,200 from the flight site; the rest estimated.
    // The transfer estimate is the typical vehicle price for Val Thorens, 870 EUR, split by 2, x 4.
    const sun = by('sunweb', 'val-thorens');
    expect(sun.base).toBe(2500);
    expect(sun.parts.map((p) => [p.label, p.included, p.price, p.estimate])).toEqual([
      ['Flight', false, 1200, false], ['Lodging', true, 0, false], ['Transfer', false, 1740, true],
      ['Lift pass', true, 0, false], ['Gear', false, 670, true], ['Food', false, 980, true]]);
    expect(sun.total).toBe(2500 + 1200 + 1740 + 670 + 980);
    expect(sun.parts.find((p) => p.label === 'Transfer')!.basis).toBe(
      'Private transfer both ways, about 200 km each way from Geneva airport. Typical Alps2Alps price for February: €870 for the vehicle, split by 2. Not a live quote.');

    // Self-assembled: lodging 1,600, flight 1,200, live lift pass 1,400.
    const self = by('residence', 'val-thorens');
    expect(self.isPackage).toBe(false);
    expect(self.base).toBe(0);
    expect(self.parts.find((p) => p.label === 'Lift pass')).toMatchObject({ price: 1400, estimate: false, source: 'pass' });
    // La Plagne has no lift pass site here, so that part is an estimate; the Geneva flight still applies.
    const plagne = by('residence', 'la-plagne');
    expect(plagne.parts.find((p) => p.label === 'Flight')).toMatchObject({ price: 1200, estimate: false });
    expect(plagne.parts.find((p) => p.label === 'Lift pass')!.estimate).toBe(true);

    for (const d of v.deals) expect(d.total).toBe(d.base + d.parts.reduce((s, p) => s + p.price, 0));
    // Ski-in, ski-out first, then by price.
    expect(v.deals[0]!.offer.source).toBe('clubmed');
    expect(v.deals.filter((d) => d.badges.includes('Cheapest')).length).toBe(1);
  });

  it('gives the deals of one start date at a time, which together are all of them', async () => {
    const { party, deps, run } = setup({ windowEnd: '2027-02-23' });
    party.setDates('a', 'blacklist', []);
    const all = await run();
    expect(all.starts).toEqual(['2027-02-13', '2027-02-14', '2027-02-15', '2027-02-16']);
    expect(all.deals.length).toBeGreaterThan(0);
    const parts = await Promise.all(all.starts.map((s) => dealsView(party, deps, s)));
    expect(parts.flatMap((p) => p.deals.map((d) => d.id)).sort()).toEqual(all.deals.map((d) => d.id).sort());
    expect(parts[0]!.jobs).toEqual(all.jobs);
    // Progress only: no deals, the same counts.
    const light = await dealsView(party, deps, false);
    expect(light.deals).toEqual([]);
    expect(light.jobs).toEqual(all.jobs);
    expect(light.sources.map((x) => x.offers)).toEqual(all.sources.map((x) => x.offers));
    // A deal is found again by its id without building the whole list.
    const one = all.deals[all.deals.length - 1]!;
    expect((await findDeal(party, one.id, deps))?.total).toBe(one.total);
  });

  it('reports a site that fails, and waits before trying it again', async () => {
    const { run, sources, deps, party, now } = setup();
    const v = await run();
    const broken = v.sources.find((s) => s.id === 'broken')!;
    expect(broken).toMatchObject({ failed: 1, pending: 0, lastError: 'broken: site answered 403' });
    const calls = () => sources.find((s) => s.id === 'broken')!.calls.length;
    expect(calls()).toBe(1);
    await refreshDeals(party, deps);
    expect(calls()).toBe(1);
    now.t += 21 * 60_000;
    await refreshDeals(party, deps);
    expect(calls()).toBe(2);
  });

  it('reuses cached answers for 12 hours, then searches again', async () => {
    const { run, sources, now } = setup();
    await run();
    const total = () => sources.reduce((n, s) => n + s.calls.length, 0);
    const first = total();
    now.t += 60 * 60_000;
    const again = await run();
    expect(total() - first).toBe(1); // only the failed site is retried
    expect(again.deals.length).toBeGreaterThan(0);
    now.t += 13 * 3600_000;
    await run();
    expect(total()).toBeGreaterThan(first + 5);
  });

  it('only searches the suppliers, countries and trip types the Party chose', async () => {
    const { run, sources } = setup({ packageSuppliers: ['clubmed'], includeSelfAssembled: false, destinationCountries: ['France'] });
    const v = await run();
    expect(sources.find((s) => s.id === 'sunweb')!.calls.length).toBe(0);
    expect(sources.find((s) => s.id === 'residence')!.calls.length).toBe(0);
    expect(v.deals.map((d) => d.offer.source)).toEqual(['clubmed']);
  });

  it('estimates the flight, and says so, when the flight site gives no answer', async () => {
    const { party, deps } = setup();
    deps.sources = fakeSources().filter((s) => s.id !== 'flights');
    let v = await refreshDeals(party, deps);
    while (v.jobs.pending > 0) v = await refreshDeals(party, deps);
    const sun = v.deals.find((d) => d.offer.source === 'sunweb')!;
    expect(sun.parts[0]).toMatchObject({ label: 'Flight', included: false, estimate: true, price: 1320, source: 'Estimate' });
    expect(v.deals.find((d) => d.offer.source === 'clubmed')!.parts[0]!.included).toBe(true);
  });
});

describe('room for the group', () => {
  const fillIn = (party: Party, n: number) => {
    for (let i = 0; i < n; i++) {
      const id = i === 0 ? 'a' : `m${i}`;
      if (i > 0) party.join(id, `Member ${i}`);
      party.setDates(id, 'blacklist', []);
      party.pickPriceRanges(id, [0]);
    }
  };

  it('searches stays for the members who filled in, never fewer than two, and flights for two', async () => {
    const { party, run, sources } = setup();
    party.join('late', 'Has not filled in');
    const calls = (id: string) => [...new Set(sources.find((s) => s.id === id)!.calls.map((q) => q.adults))];
    let v = await run();
    expect([v.people, calls('residence'), calls('sunweb'), calls('flights')]).toEqual([2, [2], [2], [2]]);

    fillIn(party, 5);
    v = await run();
    expect(v.people).toBe(5);
    expect(v.group).toBe(5);
    expect([calls('residence'), calls('sunweb'), calls('clubmed'), calls('flights'), calls('pass')]).toEqual([[2, 5], [2, 5], [2, 5], [2], [2]]);
    // The transfer estimate is now the larger vehicle split by 5: 1,430 EUR / 5 x 4.
    const sun = v.deals.find((d) => d.offer.source === 'sunweb' && d.resort.id === 'val-thorens')!;
    expect(sun.parts.find((p) => p.label === 'Transfer')!.price).toBe(1140);
  });

  it('leaves out a stay the site shows has no room, lists it as hidden with the reason, and passes on how the group fits', async () => {
    const { party, deps, run } = setup();
    const small: Source = {
      id: 'flats', name: 'Flats', website: 'flats.example', resorts: ['val-thorens'], supplies: ['lodging'],
      async search(q) {
        const base = { source: 'flats', resortId: q.resortId, start: q.start, nights: q.nights, lodging: 'apartment', includes: ['lodging' as const], currency: 'EUR' as const, url: 'https://flats.example/x' };
        return [
          { ...base, ref: 'big', title: 'Big flat', pricePerPerson: 300, room: { checked: true, text: 'one apartment that sleeps 6.' } },
          { ...base, ref: 'tiny', title: 'Tiny flat', pricePerPerson: 100, noRoom: 'Apartment sleeps 4' },
        ];
      },
    };
    deps.sources = [...deps.sources, small];
    fillIn(party, 5);
    const v = await run();
    const flats = v.deals.filter((d) => d.offer.source === 'flats');
    expect(flats.map((d) => [d.offer.title, d.offer.room])).toEqual([['Big flat', { checked: true, text: 'one apartment that sleeps 6.' }]]);
    expect(v.hidden).toEqual([{ id: 'flats~tiny~7n~20270213', title: 'Tiny flat', resort: 'Val Thorens', site: 'Flats', start: '2027-02-13', end: '2027-02-20', why: 'Apartment sleeps 4' }]);
    // One start date at a time carries its own hidden stays.
    expect((await dealsView(party, deps, '2027-02-13')).hidden).toHaveLength(1);
  });
});

describe('a rate-limited site', () => {
  const HOUR = 3600_000;
  const limits = { minGapMs: 5 * 60_000, perDay: 3, freshMs: 48 * HOUR, cooldownMs: [24 * HOUR, 72 * HOUR] };

  /** The usual sites plus "careful", a second flight site with limits, cheaper than "flights". */
  function limited(fail = false) {
    const s = setup();
    const careful = fake('careful', ['val-thorens', 'la-plagne', 'livigno'], ['flight'], 250, 'EUR', { limits, fail });
    s.deps.sources = [...fakeSources(), careful];
    const run = async () => {
      let v = await refreshDeals(s.party, s.deps);
      for (let i = 0; i < 20 && v.jobs.pending > 0; i++) v = await refreshDeals(s.party, s.deps);
      return v;
    };
    return { ...s, careful, run };
  }

  it('is asked once per visit, and the search does not wait for it', async () => {
    const { careful, run } = limited();
    const v = await run();
    expect(careful.calls.length).toBe(1);
    expect(v.jobs.pending).toBe(0);
    expect(v.sources.find((s) => s.id === 'careful')).toMatchObject({ done: 1, deferred: 1, pausedUntil: null });
    // Deals are complete meanwhile: the other flight site covers the airport that is still waiting.
    expect(v.deals.find((d) => d.resort.id === 'livigno')!.parts[0]).toMatchObject({ source: 'flights', price: 1200 });
    expect(v.deals.find((d) => d.resort.id === 'val-thorens' && d.offer.source === 'sunweb')!.parts[0]).toMatchObject({ source: 'careful', price: 1000 });
  });

  it('keeps a gap between requests and stops at the daily cap', async () => {
    const { careful, run, now } = limited();
    await run();
    await run();
    expect(careful.calls.length).toBe(1); // a second visit right away sends nothing
    now.t += 6 * 60_000;
    await run();
    expect(careful.calls.length).toBe(2); // the second airport, after the gap
    now.t += 49 * HOUR; // both answers are stale now, and it is a new day
    for (let i = 0; i < 6; i++) { await run(); now.t += 6 * 60_000; }
    expect(careful.calls.length).toBe(2 + 2); // only the two stale searches, well under the cap of 3 a day
  });

  it('never sends more than the daily cap', async () => {
    const { careful, run, now, party, deps } = limited();
    // Three weeks to search means six flight searches for this site, but only 3 requests a day.
    party.settings = { ...party.settings, windowStart: '2027-02-06', windowEnd: '2027-02-27' };
    for (let i = 0; i < 12; i++) { await run(); now.t += 6 * 60_000; }
    expect(careful.calls.length).toBe(3);
    expect((await dealsView(party, deps)).sources.find((s) => s.id === 'careful')!.deferred).toBeGreaterThan(0);
  });

  it('pauses for a day after one refusal, and longer after the next', async () => {
    const { careful, run, now } = limited(true);
    let v = await run();
    expect(careful.calls.length).toBe(1);
    expect(v.sources.find((s) => s.id === 'careful')!.pausedUntil).toBe(new Date(now.t + 24 * HOUR).toISOString());
    for (let i = 0; i < 10; i++) { now.t += 2 * HOUR; await run(); }
    expect(careful.calls.length).toBe(1); // 20 hours of visits: nothing sent
    now.t += 5 * HOUR;
    v = await run();
    expect(careful.calls.length).toBe(2); // one try after the pause
    expect(v.sources.find((s) => s.id === 'careful')!.pausedUntil).toBe(new Date(now.t + 72 * HOUR).toISOString());
    careful.fail = false;
    now.t += 73 * HOUR;
    v = await run();
    expect(careful.calls.length).toBe(3);
    expect(v.sources.find((s) => s.id === 'careful')).toMatchObject({ done: 1, pausedUntil: null });
  });
});

describe('a browser source', () => {
  const HOUR = 3600_000;
  const rowsFor = (price: number) => [`flight ${price}`];

  /** "pages" is a flight site only a browser can read: one page every 20 seconds, 3 a day. */
  function withBrowser() {
    const s = setup();
    const pages = fake('pages', ['val-thorens', 'la-plagne', 'livigno'], ['flight'], 0, 'EUR', {
      limits: { minGapMs: 20_000, perDay: 3, freshMs: 24 * HOUR, cooldownMs: [24 * HOUR, 72 * HOUR] },
      browser: {
        url: (q) => `https://pages.example/${q.resortId}/${q.start}`,
        rowsScript: 'rows()', readyText: ['results'], blockedText: ['robot'],
        parse: (rows, q) => rows.map((r, i) => ({ source: 'pages', ref: `r${i}`, resortId: q.resortId, start: q.start, nights: q.nights,
          title: 'Airline, direct', includes: ['flight' as const], pricePerPerson: Number(r.split(' ')[1]), currency: 'EUR' as const, url: 'https://pages.example/x' })),
      },
    });
    s.deps.sources = [...fakeSources(), pages];
    const run = async () => {
      let v = await refreshDeals(s.party, s.deps);
      for (let i = 0; i < 20 && v.jobs.pending > 0; i++) v = await refreshDeals(s.party, s.deps);
      return v;
    };
    return { ...s, pages, run };
  }

  it('is never searched by the server; its searches wait for the collector', async () => {
    const { pages, run } = withBrowser();
    const v = await run();
    expect(pages.calls.length).toBe(0);
    expect(v.jobs.pending).toBe(0);
    expect(v.sources.find((s) => s.id === 'pages')).toMatchObject({ done: 0, deferred: 2 });
    expect(v.deals.length).toBeGreaterThan(0); // the other flight site covers flights meanwhile
  });

  it('hands the collector one page at a time and uses what it reads', async () => {
    const { deps, run, now } = withBrowser();
    await run();
    const first = await collectNext('pages', deps);
    expect(first.job).toMatchObject({ url: 'https://pages.example/val-thorens/2027-02-13', rowsScript: 'rows()' });
    // Asking again straight away gets nothing: 20 seconds between pages.
    expect(await collectNext('pages', deps)).toMatchObject({ job: null, reason: 'too soon after the last page' });
    expect(await collectResult('pages', { key: first.job!.key, rows: rowsFor(200) }, deps)).toMatchObject({ stored: true, offers: 1 });

    // 200 EUR beats the other flight site's 300 EUR for the Geneva resorts.
    const v = await run();
    expect(v.deals.find((d) => d.resort.id === 'la-plagne')!.parts[0]).toMatchObject({ source: 'pages', price: 800, estimate: false });
    expect(v.sources.find((s) => s.id === 'pages')).toMatchObject({ done: 1, deferred: 1 });

    now.t += 21_000;
    const second = await collectNext('pages', deps);
    expect(second.job!.q.resortId).toBe('livigno');
    await collectResult('pages', { key: second.job!.key, rows: rowsFor(150) }, deps);
    now.t += 21_000;
    expect(await collectNext('pages', deps)).toMatchObject({ job: null, reason: 'nothing is wanted' });
  });

  it('pauses for a day when the collector meets a robot check', async () => {
    const { deps, run, now } = withBrowser();
    await run();
    const first = await collectNext('pages', deps);
    expect(await collectResult('pages', { key: first.job!.key, blocked: true }, deps)).toMatchObject({ stored: true, paused: true });
    now.t += 5 * HOUR;
    expect(await collectNext('pages', deps)).toMatchObject({ job: null, reason: 'paused after a refusal', retryAt: new Date(now.t + 19 * HOUR).toISOString() });
    const v = await run();
    expect(v.sources.find((s) => s.id === 'pages')!.pausedUntil).not.toBeNull();
    now.t += 20 * HOUR;
    expect((await collectNext('pages', deps)).job).not.toBeNull();
  });

  it('stops at the daily limit and refuses results for jobs it never handed out', async () => {
    const { deps, run, now, party } = withBrowser();
    party.settings = { ...party.settings, windowStart: '2027-02-06', windowEnd: '2027-02-27' };
    await run();
    let handed = 0;
    for (let i = 0; i < 8; i++) {
      const n = await collectNext('pages', deps);
      if (n.job) { handed++; await collectResult('pages', { key: n.job.key, rows: rowsFor(180) }, deps); }
      now.t += 30_000;
    }
    expect(handed).toBe(3);
    expect(await collectNext('pages', deps)).toMatchObject({ job: null, reason: 'daily limit reached' });
    expect(await collectResult('pages', { key: 'pages|air:XXX|2027-02-13|7|2|TLV', rows: rowsFor(1) }, deps)).toMatchObject({ stored: false });
  });
});

describe('dates picked on the Deals page', () => {
  it('reach the collector after the Party’s own searches, and are forgotten after 3 days', async () => {
    const s = setup({ windowEnd: '2027-02-28' });
    s.deps.sources = [...fakeSources(), fake('away', ['val-thorens'], ['lodging'], 400, 'EUR', { offsite: true })];
    const pick = s.party.between({ start: '2027-02-15', end: '2027-02-25' });
    // The pick is looked at first, the Party's own dates an hour later.
    await dealsView(pick, s.deps);
    s.now.t += 3600_000;
    await dealsView(s.party, s.deps);
    const nights: number[] = [];
    for (;;) {
      const n = await collectNext('away', s.deps);
      if (!n.job) break;
      nights.push(n.job.q.nights);
      expect(await collectResult('away', { key: n.job.key, offers: [] }, s.deps)).toMatchObject({ stored: true });
    }
    expect(nights.length).toBeGreaterThan(1);
    expect(nights.indexOf(10)).toBe(nights.length - 1);

    await dealsView(s.party.between({ start: '2027-02-16', end: '2027-02-25' }), s.deps);
    s.now.t += 73 * 3600_000;
    const left = await collectNext('away', s.deps);
    expect(left.job?.q.nights).not.toBe(9);
    expect([...(s.deps.cache as MemoryCache).rows.keys()].filter((k) => k.startsWith('later:'))).toEqual([]);
  });
});

describe('the collector plan', () => {
  it('notes the searches of every Party for its dates, without anyone opening a Deals page', async () => {
    const s = setup();
    const away = fake('away', ['val-thorens', 'tignes'], ['lodging'], 400, 'EUR', { offsite: true });
    s.deps.sources = [...fakeSources(), away];
    const later = setup({ windowStart: '2027-03-06', windowEnd: '2027-03-13' }).party;
    const decided = setup({ windowStart: '2027-03-13', windowEnd: '2027-03-20' }).party;
    decided.locked = true;
    const past = setup({ windowStart: '2026-11-07', windowEnd: '2026-11-14' }).party;

    // Two Parties count: one start date each, two resorts the site covers.
    expect(await collectPlan('away', [s.party, later, decided, past], s.deps)).toEqual({ planned: true, parties: 2, searches: 4, fresh: 0, added: 4, left: 0 });
    expect(away.calls.length).toBe(0);

    // The first Party's searches are handed out first.
    const next = await collectNext('away', s.deps);
    expect(next.job!.q).toMatchObject({ start: '2027-02-13', adults: 2 });
    await collectResult('away', { key: next.job!.key, offers: [] }, s.deps);

    // Planning again adds nothing: one search is answered and the others are already noted.
    expect(await collectPlan('away', [s.party, later], s.deps)).toEqual({ planned: true, parties: 2, searches: 4, fresh: 1, added: 0, left: 0 });
    // Ten hours on the answer still counts. In its last hour it is wanted again, so a run every
    // 12 hours renews what the run before it fetched, and the collector is handed that search.
    s.now.t += 10 * 3600_000;
    expect(await collectPlan('away', [s.party, later], s.deps)).toMatchObject({ fresh: 1, added: 0 });
    s.now.t += 1.9 * 3600_000;
    expect(await collectPlan('away', [s.party, later], s.deps)).toMatchObject({ fresh: 0, added: 1 });
    const again = new Set<string>();
    for (let i = 0; i < 4; i++) {
      const n = await collectNext('away', s.deps);
      again.add(n.job!.key);
      await collectResult('away', { key: n.job!.key, offers: [] }, s.deps);
    }
    expect(again.has(next.job!.key)).toBe(true);
    expect(again.size).toBe(4);
    expect(await collectPlan('sunweb', [s.party], s.deps)).toEqual({ planned: false, reason: 'not a collector source' });
  });
});

describe('an off-site source', () => {
  it('is run by the collector, and only well-formed offers for the asked resort are kept', async () => {
    const s = setup();
    const away = fake('away', ['val-thorens'], ['lodging'], 400, 'EUR', { offsite: true });
    s.deps.sources = [...fakeSources(), away];
    let v = await refreshDeals(s.party, s.deps);
    for (let i = 0; i < 20 && v.jobs.pending > 0; i++) v = await refreshDeals(s.party, s.deps);
    expect(away.calls.length).toBe(0); // the server never runs it
    expect(v.sources.find((x) => x.id === 'away')).toMatchObject({ done: 0, deferred: 1 });

    const next = await collectNext('away', s.deps);
    expect(next.job).toMatchObject({ q: { resortId: 'val-thorens' } });
    expect(next.job!.url).toBeUndefined();
    const good = { source: 'someone-else', ref: 'a1', resortId: 'val-thorens', start: next.job!.q.start, nights: 7, title: 'Flat for 4', lodging: 'apartment',
      includes: ['lodging'], pricePerPerson: 400, currency: 'EUR', url: 'https://away.example/a1', room: { checked: true, text: 'one apartment that sleeps 4.' },
      image: 'https://photos.away.example/a1.jpg', partyPrice: 1600 };
    const saved = await collectResult('away', { key: next.job!.key, offers: [
      good, { ...good, ref: 'a2', resortId: 'tignes' }, { ...good, ref: 'a3', pricePerPerson: -5 }, { ...good, ref: 'a4', url: 'javascript:alert(1)' },
      { ...good, ref: 'a5', includes: ['everything'] }, 'junk', null,
      { ...good, ref: 'a6', title: 'Studio', room: undefined, noRoom: 'Studio sleeps 1', image: 'http://plain.example/a6.jpg' }] }, s.deps);
    expect(saved).toMatchObject({ stored: true, offers: 2 });

    v = await dealsView(s.party, s.deps);
    expect(v.sources.find((x) => x.id === 'away')).toMatchObject({ done: 1, deferred: 0, offers: 2 });
    const flat = v.deals.filter((d) => d.offer.source === 'away'); // filed under the real source id
    // What the collector said about room is kept: the flat carries its room line, and the studio is hidden with its reason.
    expect(flat.map((d) => [d.offer.title, d.offer.room])).toEqual([['Flat for 4', { checked: true, text: 'one apartment that sleeps 4.' }]]);
    expect(v.hidden!.map((h) => [h.title, h.why])).toEqual([['Studio', 'Studio sleeps 1']]);
    // So are its photo and the price for the whole group.
    expect(flat[0]!.offer.image).toBe('https://photos.away.example/a1.jpg');
    expect(flat[0]!.offer.quote).toMatchObject({ total: 1600 });
  });
});


describe('the saved summary of a search', () => {
  /** Counts the cache rows each request asks for: the database bills every row it reads. */
  function counted(deps: DealDeps) {
    const cache = deps.cache as MemoryCache;
    const read = { keys: 0 };
    const getMany = cache.getMany.bind(cache);
    cache.getMany = async (keys: string[]) => {
      read.keys += keys.length;
      return getMany(keys);
    };
    return read;
  }
  const summaryRow = (deps: DealDeps) => [...(deps.cache as MemoryCache).rows.values()].find((r) => r.key.startsWith('summary:'))!;

  it('lets a progress round read a few rows instead of every answer', async () => {
    const { party, deps, run } = setup({ windowEnd: '2027-02-28' });
    const read = counted(deps);
    const done = await run();
    expect(done.jobs.total).toBeGreaterThan(60);
    read.keys = 0;
    const v = await refreshDeals(party, deps, false);
    expect(v.jobs).toEqual(done.jobs);
    expect(read.keys).toBeLessThan(12);
    // One start date's deals read that date's answers, not the other dates'.
    read.keys = 0;
    await dealsView(party, deps, v.starts[0]!);
    expect(read.keys).toBeLessThan(done.jobs.total / 2);
  });

  it('answers a round of searches without reading the summary twice, and names the dates that changed', async () => {
    const { party, deps } = setup({ windowEnd: '2027-02-28' });
    await refreshDeals(party, deps, false);
    const read = counted(deps);
    const v = await refreshDeals(party, deps, false);
    // The summary with the rates, the few searches it is about to run, and the rates again.
    expect(read.keys).toBeLessThan(10);
    const same = await dealsView(party, deps, false, true);
    expect({ ...v, changed: undefined }).toEqual({ ...same, changed: undefined });

    // Asking only for the dates each round names ends with the same deals as asking for all of them.
    const byStart = new Map<string, unknown>();
    for (const s of v.starts) byStart.set(s, (await dealsView(party, deps, s)).deals);
    let asked = 0;
    for (let i = 0, r = v; i < 60 && r.jobs.pending > 0; i++) {
      r = await refreshDeals(party, deps, false);
      expect(r.changed!.length).toBeGreaterThan(0);
      for (const s of r.changed!) { byStart.set(s, (await dealsView(party, deps, s)).deals); asked++; }
      expect(r.changed!.length).toBeLessThan(r.starts.length);
    }
    expect(asked).toBeGreaterThan(0);
    for (const s of v.starts) expect(byStart.get(s)).toEqual((await dealsView(party, deps, s)).deals);
  });

  it('names every date as changed when the exchange rates are read, since they set every price', async () => {
    const { party, deps } = setup({ windowEnd: '2027-02-28' });
    const v = await refreshDeals(party, deps, false);
    expect([...v.changed!].sort()).toEqual([...v.starts].sort());
  });

  it('does not search again for what another Party already found', async () => {
    const { party, deps, run, sources } = setup();
    await dealsView(party, deps, false, true);
    const before = JSON.parse(JSON.stringify(summaryRow(deps)));
    await run();
    const calls = sources.reduce((n, s) => n + s.calls.length, 0);
    // The summary as it was before the search: what this Party would hold if another one had done the searching.
    await deps.cache.put(before);
    const v = await run();
    expect(sources.reduce((n, s) => n + s.calls.length, 0)).toBe(calls);
    expect(v.jobs.pending).toBe(0);
    expect(v.deals.length).toBeGreaterThan(0);
  });

  it('is rebuilt from the answers when a page opens, and by itself after ten minutes', async () => {
    const { party, deps, run, now } = setup();
    await dealsView(party, deps, false, true);
    const before = JSON.parse(JSON.stringify(summaryRow(deps)));
    const done = await run();
    await deps.cache.put(before);
    expect((await dealsView(party, deps, false)).jobs.pending).toBeGreaterThan(0); // the stale summary
    expect((await dealsView(party, deps, false, true)).jobs).toEqual(done.jobs);
    await deps.cache.put(before);
    now.t += 11 * 60_000;
    expect((await dealsView(party, deps, false)).jobs.pending).toBe(0);
  });
});
