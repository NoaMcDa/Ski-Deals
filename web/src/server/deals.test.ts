import { describe, expect, it } from 'vitest';
import { Party, priceRange } from '../lib';
import { dealsView, MemoryCache, refreshDeals, type DealDeps } from './deals';
import { fake, fakeSources } from './fakes';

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
    const sun = by('sunweb', 'val-thorens');
    expect(sun.base).toBe(2500);
    expect(sun.parts.map((p) => [p.label, p.included, p.price, p.estimate])).toEqual([
      ['Flight', false, 1200, false], ['Lodging', true, 0, false], ['Transfer', false, 360, true],
      ['Lift pass', true, 0, false], ['Gear', false, 670, true], ['Food', false, 980, true]]);
    expect(sun.total).toBe(2500 + 1200 + 360 + 670 + 980);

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
