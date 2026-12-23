/**
 * The shared Party API. Runs on Cloudflare Pages Functions (functions/api/[[path]].ts) with
 * D1 storage, and in tests with an in-memory store. It applies every change through the
 * Party rules in src/lib, so the browser and the server can't disagree.
 *
 * Access has no accounts: the Party id in the invite link is a long random secret, and each
 * member gets a private key when they create or join a Party. The server keeps only a hash
 * of each key. People who join wait as pending until the admin approves them.
 */
import { isComplete, Party, PartyError, type DateMode, type IsoDate, type PartySettings, type TripDates } from '../lib';
import { optionOf, toOption } from '../app/deals';
import { collectNext, collectPlan, collectResult, dealsView, findDeal, refreshDeals, type DealDeps } from './deals';
import { deserialize, sampleParty, serialize, type StoredParty } from '../app/serialize';

export interface PendingMember {
  id: string;
  name: string;
  keyHash: string;
  requestedAt: string;
}

export interface Access {
  /** key hash -> member id, for approved members and the admin */
  keys: Record<string, string>;
  pending: PendingMember[];
}

export interface PartyRow {
  id: string;
  version: number;
  party: StoredParty;
  access: Access;
}

export interface PartyStore {
  get(id: string): Promise<PartyRow | null>;
  /** Deletes the Party and everything stored with it. */
  remove(id: string): Promise<void>;
  insert(row: PartyRow): Promise<void>;
  /** Saves only if the stored version still equals expectedVersion; returns false otherwise. */
  update(row: PartyRow, expectedVersion: number): Promise<boolean>;
  /** The Parties changed most recently, newest first. */
  list(limit: number): Promise<PartyRow[]>;
}

export interface Me {
  memberId: string;
  name: string;
  status: 'member' | 'pending';
}

export interface PartySummary {
  title: string;
  description: string;
  adminName: string;
  windowStart: IsoDate;
  windowEnd: IsoDate;
  tripNights: number;
  departureAirport: string;
  destinationCountries: string[];
}

/** What a browser gets back. Only approved members see the whole Party. */
export interface PartyView {
  id: string;
  version: number;
  summary: PartySummary;
  party: StoredParty | null;
  me: Me | null;
  isAdmin: boolean;
  pending: { id: string; name: string; requestedAt: string }[];
}

export type Action =
  | { type: 'updateSettings'; settings: PartySettings }
  | { type: 'setConstraints'; mode: DateMode; dates: IsoDate[]; picks: number[] }
  /** `who` names the members the admin's "who is going" filter kept when the deal was found, `trip` the dates picked for it. */
  | { type: 'addOption'; dealId: string; who?: string[]; trip?: TripDates }
  | { type: 'removeOption'; optionId: string }
  | { type: 'startVote' }
  | { type: 'closeVote' }
  | { type: 'vote'; optionId: string }
  | { type: 'unvote'; optionId: string }
  | { type: 'approve'; memberId: string }
  | { type: 'decline'; memberId: string }
  | { type: 'removeMember'; memberId: string }
  | { type: 'leave' }
  | { type: 'setAdmin'; memberId: string; admin: boolean };

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const MAX_MEMBERS = 50;
const MAX_PENDING = 50;
const MAX_NAME = 40;
const MAX_BODY = 64 * 1024;

// ----- keys and ids -----

