/**
 * The browser side of the shared Party API. Parties live on the server (Cloudflare D1);
 * this browser keeps only its private member key for each Party it created or joined,
 * plus the deals it picked to compare.
 */
import { useSyncExternalStore } from 'react';
import { isComplete, type Party, type PartySettings, type TripDates } from '../lib';
import type { Action, PartyView } from '../server/api';
import { orderDeals, type Deal, type DealsView } from './deals';
import { deserialize } from './serialize';

export interface Access {
  memberId: string;
  key: string;
}

interface Local {
  version: 2;
  /** Party id -> this browser's member key for it. */
  keys: Record<string, Access>;
  /** Party id, with the picked trip dates when there are any -> deal ids picked for comparison (at most 3). Each pick of dates has its own, because its deals are other deals. */
  compare: Record<string, string[]>;
  /** Party id -> the members the admin's "who is going" filter keeps. Missing means everyone. Kept on this browser only. */
  who?: Record<string, string[]>;
  /** Party id -> the start and end date picked on the Deals page. Missing means every date. Kept on this browser only. */
  trips?: Record<string, TripDates>;
}

interface State extends Local {
  views: Record<string, PartyView>;
  /** Party id -> its live deals and how far the search has got. */
  deals: Record<string, DealsView>;
  /** Party id -> why its deals could not be loaded. */
  dealErrors: Record<string, string>;
  /** Party id -> why it could not be loaded. */
  errors: Record<string, { status: number; message: string }>;
}

const KEY = 'ski-deals:v2';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function loadLocal(): Local {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as Local;
      if (s.version === 2) {
        // Picks saved before the nights were part of every deal's id match no deal any more, and would only fill the 3 places.
        const compare = Object.fromEntries(Object.entries(s.compare ?? {}).map(([k, ids]) => [k, ids.filter((d) => /~\d+n~\d{8}$/.test(d))]));
        return { ...s, compare };
      }
    }
  } catch {
    // Unreadable storage: start empty.
  }
  return { version: 2, keys: {}, compare: {} };
}

let state: State = { ...loadLocal(), views: {}, errors: {}, deals: {}, dealErrors: {} };
const listeners = new Set<() => void>();

