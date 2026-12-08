/**
 * Party <-> JSON, shared by the browser and the Cloudflare API. No React or browser APIs here.
 */
import {
  Party, priceRange, withLowerRanges,
  type DateMode, type IsoDate, type PartySettings, type TripOption, type Vote,
} from '../lib';

export interface StoredMember {
  id: string;
  name: string;
  dateMode: DateMode | null;
  markedDates: IsoDate[];
  priceRangePicks: number[];
  votes: Record<string, Vote>;
}

export interface StoredParty {
  id: string;
  createdAt: string;
  adminId: string;
  /** Members made admin besides the creator. Missing in Parties saved before there could be more than one. */
  coAdmins?: string[];
  settings: PartySettings;
  members: StoredMember[];
  options: TripOption[];
  votingOpen: boolean;
  locked: boolean;
}



export function serialize(id: string, createdAt: string, p: Party): StoredParty {
  return {
    id,
    createdAt,
    adminId: p.adminId,
    coAdmins: [...p.coAdmins].filter((m) => p.members.has(m)).sort(),
    settings: p.settings,
    members: [...p.members.values()].map((m) => ({
      id: m.id,
      name: m.name,
      dateMode: m.dateMode,
      markedDates: [...m.markedDates].sort(),
      priceRangePicks: [...m.priceRangePicks].sort((a, b) => a - b),
      votes: Object.fromEntries(m.votes),
    })),
    options: [...p.options.values()],
    votingOpen: p.votingOpen,
    locked: p.locked,
  };
}

export function deserialize(s: StoredParty): Party {
  const admin = s.members.find((m) => m.id === s.adminId);
  const p = new Party(s.adminId, admin?.name ?? 'Admin', s.settings);
  p.members.clear();
  for (const m of s.members) {
    p.members.set(m.id, {
      id: m.id,
      name: m.name,
      dateMode: m.dateMode,
      markedDates: new Set(m.markedDates),
      // Picks saved before lower ranges were included automatically are completed here.
      priceRangePicks: withLowerRanges(s.settings.priceRanges, m.priceRangePicks),
      votes: new Map(Object.entries(m.votes)),
    });
  }
  for (const o of s.options) p.options.set(o.id, { ...o });
  for (const m of s.coAdmins ?? []) if (p.members.has(m) && m !== s.adminId) p.coAdmins.add(m);
  p.votingOpen = s.votingOpen;
  p.locked = s.locked;
  return p;
}

// ----- sample data -----

const span = (a: number, b: number) =>
  Array.from({ length: b - a + 1 }, (_, i) => `2027-02-${String(a + i).padStart(2, '0')}`);

export const SAMPLE_ID = 'alps';

export function sampleParty(id: string = SAMPLE_ID, createdAt = '2026-12-01T10:00:00.000Z'): StoredParty {
  const p = new Party('michal', 'Michal', {
    title: 'Ski week in the Alps',
    description: 'A ski week in February in the Alps: France, Italy or Austria. Shared apartment, mixed levels, flying together from Tel Aviv.',
    windowStart: '2027-02-01',
    windowEnd: '2027-02-28',
    tripNights: 7,
    departureAirport: 'TLV',
    priceRanges: [priceRange(4000, 6000), priceRange(6000, 8000), priceRange(8000, 10000), priceRange(10000, 12000)],
    packageSuppliers: ['skideal', 'issta', 'clubmed', 'sunweb', 'ucpa', 'travelski'],
    includeSelfAssembled: true,
    destinationCountries: ['France', 'Italy', 'Austria'],
    skiInSkiOut: true,
  });
  for (const [id, name] of [['yoav', 'Yoav'], ['shira', 'Shira'], ['omer', 'Omer'], ['gal', 'Gal'], ['dana', 'Dana']] as const) {
    p.join(id, name);
  }
  p.setDates('michal', 'whitelist', span(7, 20));
  p.setDates('yoav', 'blacklist', [...span(1, 4), ...span(24, 28)]);
  // Shira is free from Saturday the 13th, so the group's only week is Saturday 13 to Saturday 20: the usual changeover day.
  p.setDates('shira', 'whitelist', span(13, 28));
  p.setDates('omer', 'blacklist', span(1, 6));
  p.pickPriceRanges('michal', [1, 2]);
  p.pickPriceRanges('yoav', [0, 1]);
  p.pickPriceRanges('shira', [1]);
  p.pickPriceRanges('omer', [1, 2, 3]);

  // No trip options yet: the admin adds them from the live deals, then opens the vote.
  return serialize(id, createdAt, p);
}

