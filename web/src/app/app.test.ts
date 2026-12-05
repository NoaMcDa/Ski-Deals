import { describe, expect, it } from 'vitest';
import { candidateStarts } from './deals';
import { deserialize, sampleParty, serialize } from './serialize';

describe('sample Party', () => {
  const stored = sampleParty();
  const party = deserialize(stored);

  it('round-trips through storage', () => {
    expect(serialize(stored.id, stored.createdAt, party)).toEqual(stored);
  });

  it('finds the dates and budget that fit the four who filled in', () => {
    expect(party.possibleStartDates()).toEqual(['2027-02-13']);
    expect(party.sharedPriceRanges()).toEqual([{ minIls: 6000, maxIls: 8000 }]);
    expect(party.pendingMembers().sort()).toEqual(['dana', 'gal']);
  });

  it('starts with no trip options: the admin adds them from the live deals', () => {
    expect(party.votingOpen).toBe(false);
    expect(party.options.size).toBe(0);
    expect(candidateStarts(party)).toEqual(['2027-02-13']);
  });
});
