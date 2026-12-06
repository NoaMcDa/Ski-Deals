/**
 * The browser side of the shared Party API. Parties live on the server (Cloudflare D1);
 * this browser keeps only its private member key for each Party it created or joined,
 * plus the deals it picked to compare.
 */
import { useSyncExternalStore } from 'react';
import type { Party, PartySettings } from '../lib';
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
  /** Party id -> deal ids picked for comparison (at most 3). */
  compare: Record<string, string[]>;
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
      if (s.version === 2) return s;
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
    const { version, keys, compare } = state;
    localStorage.setItem(KEY, JSON.stringify({ version, keys, compare }));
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
  commit({ ...state, views: { ...state.views, [view.id]: view }, errors });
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
    commit({ ...state, errors: { ...state.errors, [id]: { status: e.status, message: e.message } } });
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
  const view = await api<PartyView>(`parties/${encodeURIComponent(id)}/actions`, {
    method: 'POST',
    body: action,
    key: state.keys[id]?.key,
  });
  setView(view);
}

/** Drop this browser's key for a Party. Without it, this browser can't open the Party again. */
export function forgetParty(id: string) {
  const keys = { ...state.keys };
  delete keys[id];
  const views = { ...state.views };
  delete views[id];
  commit({ ...state, keys, views });
}

export function toggleCompare(partyId: string, dealId: string): boolean {
  const cur = state.compare[partyId] ?? [];
  if (!cur.includes(dealId) && cur.length >= 3) return false;
  const next = cur.includes(dealId) ? cur.filter((x) => x !== dealId) : [...cur, dealId];
  commit({ ...state, compare: { ...state.compare, [partyId]: next } });
  return true;
}

// ----- live deals -----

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
  try {
    // The deals come one start date at a time: each request stays small, and the list fills as they arrive.
    const byStart = new Map<string, Deal[]>();
    const hiddenByStart = new Map<string, NonNullable<DealsView['hidden']>>();
    let view = await patient(() => api<DealsView>(`${path}?deals=0`, { key }));
    const show = (progress: DealsView) => {
      const hidden = new Map([...hiddenByStart.values()].flat().map((h) => [h.id, h]));
      view = { ...progress, deals: orderDeals([...byStart.values()].flat(), progress.skiFirst), hidden: [...hidden.values()] };
      setDeals(id, view);
    };
    const fetchDeals = async () => {
      for (const start of view.starts) {
        const part = await patient(() => api<DealsView>(`${path}?start=${start}`, { key }));
        byStart.set(start, part.deals);
        hiddenByStart.set(start, part.hidden ?? []);
        show(part);
      }
    };
    const before = state.deals[id];
    if (before) setDeals(id, { ...view, deals: before.deals, hidden: before.hidden });
    await fetchDeals();
    if (view.starts.length === 0) show(view);
    if (!search || searching.has(id)) return;
    searching.add(id);
    try {
      let stale = false;
      for (let round = 0; round < MAX_ROUNDS && view.jobs.pending > 0; round++) {
        show(await patient(() => api<DealsView>(`${path}/refresh?deals=0`, { method: 'POST', key })));
        stale = true;
        if (round % DEALS_EVERY === DEALS_EVERY - 1) {
          await fetchDeals();
          stale = false;
        }
      }
      if (stale) await fetchDeals();
    } finally {
      searching.delete(id);
    }
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    commit({ ...state, dealErrors: { ...state.dealErrors, [id]: e.message } });
  }
}

export const isSearching = (id: string) => searching.has(id);