function randomToken(bytes: number): string {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function hashKey(key: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function memberIdFor(name: string): string {
  const slug = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 16);
  return `${slug || 'm'}-${randomToken(4)}`;
}

function cleanName(raw: unknown): string {
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (!name) throw new HttpError(400, 'Tell the group your name');
  if (name.length > MAX_NAME) throw new HttpError(400, `Names can be up to ${MAX_NAME} characters`);
  return name;
}

// ----- views -----

/** Whether a member is an admin of the stored Party: its creator or one made admin. */
const isAdminOf = (p: StoredParty, memberId: string) => memberId === p.adminId || (p.coAdmins ?? []).includes(memberId);

function summaryOf(p: StoredParty): PartySummary {
  const s = p.settings;
  return {
    title: s.title,
    description: s.description,
    adminName: p.members.find((m) => m.id === p.adminId)?.name ?? '',
    windowStart: s.windowStart,
    windowEnd: s.windowEnd,
    tripNights: s.tripNights,
    departureAirport: s.departureAirport,
    destinationCountries: s.destinationCountries,
  };
}

async function whoIs(row: PartyRow, key: string | null): Promise<Me | null> {
  if (!key) return null;
  const h = await hashKey(key);
  const memberId = row.access.keys[h];
  if (memberId) {
    const m = row.party.members.find((x) => x.id === memberId);
    return m ? { memberId, name: m.name, status: 'member' } : null;
  }
  const p = row.access.pending.find((x) => x.keyHash === h);
  return p ? { memberId: p.id, name: p.name, status: 'pending' } : null;
}

export async function viewFor(row: PartyRow, key: string | null): Promise<PartyView> {
  const me = await whoIs(row, key);
  const isMember = me?.status === 'member';
  const isAdmin = isMember && isAdminOf(row.party, me!.memberId);
  return {
    id: row.id,
    version: row.version,
    summary: summaryOf(row.party),
    party: isMember ? row.party : null,
    me,
    isAdmin,
    pending: isAdmin ? row.access.pending.map(({ id, name, requestedAt }) => ({ id, name, requestedAt })) : [],
  };
}

// ----- operations -----

async function load(store: PartyStore, id: string): Promise<PartyRow> {
  const row = await store.get(id);
  if (!row) throw new HttpError(404, 'No such Party. Check the invite link.');
  return row;
}

/** Read, change and save, retrying when someone else saved in between. */
async function change(store: PartyStore, id: string, fn: (row: PartyRow) => Promise<void> | void): Promise<PartyRow> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await load(store, id);
    const next: PartyRow = structuredClone(row);
    await fn(next);
    next.version = row.version + 1;
    if (await store.update(next, row.version)) return next;
  }
  throw new HttpError(409, 'Others are saving at the same moment. Try again.');
}

export async function createParty(store: PartyStore, adminName: unknown, settings: PartySettings) {
  const name = cleanName(adminName);
  const id = randomToken(16);
  const adminId = memberIdFor(name);
  const key = randomToken(32);
  const p = new Party(adminId, name, settings);
  const row: PartyRow = {
    id,
    version: 1,
    party: serialize(id, new Date().toISOString(), p),
    access: { keys: { [await hashKey(key)]: adminId }, pending: [] },
  };
  await store.insert(row);
  return { id, memberId: adminId, key, view: await viewFor(row, key) };
}

/** Whether the app is being run on the developer's own computer and not on the public site. */
export const isLocalHost = (hostname: string) => hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';

/** A fresh copy of the sample Party, with you as its admin, to try the app. Development only. */
export async function createSample(store: PartyStore) {
  const id = randomToken(16);
  const key = randomToken(32);
  const party = sampleParty(id, new Date().toISOString());
  const row: PartyRow = { id, version: 1, party, access: { keys: { [await hashKey(key)]: party.adminId }, pending: [] } };
  await store.insert(row);
  return { id, memberId: party.adminId, key, view: await viewFor(row, key) };
}

export async function joinParty(store: PartyStore, id: string, rawName: unknown) {
  const name = cleanName(rawName);
  const key = randomToken(32);
  const keyHash = await hashKey(key);
  const memberId = memberIdFor(name);
  const row = await change(store, id, (r) => {
    if (r.party.locked) throw new HttpError(400, 'This Party is locked');
    if (r.access.pending.length >= MAX_PENDING) throw new HttpError(400, 'Too many people are waiting for approval');
    r.access.pending.push({ id: memberId, name, keyHash, requestedAt: new Date().toISOString() });
  });
  return { id, memberId, key, view: await viewFor(row, key) };
}

