/**
 * Browser storage for Parties. There is no server yet: every Party lives in this
 * browser's localStorage, and "Viewing as" lets one person try the app as each member.
 */
import { useSyncExternalStore } from 'react';
import {
  Party, PartyError, priceRange,
  type DateMode, type IsoDate, type PartySettings, type TripOption, type Vote,
} from '../lib';
import { dealsForParty, inRanges, toOption } from './deals';

interface StoredMember {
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

interface State {
  version: 1;
  parties: Record<string, StoredParty>;
  /** Party id -> member id this browser is acting as. */
  viewer: Record<string, string>;
  /** Party id -> deal ids picked for comparison (at most 3). */
  compare: Record<string, string[]>;
}

const KEY = 'ski-deals:v1';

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

export function sampleParty(): StoredParty {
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
  return serialize(SAMPLE_ID, '2026-12-01T10:00:00.000Z', p);
}

function initialState(): State {
  return { version: 1, parties: { [SAMPLE_ID]: sampleParty() }, viewer: { [SAMPLE_ID]: 'michal' }, compare: {} };
}

// ----- the store -----

let state: State = load();
const listeners = new Set<() => void>();

function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as State;
      if (s.version === 1) return s;
    }
  } catch {
    // Unreadable storage: start again from the sample data.
  }
  return initialState();
}

function commit(next: State) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: keep working in memory.
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useAppState(): State {
  return useSyncExternalStore(subscribe, () => state);
}

const partyCache = new WeakMap<StoredParty, Party>();

/** The Party as a live object. Read-only: change it through updateParty. */
export function partyFrom(s: StoredParty): Party {
  let p = partyCache.get(s);
  if (!p) {
    p = deserialize(s);
    partyCache.set(s, p);
  }
  return p;
}

/** Apply a change; a PartyError leaves the Party as it was and is rethrown. */
export function updateParty(id: string, change: (p: Party) => void) {
  const stored = state.parties[id];
  if (!stored) throw new PartyError('No such Party');
  const p = deserialize(stored);
  change(p);
  commit({ ...state, parties: { ...state.parties, [id]: serialize(id, stored.createdAt, p) } });
}

export function newId(name: string): string {
  const slug = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20);
  return `${slug || 'x'}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createParty(adminName: string, settings: PartySettings): string {
  const adminId = newId(adminName);
  const p = new Party(adminId, adminName.trim(), settings);
  const id = newId(settings.title);
  commit({
    ...state,
    parties: { ...state.parties, [id]: serialize(id, new Date().toISOString(), p) },
    viewer: { ...state.viewer, [id]: adminId },
  });
  return id;
}

export function deleteParty(id: string) {
  const parties = { ...state.parties };
  delete parties[id];
  commit({ ...state, parties });
}

export function setViewer(partyId: string, memberId: string) {
  commit({ ...state, viewer: { ...state.viewer, [partyId]: memberId } });
}

export function toggleCompare(partyId: string, dealId: string): boolean {
  const cur = state.compare[partyId] ?? [];
  if (!cur.includes(dealId) && cur.length >= 3) return false;
  const next = cur.includes(dealId) ? cur.filter((x) => x !== dealId) : [...cur, dealId];
  commit({ ...state, compare: { ...state.compare, [partyId]: next } });
  return true;
}

export function resetSampleData() {
  commit(initialState());
}