function commit(next: State) {
  state = next;
  try {
    const { version, keys, compare, who, trips } = state;
    localStorage.setItem(KEY, JSON.stringify({ version, keys, compare, who, trips }));
  } catch {
    // Storage blocked: keys last for this tab only.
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

async function api<T>(path: string, init: { method?: string; body?: unknown; key?: string } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/${path}`, {
      method: init.method ?? 'GET',
      headers: {
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(init.key ? { 'x-member-key': init.key } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Can’t reach the server. Check your connection and try again.');
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? `The server answered ${res.status}`);
  return data as T;
}

function setView(view: PartyView) {
  const errors = { ...state.errors };
  delete errors[view.id];
  const scope = scopeQuery(view.id);
  commit({ ...state, views: { ...state.views, [view.id]: view }, errors });
  // A change by the admin can end a filter (picked dates now outside the window): its deals must not stay on screen as the Party's.
  if (state.deals[view.id] && scopeQuery(view.id) !== scope) dropDeals(view.id);
}

const partyCache = new WeakMap<object, Party>();

/** The Party in a view as a live object. Read-only: change it through act(). */
export function partyOf(view: PartyView): Party | null {
  if (!view.party) return null;
  let p = partyCache.get(view.party);
  if (!p) {
    p = deserialize(view.party);
    partyCache.set(view.party, p);
  }
  return p;
}

export async function loadParty(id: string): Promise<void> {
  try {
    setView(await api<PartyView>(`parties/${encodeURIComponent(id)}`, { key: state.keys[id]?.key }));
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    // A Party that is gone (its admin deleted it) must not stay on screen from the last good load.
    const views = { ...state.views };
    if (e.status === 404) delete views[id];
    commit({ ...state, views, errors: { ...state.errors, [id]: { status: e.status, message: e.message } } });
  }
}

interface Created {
  id: string;
  memberId: string;
  key: string;
  view: PartyView;
}

function remember(c: Created) {
  commit({ ...state, keys: { ...state.keys, [c.id]: { memberId: c.memberId, key: c.key } } });
  setView(c.view);
}

export async function createParty(adminName: string, settings: PartySettings): Promise<string> {
  const c = await api<Created>('parties', { method: 'POST', body: { adminName, settings } });
  remember(c);
  return c.id;
}

export async function createSample(): Promise<string> {
  const c = await api<Created>('parties/sample', { method: 'POST' });
  remember(c);
  return c.id;
}

export async function joinParty(id: string, name: string): Promise<void> {
  remember(await api<Created>(`parties/${encodeURIComponent(id)}/join`, { method: 'POST', body: { name } }));
}

export async function act(id: string, action: Action): Promise<void> {
  // A deal found for some members or for picked dates exists only for those, so the server is told which.
  if (action.type === 'addOption') {
    const who = whoOf(id);
    const trip = tripOf(id);
    action = { ...action, ...(who ? { who } : {}), ...(trip ? { trip } : {}) };
  }
  const view = await api<PartyView>(`parties/${encodeURIComponent(id)}/actions`, {
    method: 'POST',
    body: action,
    key: state.keys[id]?.key,
  });
  setView(view);
}

/** Deletes the Party for everyone. Only its admin may. Forget it in this browser afterwards with forgetParty. */
export async function deleteParty(id: string): Promise<void> {
  await api(`parties/${encodeURIComponent(id)}`, { method: 'DELETE', key: state.keys[id]?.key });
}

/** Takes this browser's member out of the Party. Forget it in this browser afterwards with forgetParty. */
export async function leaveParty(id: string): Promise<void> {
  await api(`parties/${encodeURIComponent(id)}/actions`, { method: 'POST', body: { type: 'leave' }, key: state.keys[id]?.key });
}

/** Drop this browser's key for a Party. Without it, this browser can't open the Party again. */
export function forgetParty(id: string) {
  const keys = { ...state.keys };
  delete keys[id];
  const views = { ...state.views };
  delete views[id];
  commit({ ...state, keys, views });
}

const compareKey = (id: string) => {
  const trip = tripOf(id);
  return trip ? `${id}|${trip.start}|${trip.end}` : id;
};

/** The deals picked for comparison among those of the dates in force. */
export const compareOf = (id: string): string[] => state.compare[compareKey(id)] ?? [];

export function toggleCompare(partyId: string, dealId: string): boolean {
  const cur = compareOf(partyId);
  if (!cur.includes(dealId) && cur.length >= 3) return false;
  const next = cur.includes(dealId) ? cur.filter((x) => x !== dealId) : [...cur, dealId];
  commit({ ...state, compare: { ...state.compare, [compareKey(partyId)]: next } });
  return true;
}

// ----- live deals -----

/**
 * The "who is going" filter as it applies now, or null for everyone. It is the admin's alone, and
 * holds only members who filled in: at least two of them, and fewer than all.
 */
export function whoOf(id: string): string[] | null {
  const ids = state.who?.[id];
  const view = state.views[id];
  const party = view && partyOf(view);
  if (!ids || !party || !view.isAdmin) return null;
  const complete = [...party.members.values()].filter(isComplete).map((m) => m.id);
  const keep = complete.filter((m) => ids.includes(m));
  return keep.length >= 2 && keep.length < complete.length ? keep : null;
}

/** The picked start and end date as they apply now, or null for every date. Dates the admin has since moved out of the window no longer apply. */
export function tripOf(id: string): TripDates | null {
  const trip = state.trips?.[id];
  const view = state.views[id];
  const party = view && partyOf(view);
  if (!trip || !party) return null;
  try {
    party.checkTripDates(trip);
    return trip;
  } catch {
    return null;
  }
}

/** Drops the loaded deals, with a change of filter if there is one. useDeals sees that the filters changed and loads the new ones. */
function dropDeals(id: string, patch: Pick<Local, 'who' | 'trips'> = {}) {
  const deals = { ...state.deals };
  delete deals[id];
  commit({ ...state, ...patch, deals });
}

/** Sets or clears (null) the "who is going" filter. */
export function setWho(id: string, ids: string[] | null) {
  const who = { ...state.who };
  if (ids) who[id] = ids;
  else delete who[id];
  dropDeals(id, { who });
}

/** Sets or clears (null) the trip's start and end date. */
export function setTrip(id: string, trip: TripDates | null) {
  const trips = { ...state.trips };
  if (trip) trips[id] = trip;
  else delete trips[id];
  dropDeals(id, { trips });
}

/** The filters in force, as the query the server takes ("&who=…&from=…&to=…"). Empty for none. */
export function scopeQuery(id: string): string {
  const who = whoOf(id);
  const trip = tripOf(id);
  return (who ? `&who=${encodeURIComponent(who.join(','))}` : '') + (trip ? `&from=${trip.start}&to=${trip.end}` : '');
}

function setDeals(id: string, view: DealsView) {
  const dealErrors = { ...state.dealErrors };
  delete dealErrors[id];
  commit({ ...state, deals: { ...state.deals, [id]: view }, dealErrors });
}

const searching = new Set<string>();
/** The most batches one visit asks for, so a site that keeps failing can't loop forever. */
const MAX_ROUNDS = 400;
/** Most rounds only report progress; the deals themselves are fetched every few rounds. */
const DEALS_EVERY = 6;

/** Asks again when the server was briefly over its limit (503), which a moment later it no longer is. */
async function patient<T>(ask: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await ask();
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 503 || attempt >= 3) throw e;
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
}

/**
 * Loads the Party's deals, then keeps asking the server to run the next few searches until
 * none are pending. Safe to call often: one search loop runs per Party at a time.
 */
export async function loadDeals(id: string, search = true): Promise<void> {
  const path = `parties/${encodeURIComponent(id)}/deals`;
  const key = state.keys[id]?.key;
  // The filters this load is for. If they change meanwhile, this load stops showing its answers.
  const scope = scopeQuery(id);
  const current = () => scopeQuery(id) === scope;
  const loop = `${id}|${scope}`;
  try {
    // The deals come one start date at a time: each request stays small, and the list fills as they arrive.
    const byStart = new Map<string, Deal[]>();
    const hiddenByStart = new Map<string, NonNullable<DealsView['hidden']>>();
    let view = await patient(() => api<DealsView>(`${path}?deals=0${scope}`, { key }));
    const show = (progress: DealsView) => {
      if (!current()) return;
      const hidden = new Map([...hiddenByStart.values()].flat().map((h) => [h.id, h]));
      view = { ...progress, deals: orderDeals([...byStart.values()].flat(), progress.skiFirst), hidden: [...hidden.values()] };
      setDeals(id, view);
    };
    /** Without `only`, the deals of every start date. */
    const fetchDeals = async (only?: ReadonlySet<string>) => {
      for (const start of view.starts) {
        if (!current()) return;
        if (only && !only.has(start)) continue;
        const part = await patient(() => api<DealsView>(`${path}?start=${start}${scope}`, { key }));
        byStart.set(start, part.deals);
        hiddenByStart.set(start, part.hidden ?? []);
        show(part);
      }
    };
    const before = state.deals[id];
    if (before) setDeals(id, { ...view, deals: before.deals, hidden: before.hidden });
    await fetchDeals();
    if (view.starts.length === 0) show(view);
    if (!search || searching.has(loop)) return;
    searching.add(loop);
    try {
      let stale = false;
      // Building the deals of a date is the heaviest thing the server does, so between rounds only the dates with new answers are asked for.
      let changed = new Set<string>();
      for (let round = 0; round < MAX_ROUNDS && view.jobs.pending > 0 && current(); round++) {
        const progress = await patient(() => api<DealsView>(`${path}/refresh?deals=0${scope}`, { method: 'POST', key }));
        show(progress);
        for (const start of progress.changed ?? progress.starts) changed.add(start);
        stale = true;
        // While the list is still empty, fetch as soon as any site has offers: the first deals should not wait six rounds.
        if (round % DEALS_EVERY === DEALS_EVERY - 1 || (view.deals.length === 0 && view.sources.some((x) => x.offers > 0))) {
          await fetchDeals(changed);
          changed = new Set();
        }
      }
      // Once at the end, every date: the collector or another Party may have added answers meanwhile.
      if (stale) await fetchDeals();
    } finally {
      searching.delete(loop);
    }
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    // A load for filters that are no longer in force has nothing to say about the ones that are.
    if (!current()) return;
    commit({ ...state, dealErrors: { ...state.dealErrors, [id]: e.message } });
  }
}

export const isSearching = (id: string) => searching.has(`${id}|${scopeQuery(id)}`);
