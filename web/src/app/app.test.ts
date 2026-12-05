import { describe, expect, it } from 'vitest';
import { candidateStarts, dealsForParty, findDeal, isSkiIn, toOption } from './deals';
import { deserialize, sampleParty, serialize } from './serialize';

describe('sample Party', () => {
  const stored = sampleParty();
  const party = deserialize(stored);

  it('round-trips through storage', () => {
    expect(serialize(stored.id, stored.createdAt, party)).toEqual(stored);
  });

  it('finds the dates and budget that fit the four who filled in', () => {
    expect(party.possibleStartDates()).toEqual(['2027-02-14']);
    expect(party.sharedPriceRanges()).toEqual([{ minIls: 6000, maxIls: 8000 }]);
    expect(party.pendingMembers().sort()).toEqual(['dana', 'gal']);
  });

  it('opens the vote with options that fit everyone', () => {
    expect(party.votingOpen).toBe(true);
    expect(party.options.size).toBe(5);
    expect(party.shortlist().fitsEveryone).toBe(true);
  });
});

describe('deals', () => {
  const party = deserialize(sampleParty());

  it('only uses chosen suppliers and countries, and searches the dates that fit', () => {
    expect(candidateStarts(party)).toEqual(['2027-02-14']);
    const deals = dealsForParty(party);
    expect(deals.length).toBeGreaterThan(5);
    for (const d of deals) {
      expect(['France', 'Italy', 'Austria']).toContain(d.resort.country);
      if (d.offer.supplierId) expect(party.settings.packageSuppliers).toContain(d.offer.supplierId);
      expect(d.total).toBe(d.base + d.parts.reduce((s, p) => s + p.price, 0));
    }
  });

  it('puts ski-in, ski-out first when the Party prefers it', () => {
    const deals = dealsForParty(party);
    const firstOther = deals.findIndex((d) => !isSkiIn(d));
    expect(deals.slice(firstOther).some(isSkiIn)).toBe(false);
    party.settings = { ...party.settings, skiInSkiOut: false };
    const byPrice = dealsForParty(party);
    expect(byPrice.map((d) => d.total)).toEqual([...byPrice.map((d) => d.total)].sort((a, b) => a - b));
  });

  it('finds a deal by id and turns it into a valid option', () => {
    const p = deserialize(sampleParty());
    const d = dealsForParty(party).find((x) => !p.options.has(x.id))!;
    expect(findDeal(party, d.id)?.total).toBe(d.total);
    p.addOption('michal', toOption(d));
    expect(p.options.has(d.id)).toBe(true);
  });
});