export async function applyAction(store: PartyStore, id: string, key: string | null, action: Action, deals?: DealDeps): Promise<PartyView> {
  const row = await change(store, id, async (r) => {
    const me = await whoIs(r, key);
    if (!me) throw new HttpError(403, 'Open this Party from your own invite link');
    if (me.status !== 'member') throw new HttpError(403, 'The admin hasn’t approved you yet');
    const actor = me.memberId;
    const isAdmin = isAdminOf(r.party, actor);
    const requireAdmin = () => {
      if (!isAdmin) throw new HttpError(403, 'Only the admin can do this');
    };
    const p = deserialize(r.party);

    switch (action.type) {
      case 'updateSettings':
        p.updateSettings(actor, action.settings);
        break;
      case 'setConstraints':
        if (action.mode !== 'whitelist' && action.mode !== 'blacklist') throw new PartyError('Pick how you mark days');
        p.setDates(actor, action.mode, asStrings(action.dates));
        p.pickPriceRanges(actor, asNumbers(action.picks));
        break;
      case 'addOption': {
        if (!deals) throw new HttpError(503, 'Deals are not set up on this server');
        requireAdmin();
        const going = action.who ? narrowed(p, isAdmin, action.who) : p;
        const scope = action.trip ? going.between({ start: String(action.trip.start), end: String(action.trip.end) }) : going;
        const deal = await findDeal(scope, String(action.dealId), deals);
        if (!deal) throw new PartyError('That deal is no longer on offer. Refresh the deals.');
        if (optionOf(p, deal)) throw new PartyError('That deal is already in the vote');
        p.addOption(actor, toOption(deal));
        break;
      }
      case 'removeOption':
        p.removeOption(actor, String(action.optionId));
        break;
      case 'startVote':
        p.startVote(actor);
        break;
      case 'closeVote':
        requireAdmin();
        p.votingOpen = false;
        break;
      case 'vote':
        p.vote(actor, String(action.optionId), 'yes');
        break;
      case 'unvote':
        p.unvote(actor, String(action.optionId));
        break;
      case 'approve': {
        requireAdmin();
        const i = r.access.pending.findIndex((x) => x.id === action.memberId);
        if (i < 0) throw new HttpError(404, 'That request is gone');
        if (p.members.size >= MAX_MEMBERS) throw new PartyError(`A Party can have up to ${MAX_MEMBERS} members`);
        const req = r.access.pending[i]!;
        p.join(req.id, req.name);
        r.access.keys[req.keyHash] = req.id;
        r.access.pending.splice(i, 1);
        break;
      }
      case 'decline': {
        requireAdmin();
        r.access.pending = r.access.pending.filter((x) => x.id !== action.memberId);
        break;
      }
      case 'removeMember': {
        requireAdmin();
        if (action.memberId === r.party.adminId) throw new PartyError('The Party’s creator can’t be removed');
        p.dropMember(String(action.memberId));
        for (const [h, mid] of Object.entries(r.access.keys)) if (mid === action.memberId) delete r.access.keys[h];
        break;
      }
      case 'leave': {
        // A member takes themself out: their dates, budget, votes and key go with them.
        if (actor === r.party.adminId) throw new PartyError('The Party’s creator can’t leave. Delete the Party instead.');
        p.dropMember(actor);
        for (const [h, mid] of Object.entries(r.access.keys)) if (mid === actor) delete r.access.keys[h];
        break;
      }
      case 'setAdmin':
        requireAdmin();
        p.setAdmin(actor, String(action.memberId), action.admin === true);
        break;
      default:
        throw new HttpError(400, 'Unknown action');
    }
    r.party = serialize(r.id, r.party.createdAt, p);
  });
  return viewFor(row, key);
}

/**
 * The Party as if only the named members were going: the admin's "who is going" filter on the
 * deals. Only the admin may ask, for at least two members who filled in their dates and budget.
 */
function narrowed(party: Party, isAdmin: boolean, who: unknown): Party {
  if (!isAdmin) throw new HttpError(403, 'Only the admin can choose who is going');
  const ids = [...new Set(Array.isArray(who) ? who.map(String) : String(who).split(','))].filter(Boolean);
  if (ids.length < 2) throw new HttpError(400, 'Choose at least 2 people');
  for (const id of ids) {
    const m = party.members.get(id);
    if (!m || !isComplete(m)) throw new HttpError(400, 'Choose only members who filled in their dates and budget');
  }
  return party.only(ids);
}

function asStrings(x: unknown): string[] {
  if (!Array.isArray(x)) throw new PartyError('Expected a list of dates');
  return x.map(String);
}

function asNumbers(x: unknown): number[] {
  if (!Array.isArray(x)) throw new PartyError('Expected a list of price ranges');
  return x.map(Number);
}

// ----- HTTP -----

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

async function readBody(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > MAX_BODY) throw new HttpError(413, 'Request too large');
  if (!text) return {};
  try {
    const v = JSON.parse(text);
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new HttpError(400, 'Send JSON');
}

/** The Party as an approved member sees it, or a 403. With `who`, narrowed to those members (admin only). */
async function partyForMember(store: PartyStore, id: string, key: string | null, who: string | null = null) {
  const row = await load(store, id);
  const me = await whoIs(row, key);
  if (!me) throw new HttpError(403, 'Open this Party from your own invite link');
  if (me.status !== 'member') throw new HttpError(403, 'The admin hasn’t approved you yet');
  const party = deserialize(row.party);
  return who ? narrowed(party, party.isAdmin(me.memberId), who) : party;
}

/**
 * Routes /api/... requests. The caller passes the storage, so this runs anywhere.
 * `deals` holds the price cache and the sites to search; without it the deal routes answer 503.
 */
