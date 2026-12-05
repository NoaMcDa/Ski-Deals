/**
 * Party <-> JSON, shared by the browser and the Cloudflare API. No React or browser APIs here.
 */
import {
  Party, priceRange,
  type DateMode, type IsoDate, type PartySettings, type TripOption, type Vote,
} from '../lib';
import { dealsForParty, inRanges, toOption } from './deals';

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
      priceRangePicks: new Set(m.priceRangePicks),
      votes: new Map(Object.entries(m.votes)),
    });
  }
  for (const o of s.options) p.options.set(o.id, { ...o });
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
    packageSuppliers: ['skideal', 'pingwin', 'issta', 'clubmed', 'snowtrex', 'sunweb', 'esquiades', 'ucpa'],
    includeSelfAssembled: true,
    destinationCountries: ['France', 'Italy', 'Austria'],
    skiInSkiOut: true,
  });
  for (const [id, name] of [['yoav', 'Yoav'], ['shira', 'Shira'], ['omer', 'Omer'], ['gal', 'Gal'], ['dana', 'Dana']] as const) {
    p.join(id, name);
  }
  p.setDates('michal', 'whitelist', span(7, 21));
  p.setDates('yoav', 'blacklist', [...span(1, 4), ...span(24, 28)]);
  p.setDates('shira', 'whitelist', span(14, 28));
  p.setDates('omer', 'blacklist', span(1, 6));
  p.pickPriceRanges('michal', [1, 2]);
  p.pickPriceRanges('yoav', [0, 1]);
  p.pickPriceRanges('shira', [1]);
  p.pickPriceRanges('omer', [1, 2, 3]);

  // The five cheapest deals in the shared budget become the options to vote on.
  const shared = p.sharedPriceRanges();
  const picks = dealsForParty(p).filter((d) => inRanges(d.total, shared));
  const seen = new Set<string>();
  for (const d of picks) {
    if (seen.has(d.resort.id) || seen.size >= 5) continue;
    seen.add(d.resort.id);
    p.addOption('michal', toOption(d));
  }
  p.startVote('michal');
  const ids = [...p.options.keys()];
  const votes: Record<string, number[]> = { michal: [0, 2], yoav: [1, 2], shira: [1, 3], omer: [0, 3, 4] };
  for (const [m, idx] of Object.entries(votes)) {
    for (const i of idx) {
      const oid = ids[i];
      if (oid) p.vote(m, oid, 'yes');
    }
  }
  return serialize(id, createdAt, p);
}

