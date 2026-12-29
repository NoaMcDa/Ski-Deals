import { describe, expect, it } from 'vitest';
import { candidateStarts, optionOf } from './deals';
import { liftsRun } from './resorts';
import { deserialize, sampleParty, serialize } from './serialize';
import { newPartySettings } from '../pages/PartyForm';

describe('the vote option of a deal', () => {
  it('is found by the deal’s id, or by the id without nights it had before', () => {
    const p = deserialize(sampleParty());
    const option = (id: string, nights: number) => ({ id, nights, title: id, resort: 'Val Thorens', country: 'France', start: '2027-02-13', pricePerPersonIls: 5000, kind: 'self-assembled' as const });
    p.addOption('michal', option('residence~a~20270213', 7));
    p.addOption('michal', option('residence~b~10n~20270213', 10));
    expect(optionOf(p, { id: 'residence~a~7n~20270213', nights: 7 })?.id).toBe('residence~a~20270213');
    // The same stay for 10 nights is another deal, not the one in the vote.
    expect(optionOf(p, { id: 'residence~a~10n~20270213', nights: 10 })).toBeUndefined();
    expect(optionOf(p, { id: 'residence~b~10n~20270213', nights: 10 })?.id).toBe('residence~b~10n~20270213');
  });
});

describe('sample Party', () => {
  const stored = sampleParty();
  const party = deserialize(stored);

  it('round-trips through storage', () => {
    expect(serialize(stored.id, stored.createdAt, party)).toEqual(stored);
  });

  it('finds the dates and budget that fit the four who filled in', () => {
    expect(party.possibleStartDates()).toEqual(['2027-02-13']);
    // Shira's top range is 6,000 to 8,000; the range below it counts too.
    expect(party.sharedPriceRanges()).toEqual([{ minIls: 4000, maxIls: 6000 }, { minIls: 6000, maxIls: 8000 }]);
    expect(party.pendingMembers().sort()).toEqual(['dana', 'gal']);
  });

  it('starts with no trip options: the admin adds them from the live deals', () => {
    expect(party.votingOpen).toBe(false);
    expect(party.options.size).toBe(0);
    expect(candidateStarts(party)).toEqual(['2027-02-13']);
  });
});

describe('resort season', () => {
  it('counts the day before the trip ends as its last ski day', () => {
    // Val Gardena plans to close on Sunday 4 April 2027.
    expect(liftsRun('val-gardena', '2027-03-29', 7)).toBe(true);
    expect(liftsRun('val-gardena', '2027-03-30', 7)).toBe(false);
  });

  it('does not limit resorts without a closing date, or later seasons', () => {
    expect(liftsRun('zermatt', '2027-04-23', 7)).toBe(true);
    expect(liftsRun('val-gardena', '2028-02-05', 7)).toBe(true);
  });
});

describe('new Party form', () => {
  it('offers dates from 1 February to 30 April 2027', () => {
    expect(newPartySettings()).toMatchObject({ windowStart: '2027-02-01', windowEnd: '2027-04-30' });
  });
});