export async function handle(req: Request, store: PartyStore, deals?: DealDeps): Promise<Response> {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
  const key = req.headers.get('x-member-key');
  try {
    if (parts[0] === 'collect' && req.method === 'POST') {
      // For the browser collector that runs outside Cloudflare. Closed unless a secret is set and sent.
      if (!deals?.collectorKey) throw new HttpError(503, 'The collector is not set up on this server');
      if (req.headers.get('x-collector-key') !== deals.collectorKey) throw new HttpError(403, 'Wrong collector key');
      const body = await readBody(req);
      if (parts[1] === 'next') return json(200, await collectNext(String(body.source ?? ''), deals));
      if (parts[1] === 'result') return json(200, await collectResult(String(body.source ?? ''), body, deals));
      if (parts[1] === 'plan') {
        // Every Party's searches for this source. Only counts go back; no Party data leaves the server.
        const parties = (await store.list(50)).flatMap((row) => { try { return [deserialize(row.party)]; } catch { return []; } });
        return json(200, await collectPlan(String(body.source ?? ''), parties, deals));
      }
      throw new HttpError(404, 'Not found');
    }
    if (parts[0] !== 'parties') throw new HttpError(404, 'Not found');
    const [, id, sub] = parts;
    if (req.method === 'POST' && !id) {
      const body = await readBody(req);
      return json(201, await createParty(store, body.adminName, body.settings as PartySettings));
    }
    // The sample Party is a development aid: it exists only when the app runs on this computer.
    if (req.method === 'POST' && id === 'sample' && !sub) {
      if (!isLocalHost(new URL(req.url).hostname)) throw new HttpError(404, 'Not found');
      return json(201, await createSample(store));
    }
    if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) throw new HttpError(404, 'No such Party. Check the invite link.');
    if (req.method === 'GET' && !sub) return json(200, await viewFor(await load(store, id), key));
    if (req.method === 'DELETE' && !sub) {
      const row = await load(store, id);
      const me = await whoIs(row, key);
      if (me?.status !== 'member' || !isAdminOf(row.party, me.memberId)) throw new HttpError(403, 'Only an admin can delete the Party');
      await store.remove(id);
      return json(200, { deleted: true });
    }
    if (req.method === 'POST' && sub === 'join') {
      const body = await readBody(req);
      return json(201, await joinParty(store, id, body.name));
    }
    if (req.method === 'POST' && sub === 'actions') {
      const body = await readBody(req);
      return json(200, await applyAction(store, id, key, body as unknown as Action, deals));
    }
    if (sub === 'deals') {
      if (!deals) throw new HttpError(503, 'Deals are not set up on this server');
      // ?who=<member ids> is the admin's filter: the deals as if only those members were going.
      const going = await partyForMember(store, id, key, url.searchParams.get('who'));
      // ?from=<date>&to=<date> is one trip from a start date to an end date, of any length.
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      const party = from || to ? going.between({ start: from ?? '', end: to ?? '' }) : going;
      // ?start=<date> gives the deals of that start date, ?deals=0 the progress only.
      if (req.method === 'GET' && !parts[3]) {
        const q = new URL(req.url).searchParams;
        const start = q.get('start');
        if (start && !/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new HttpError(400, 'Not a date');
        // The progress request a page sends when it opens also brings the search's summary up to date.
        const progressOnly = !start && q.get('deals') === '0';
        return json(200, await dealsView(party, deals, start ? (start as IsoDate) : !progressOnly, progressOnly));
      }
      // Runs the next few searches. The browser calls this until nothing is pending.
      // With ?deals=0 it answers with the progress only, which keeps a long search light.
      if (req.method === 'POST' && parts[3] === 'refresh') {
        return json(200, await refreshDeals(party, deals, new URL(req.url).searchParams.get('deals') !== '0'));
      }
    }
    throw new HttpError(404, 'Not found');
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.message });
    if (e instanceof PartyError) return json(400, { error: e.message });
    if (e instanceof TypeError || e instanceof RangeError) return json(400, { error: 'That request has missing or invalid fields' });
    console.error(e);
    return json(500, { error: 'Something went wrong on the server' });
  }
}

// ----- an in-memory store, for tests and local experiments -----

export class MemoryStore implements PartyStore {
  rows = new Map<string, string>();
  async get(id: string) {
    const r = this.rows.get(id);
    return r ? (JSON.parse(r) as PartyRow) : null;
  }
  async remove(id: string) {
    this.rows.delete(id);
  }
  async insert(row: PartyRow) {
    if (this.rows.has(row.id)) throw new Error('Party id taken');
    this.rows.set(row.id, JSON.stringify(row));
  }
  async update(row: PartyRow, expectedVersion: number) {
    const cur = await this.get(row.id);
    if (!cur || cur.version !== expectedVersion) return false;
    this.rows.set(row.id, JSON.stringify(row));
    return true;
  }
  async list(limit: number) {
    return [...this.rows.values()].reverse().slice(0, limit).map((r) => JSON.parse(r) as PartyRow);
  }
}
