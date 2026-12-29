/**
 * Live deals for a Party. Works out which searches the Party needs (one site, one resort,
 * one week each), runs the ones that are missing or stale a few at a time, keeps every
 * answer in a cache shared by all Parties, and builds the deals from what is cached.
 *
 * Searches run in small batches so one request stays well inside Cloudflare's limits; the
 * browser keeps asking for the next batch until nothing is pending.
 */
import { isComplete, type IsoDate, type Party } from '../lib';
import { candidateStarts, type Deal, type DealsView } from '../app/deals';
import { liftsRun, RESORTS } from '../app/resorts';
import { assembleDeals, hiddenStays, type Batch, type SourceMeta } from './assemble';
import { FALLBACK_RATES, fetchRates, type RatesInfo } from './sources/fx';
import { photo, RESORT_AIRPORT, type SearchQuery, type Source, type SourceContext, type SourceLimits, type SourceOffer } from './sources/types';

export interface CacheRow {
  key: string;
  fetchedAt: string;
  /** The offers a search returned, or the exchange rates for the "fx" row. */
  data: unknown;
  error: string | null;
  /** How many offers `data` holds, when the row was read without its data. */
  count?: number;
}

export interface OfferCache {
  /** With `light`, a cache may leave `data` out and give `count` instead: enough to tell how far a search has got. */
  getMany(keys: string[], light?: boolean): Promise<CacheRow[]>;
  put(row: CacheRow): Promise<void>;
  /** Rows whose key starts with `prefix`, oldest first. */
  list(prefix: string, limit: number): Promise<CacheRow[]>;
  remove(key: string): Promise<void>;
}

export interface DealDeps {
  cache: OfferCache;
  sources: readonly Source[];
  ctx: SourceContext;
  now?: () => Date;
  /** The secret the browser collector sends. Without it the collect routes are closed. */
  collectorKey?: string;
}

interface Job {
  key: string;
  source: Source;
  q: SearchQuery;
}

/** Prices are per person for two sharing, the way most sites quote them, until more members fill in. */
export const PEOPLE = 2;
const MAX_GROUP = 12;

/**
 * How many people the stays are searched and priced for: the members who filled in their dates
 * and budget, never fewer than two.
 */
export function groupOf(party: Party): number {
  return Math.min(MAX_GROUP, Math.max(PEOPLE, [...party.members.values()].filter(isComplete).length));
}
const FRESH_MS = 12 * 3600_000; // a good answer is reused for 12 hours
const RETRY_MS = 20 * 60_000; // a failed search is tried again after 20 minutes
const FX_KEY = 'fx';
const BATCH = 8; // searches per request
const JOB_TIMEOUT_MS = 45_000;

interface Plan {
  jobs: Job[];
  starts: IsoDate[];
}

function jobsFor(party: Party, sources: readonly Source[]): Plan {
  const s = party.settings;
  const starts = candidateStarts(party);
  const resorts = RESORTS.filter((r) => !s.destinationCountries.length || s.destinationCountries.includes(r.country));
  const group = groupOf(party);
  const jobs = new Map<string, Job>();
  for (const start of starts) {
    // A site can still sell stays after the lifts close, and they would look like cheap ski deals. Worked out
    // once per date, not once per site: date sums are slow, and Cloudflare stops a request that computes too long.
    const open = resorts.filter((r) => liftsRun(r.id, start, s.tripNights));
    for (const source of sources) {
      if (source.supplierId ? !s.packageSuppliers.includes(source.supplierId) : false) continue;
      const lodgingOnly = !source.supplierId && source.supplies.includes('lodging');
      if (lodgingOnly && !s.includeSelfAssembled) continue;
      const flightsOnly = source.supplies.length === 1 && source.supplies[0] === 'flight';
      const transferOnly = source.supplies.length === 1 && source.supplies[0] === 'transfer';
      for (const r of open) {
        if (!source.resorts.includes(r.id)) continue;
        // One flight search per airport serves every resort that airport feeds.
        const place = flightsOnly ? `air:${RESORT_AIRPORT[r.id]}` : r.id;
        // A stay has to hold the whole group, and a transfer is a vehicle the group shares (up to 8).
        // Flights, lift passes and gear are per person, so they stay on the search every Party shares.
        const adults = source.supplies.includes('lodging') ? group : transferOnly ? Math.min(8, group) : PEOPLE;
        const key = [source.id, place, start, s.tripNights, adults, s.departureAirport].join('|');
        if (!jobs.has(key)) {
          jobs.set(key, { key, source, q: { resortId: r.id, start, nights: s.tripNights, adults, from: s.departureAirport } });
        }
      }
    }
  }
  return { jobs: [...jobs.values()], starts };
}

type State = 'done' | 'failed' | 'pending' | 'deferred';

function stateOf(row: CacheRow | undefined, now: number, limits?: SourceLimits): State {
  if (!row) return 'pending';
  const age = now - Date.parse(row.fetchedAt);
  // A rate-limited site's failures are not retried on a timer; its pause decides when to ask again.
  if (row.error) return age < RETRY_MS ? 'failed' : 'pending';
  return age < (limits?.freshMs ?? FRESH_MS) ? 'done' : 'pending';
}

/**
 * For the collector an answer in its last hour already counts as stale. A collector that runs
 * every 12 hours then renews the answers its last run fetched, and they never sit expired.
 */
const COLLECT_EARLY_MS = 3600_000;

function collectState(row: CacheRow | undefined, now: number, limits?: SourceLimits): State {
  const st = stateOf(row, now, limits);
  return st === 'done' && stateOf(row, now + COLLECT_EARLY_MS, limits) !== 'done' ? 'pending' : st;
}

/** How much a rate-limited site has been asked, kept in the cache under "limit:<source id>". */
interface Usage {
  lastAt: number;
  day: string;
  count: number;
  failures: number;
  pausedUntil: number;
}

const limitKey = (id: string) => `limit:${id}`;
const NO_USAGE: Usage = { lastAt: 0, day: '', count: 0, failures: 0, pausedUntil: 0 };
const usageOf = (row: CacheRow | undefined): Usage => ({ ...NO_USAGE, ...((row?.data as Partial<Usage> | null) ?? {}) });

/** Whether a rate-limited site may be asked right now. */
function mayAsk(limits: SourceLimits, u: Usage, now: number): boolean {
  if (now < u.pausedUntil || now - u.lastAt < limits.minGapMs) return false;
  return u.day !== new Date(now).toISOString().slice(0, 10) || u.count < limits.perDay;
}

/**
 * Each job's state. For a rate-limited site at most one job is pending at a time, and only
 * when the site may be asked; its other jobs are deferred, which does not hold up the search.
 */
function states(jobs: Job[], cached: Map<string, CacheRow>, now: number): Map<string, State> {
  const out = new Map<string, State>();
  const taken = new Set<string>();
  for (const j of jobs) {
    const limits = j.source.limits;
    let st = stateOf(cached.get(j.key), now, limits);
    if (isRemote(j.source)) {
      // Read by the collector, never by the server: it waits, and never holds up the search.
      if (st !== 'done') st = cached.get(j.key)?.error && st === 'failed' ? 'failed' : 'deferred';
    } else if (limits && st !== 'done') {
      const free = !taken.has(j.source.id) && mayAsk(limits, usageOf(cached.get(limitKey(j.source.id))), now);
      // Missing, stale or failed: all wait for the site's next turn.
      st = free ? 'pending' : cached.get(j.key)?.error ? 'failed' : 'deferred';
      if (free) taken.add(j.source.id);
    }
    out.set(j.key, st);
  }
  return out;
}

/** Read by a collector outside Cloudflare, never by the server. */
const isRemote = (s: Source) => !!(s.browser || s.offsite);

const wantKey = (jobKey: string) => `want:${jobKey}`;
/**
 * A note for dates someone picked on the Deals page. The collector reads these only when nothing
 * the Parties' own dates need is waiting, and drops them after LATER_MS: a pick is often just a look.
 */
const laterKey = (jobKey: string) => `later:${jobKey}`;
const LATER_MS = 3 * 24 * 3600_000;

/** Rows that are read on every request: the exchange rates and each rate-limited site's usage. */
const sideKeys = (sources: readonly Source[]) => [FX_KEY, ...sources.filter((s) => s.limits).map((s) => limitKey(s.id))];

async function rows(cache: OfferCache, keys: string[], light = false): Promise<Map<string, CacheRow>> {
  return new Map((await cache.getMany(keys, light)).map((r) => [r.key, r]));
}

/** Which deals a view carries: all of them, none (progress only), or those of one start date. */
export type Which = boolean | IsoDate;

/**
 * The saved summary of one set of searches: when each was answered, whether it failed and how
 * many offers it gave, in ONE cache row. The database bills every row it reads, and a search has
 * hundreds of answers, so reading them all on every progress request used up the free plan's
 * daily allowance. The summary is rebuilt from the answers when asked (`sync`), when it is
 * missing, and when it is older than SUMMARY_MS; in between it is kept current by the requests
 * that change the answers.
 */
interface Summary {
  at: number;
  /** [key, fetchedAt, error, offer count] per answered search. */
  rows: [string, string, string | null, number][];
  /** Notes left for the collector (their cache keys). */
  wants: string[];
}
const SUMMARY_MS = 10 * 60_000;

/** One summary per set of searches; Parties that need the same searches share it. */
function summaryKey(jobs: Job[]): string {
  let a = 0x811c9dc5;
  let b = 5381;
  for (const j of jobs) {
    for (let i = 0; i <= j.key.length; i++) {
      const c = i < j.key.length ? j.key.charCodeAt(i) : 10;
      a = Math.imul(a ^ c, 0x01000193);
      b = (Math.imul(b, 33) + c) | 0;
    }
  }
  return `summary:${jobs.length}:${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

const lightOf = (r: CacheRow): CacheRow =>
  ({ key: r.key, fetchedAt: r.fetchedAt, data: null, error: r.error, count: r.count ?? (Array.isArray(r.data) ? r.data.length : 0) });

interface Loaded {
  /** Each search's answer: with its offers where the deals are wanted, without them elsewhere. */
  cached: Map<string, CacheRow>;
  /** Records an answer that was just stored or just found. */
  note(row: CacheRow): void;
  /** Records a note left for the collector. */
  noteWant(key: string): void;
  /** Stores the summary if anything in it changed. */
  save(): Promise<void>;
  /** Brings `cached` up to date after some searches ran, reading again only the few rows every request reads. */
  again(): Promise<void>;
}

/**
 * Everything a Party's search needs from the cache. Answers whose deals are wanted are read
 * whole; the others come from the summary, without their offers.
 */
async function load(deps: DealDeps, jobs: Job[], want: Which, now: number, sync = false): Promise<Loaded> {
  const cache = deps.cache;
  const key = summaryKey(jobs);
  const wanted = (j: Job) => want === true || j.q.start === want;
  const [side, whole] = await Promise.all([rows(cache, [key, ...sideKeys(deps.sources)]), rows(cache, jobs.filter(wanted).map((j) => j.key))]);
  const saved = side.get(key)?.data as Summary | null | undefined;
  side.delete(key);

  const light = new Map<string, CacheRow>();
  let wants: Set<string>;
  let at = now;
  let dirty = true;
  if (!sync && saved && Array.isArray(saved.rows) && Array.isArray(saved.wants) && now >= saved.at && now - saved.at < SUMMARY_MS) {
    for (const [k, fetchedAt, error, count] of saved.rows) light.set(k, { key: k, fetchedAt, data: null, error, count });
    wants = new Set(saved.wants);
    at = saved.at;
    dirty = false;
  } else {
    const [rest, notes] = await Promise.all([
      rows(cache, jobs.filter((j) => !wanted(j)).map((j) => j.key), true),
      rows(cache, jobs.filter((j) => isRemote(j.source)).flatMap((j) => [wantKey(j.key), laterKey(j.key)]), true),
    ]);
    for (const r of rest.values()) light.set(r.key, lightOf(r));
    wants = new Set(notes.keys());
  }
  // The answers that were just read whole are the truth for their searches.
  for (const j of jobs) {
    if (!wanted(j)) continue;
    const row = whole.get(j.key);
    const old = light.get(j.key);
    if (row && (!old || old.fetchedAt !== row.fetchedAt)) {
      light.set(j.key, lightOf(row));
      dirty = true;
    } else if (!row && old) {
      light.delete(j.key);
      dirty = true;
    }
  }

  const cached = new Map<string, CacheRow>();
  const fill = (sideRows: Map<string, CacheRow>) => {
    cached.clear();
    for (const part of [sideRows, light, whole]) for (const [k, r] of part) cached.set(k, r);
    for (const w of wants) cached.set(w, { key: w, fetchedAt: '', data: null, error: null });
  };
  fill(side);
  return {
    cached,
    async again() {
      fill(await rows(cache, sideKeys(deps.sources)));
    },
    note(row) {
      light.set(row.key, lightOf(row));
      dirty = true;
    },
    noteWant(k) {
      wants.add(k);
      cached.set(k, { key: k, fetchedAt: '', data: null, error: null });
      dirty = true;
    },
    async save() {
      if (!dirty) return;
      dirty = false;
      const data: Summary = { at, rows: [...light.values()].map((r) => [r.key, r.fetchedAt, r.error, r.count ?? 0]), wants: [...wants] };
      await cache.put({ key, fetchedAt: new Date(now).toISOString(), data, error: null });
    },
  };
}

/** Notes left for the collector in one request; the rest are left on later requests. */
const MAX_WANTS = 10;

function ratesFrom(row: CacheRow | undefined): RatesInfo {
  const r = row && !row.error ? (row.data as RatesInfo | null) : null;
  return r?.perUnit?.EUR ? r : FALLBACK_RATES;
}

/**
 * The Party's deals from what is cached now, and how much of the search is still to run.
 * `want` false gives the progress only (`deals` is empty); a start date gives that date's deals.
 * `sync` rebuilds the search's saved summary from the answers; a page asks for it once, when it opens.
 */
export async function dealsView(party: Party, deps: DealDeps, want: Which = true, sync = false,
  /** The Party's searches, when the caller has already worked them out. */
  plan: Plan = jobsFor(party, deps.sources),
  /** What the caller has already read of the answers. Only for `want` false: it holds no offers. */
  known?: Loaded): Promise<DealsView> {
  const now = (deps.now?.() ?? new Date()).getTime();
  const { jobs, starts } = plan;
  const loaded = known ?? await load(deps, jobs, want, now, sync);
  const cached = loaded.cached;
  let wants = 0;
  const rates = ratesFrom(cached.get(FX_KEY));
  const state = states(jobs, cached, now);

  const batches: Batch[] = [];
  const perSource = new Map<string, DealsView['sources'][number]>();
  const count = { total: jobs.length, done: 0, failed: 0, pending: 0, deferred: 0 };
  let newest: string | null = null;
  for (const j of jobs) {
    const row = cached.get(j.key);
    const st = state.get(j.key)!;
    count[st]++;
    const paused = j.source.limits ? usageOf(cached.get(limitKey(j.source.id))).pausedUntil : 0;
    const src = perSource.get(j.source.id) ?? { id: j.source.id, name: j.source.name, done: 0, failed: 0, pending: 0, deferred: 0, offers: 0,
      lastError: null, pausedUntil: paused > now ? new Date(paused).toISOString() : null };
    src[st]++;
    // A stale answer is still shown while its replacement is fetched.
    if (row && !row.error && Array.isArray(row.data)) {
      const offers = row.data as SourceOffer[];
      if (want === true || j.q.start === want) batches.push({ q: j.q, offers });
      src.offers += offers.length;
      if (!newest || row.fetchedAt > newest) newest = row.fetchedAt;
    } else if (row && !row.error && row.count !== undefined) {
      // Read without its offers: count them, for the progress.
      src.offers += row.count;
      if (!newest || row.fetchedAt > newest) newest = row.fetchedAt;
    }
    if (row?.error) src.lastError = row.error;
    perSource.set(j.source.id, src);
    // Leave a note for the collector: this search is wanted.
    const noteKey = party.picked ? laterKey(j.key) : wantKey(j.key);
    if (isRemote(j.source) && st !== 'done' && !cached.has(wantKey(j.key)) && !cached.has(noteKey) && wants++ < MAX_WANTS) {
      await deps.cache.put({ key: noteKey, fetchedAt: new Date(now).toISOString(), data: { source: j.source.id, jobKey: j.key, q: j.q }, error: null });
      loaded.noteWant(noteKey);
    }
  }
  await loaded.save();

  const meta: Record<string, SourceMeta> = Object.fromEntries(deps.sources.map((s) =>
    [s.id, { id: s.id, name: s.name, website: s.website, ...(s.supplierId ? { supplierId: s.supplierId } : {}) }]));
  return {
    deals: want ? assembleDeals(party.settings, starts, batches, rates.perUnit, meta, Math.min(8, groupOf(party))) : [],
    hidden: want ? hiddenStays(party.settings, batches, meta) : [],
    starts,
    skiFirst: party.settings.skiInSkiOut !== false,
    jobs: count,
    sources: [...perSource.values()],
    rates: { date: rates.date, perUnit: rates.perUnit, fallback: rates.fallback },
    people: groupOf(party),
    group: Math.min(8, groupOf(party)),
    fetchedAt: newest,
  };
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('took too long')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

async function noteAsk(cache: OfferCache, id: string, usage: Usage, now: number): Promise<Usage> {
  const day = new Date(now).toISOString().slice(0, 10);
  const next = { ...usage, lastAt: now, day, count: usage.day === day ? usage.count + 1 : 1 };
  await cache.put({ key: limitKey(id), fetchedAt: new Date(now).toISOString(), data: next, error: null });
  return next;
}

/** Any refusal pauses the site for a long time, longer after each refusal in a row. */
async function noteOutcome(cache: OfferCache, id: string, limits: SourceLimits, usage: Usage, refused: boolean, now: number) {
  const failures = refused ? usage.failures + 1 : 0;
  const pause = refused ? limits.cooldownMs[Math.min(failures, limits.cooldownMs.length) - 1] ?? 0 : 0;
  await cache.put({ key: limitKey(id), fetchedAt: new Date(now).toISOString(), data: { ...usage, failures, pausedUntil: now + pause }, error: null });
}

/**
 * Runs the next few missing or stale searches for the Party and stores their answers.
 * Without `withDeals` it answers with the progress only; the browser asks for the deals now and then.
 */
export async function refreshDeals(party: Party, deps: DealDeps, withDeals: Which = true): Promise<DealsView> {
  const nowDate = deps.now?.() ?? new Date();
  const now = nowDate.getTime();
  const plan = jobsFor(party, deps.sources);
  const { jobs } = plan;
  // Which searches to run depends only on when each was last answered, not on the offers.
  const loaded = await load(deps, jobs, false, now);
  const cached = loaded.cached;
  const state = states(jobs, cached, now);
  // The start dates whose deals this request may change, so the page asks again for those only.
  const changed = new Set<IsoDate>();

  if (stateOf(cached.get(FX_KEY), now) === 'pending') {
    for (const start of plan.starts) changed.add(start); // every price is worked out with the rates
    try {
      await deps.cache.put({ key: FX_KEY, fetchedAt: nowDate.toISOString(), data: await fetchRates(deps.ctx), error: null });
    } catch (e) {
      await deps.cache.put({ key: FX_KEY, fetchedAt: nowDate.toISOString(), data: null, error: e instanceof Error ? e.message : 'failed' });
    }
  }

  // At most one search per site in a batch, so no site gets parallel requests from us.
  const chosen: Job[] = [];
  const busy = new Set<string>();
  for (const j of jobs) {
    if (chosen.length >= BATCH) break;
    if (busy.has(j.source.id) || state.get(j.key) !== 'pending') continue;
    busy.add(j.source.id);
    chosen.push(j);
  }
  // Another Party or the collector may have answered one of these since the summary was saved.
  const latest = await rows(deps.cache, chosen.map((j) => j.key), true);
  const picked = chosen.filter((j) => {
    const row = latest.get(j.key);
    const st = row ? stateOf(row, now, j.source.limits) : 'pending';
    if (!row || !(st === 'done' || (st === 'failed' && !j.source.limits))) return true;
    loaded.note(row);
    changed.add(j.q.start);
    return false;
  });

  const stamp = () => (deps.now?.() ?? new Date()).toISOString();
  await Promise.all(picked.map(async (j) => {
    const limits = j.source.limits;
    // Count the request before sending it, so a crash or a parallel visit cannot send extra ones.
    const usage = limits ? await noteAsk(deps.cache, j.source.id, usageOf(cached.get(limitKey(j.source.id))), now) : NO_USAGE;
    let row: CacheRow;
    try {
      const offers = await withTimeout(j.source.search(j.q, deps.ctx), JOB_TIMEOUT_MS);
      row = { key: j.key, fetchedAt: stamp(), data: offers, error: null };
    } catch (e) {
      row = { key: j.key, fetchedAt: stamp(), data: null, error: (e instanceof Error ? e.message : 'failed').slice(0, 200) };
    }
    await deps.cache.put(row);
    loaded.note(row);
    changed.add(j.q.start);
    if (limits) await noteOutcome(deps.cache, j.source.id, limits, usage, !!row.error, now);
  }));
  await loaded.save();
  if (withDeals === false) await loaded.again();
  const view = await dealsView(party, deps, withDeals, false, plan, withDeals === false ? loaded : undefined);
  return { ...view, changed: [...changed] };
}

export async function findDeal(party: Party, dealId: string, deps: DealDeps): Promise<Deal | null> {
  // A deal's id ends with its start date. It was built from the search for that day or a neighbouring one.
  const m = /~(\d{4})(\d{2})(\d{2})$/.exec(dealId);
  if (m) {
    const day = `${m[1]}-${m[2]}-${m[3]}` as IsoDate;
    const near = candidateStarts(party).filter((s) => Math.abs(Date.parse(s) - Date.parse(day)) <= 86_400_000)
      .sort((a, b) => Math.abs(Date.parse(a) - Date.parse(day)) - Math.abs(Date.parse(b) - Date.parse(day)));
    for (const s of near) {
      const hit = (await dealsView(party, deps, s)).deals.find((d) => d.id === dealId);
      if (hit) return hit;
    }
    return null;
  }
  return (await dealsView(party, deps)).deals.find((d) => d.id === dealId) ?? null;
}

// ----- the browser collector -----

interface Want {
  source: string;
  jobKey: string;
  q: SearchQuery;
}

export interface CollectJob {
  key: string;
  q: SearchQuery;
  /** Only for a browser source: the page to open and how to read it. */
  url?: string;
  rowsScript?: string;
  readyText?: readonly string[];
  blockedText?: readonly string[];
}

/**
 * Hands the collector its next page to read for a browser source, or null with the reason:
 * nothing is wanted, the site is paused after a robot check, or it is not yet its turn.
 */
export async function collectNext(sourceId: string, deps: DealDeps): Promise<{ job: CollectJob | null; reason?: string; retryAt?: string }> {
  const source = deps.sources.find((s) => s.id === sourceId);
  if (!source || !isRemote(source)) return { job: null, reason: 'not a collector source' };
  const now = (deps.now?.() ?? new Date()).getTime();
  const usage = usageOf((await deps.cache.getMany([limitKey(sourceId)]))[0]);
  const limits = source.limits;
  if (limits && !mayAsk(limits, usage, now)) {
    if (now < usage.pausedUntil) return { job: null, reason: 'paused after a refusal', retryAt: new Date(usage.pausedUntil).toISOString() };
    const gapEnds = usage.lastAt + limits.minGapMs;
    return now < gapEnds
      ? { job: null, reason: 'too soon after the last page', retryAt: new Date(gapEnds).toISOString() }
      : { job: null, reason: 'daily limit reached' };
  }
  for (const prefix of ['want', 'later']) {
    const job = await nextOf(await deps.cache.list(`${prefix}:${sourceId}|`, 50), source, usage, now, deps);
    if (job) return { job };
  }
  return { job: null, reason: 'nothing is wanted' };
}

/** The first of these notes that still needs an answer, as a job for the collector. Clears the notes that need none. */
async function nextOf(notes: CacheRow[], source: Source, usage: Usage, now: number, deps: DealDeps): Promise<CollectJob | null> {
  const answers = await rows(deps.cache, notes.map((w) => (w.data as Want).jobKey));
  let dropped = 0;
  for (const w of notes) {
    const want = w.data as Want;
    if (w.key === laterKey(want.jobKey) && now - Date.parse(w.fetchedAt) > LATER_MS) {
      // The database allows few queries per request; what is left goes next time.
      if (dropped++ < 20) await deps.cache.remove(w.key);
      continue;
    }
    // Someone may have filled it meanwhile, or it was tried and failed a moment ago.
    const st = collectState(answers.get(want.jobKey), now, source.limits);
    if (st !== 'pending') {
      if (st === 'done') await deps.cache.remove(w.key);
      continue;
    }
    await noteAsk(deps.cache, source.id, usage, now);
    const b = source.browser;
    return { key: want.jobKey, q: want.q, ...(b ? { url: b.url(want.q), rowsScript: b.rowsScript, readyText: b.readyText, blockedText: b.blockedText } : {}) };
  }
  return null;
}

/** Notes one plan request may leave: the database allows few queries per request, so the collector asks again while some are left. */
const PLAN_BATCH = 30;

/**
 * Leaves the collector a note for every search of this source that the given Parties need and that
 * has no fresh answer, so a scheduled collector covers each Party's dates without anyone opening
 * its Deals page. Parties are taken first to last. A locked Party has made its choice and is left
 * out, and so are start dates already past.
 */
export async function collectPlan(sourceId: string, parties: readonly Party[], deps: DealDeps) {
  const source = deps.sources.find((s) => s.id === sourceId);
  if (!source || !isRemote(source)) return { planned: false as const, reason: 'not a collector source' };
  const now = (deps.now?.() ?? new Date()).getTime();
  const today = new Date(now).toISOString().slice(0, 10);
  const jobs = new Map<string, Job>();
  let counted = 0;
  for (const party of parties) {
    if (party.locked) continue;
    const mine = jobsFor(party, [source]).jobs.filter((j) => j.q.start >= today);
    if (mine.length) counted++;
    for (const j of mine) if (!jobs.has(j.key)) jobs.set(j.key, j);
  }
  const keys = [...jobs.keys()];
  const answers = await rows(deps.cache, keys, true);
  const noted = await rows(deps.cache, keys.map(wantKey), true);
  let fresh = 0;
  let added = 0;
  let left = 0;
  for (const j of jobs.values()) {
    if (collectState(answers.get(j.key), now, source.limits) === 'done') { fresh++; continue; }
    if (noted.has(wantKey(j.key))) continue;
    if (added >= PLAN_BATCH) { left++; continue; }
    // Later notes get later times, so the collector reads the first Party's searches first.
    await deps.cache.put({ key: wantKey(j.key), fetchedAt: new Date(now + added).toISOString(), data: { source: sourceId, jobKey: j.key, q: j.q }, error: null });
    added++;
  }
  return { planned: true as const, parties: counted, searches: jobs.size, fresh, added, left };
}

const PARTS: readonly string[] = ['flight', 'lodging', 'transfer', 'liftPass', 'gear', 'food'];
const CURRENCIES: readonly string[] = ['EUR', 'ILS', 'GBP', 'USD', 'CHF'];
const text = (x: unknown, max: number) => (typeof x === 'string' ? x.slice(0, max) : '');

/** Offers posted by the off-site collector: keep only well-formed ones for the resort that was asked. */
function cleanOffers(raw: unknown, source: Source, q: SearchQuery): SourceOffer[] {
  const out: SourceOffer[] = [];
  // A source lists up to 12 offers that fit the group and up to 12 it found too small.
  for (const x of Array.isArray(raw) ? raw.slice(0, 24) : []) {
    const o = x as Partial<SourceOffer> | null;
    if (!o || o.resortId !== q.resortId || typeof o.pricePerPerson !== 'number' || !(o.pricePerPerson > 0) || o.pricePerPerson > 1e6) continue;
    if (!CURRENCIES.includes(String(o.currency)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(o.start)) || !Number.isInteger(o.nights)) continue;
    const includes = Array.isArray(o.includes) ? o.includes.filter((p) => PARTS.includes(p)) : [];
    const url = text(o.url, 600);
    if (!includes.length || !text(o.ref, 120) || !/^https:\/\//.test(url)) continue;
    out.push({
      source: source.id, ref: text(o.ref, 120), resortId: q.resortId, start: o.start!, nights: o.nights!, title: text(o.title, 160) || source.name,
      includes, pricePerPerson: o.pricePerPerson, currency: o.currency!, url,
      ...(text(o.lodging, 80) ? { lodging: text(o.lodging, 80) } : {}), ...(typeof o.liftM === 'number' ? { liftM: o.liftM } : {}),
      ...(text(o.cancelText, 200) ? { cancelText: text(o.cancelText, 200) } : {}), ...(text(o.note, 300) ? { note: text(o.note, 300) } : {}),
      // How the group fits, or why it does not: without these the card has no room line and a stay that is too small is shown.
      ...(o.room && typeof o.room.checked === 'boolean' && text(o.room.text, 200) ? { room: { checked: o.room.checked, text: text(o.room.text, 200) } } : {}),
      ...(text(o.noRoom, 120) ? { noRoom: text(o.noRoom, 120) } : {}),
      // The photo, and the price for the whole group that the card's "how the price is worked out" line starts from.
      ...photo(typeof o.image === 'string' ? o.image : undefined),
      ...(typeof o.partyPrice === 'number' && o.partyPrice >= o.pricePerPerson && o.partyPrice < 1e7 ? { partyPrice: o.partyPrice } : {}),
    });
  }
  return out;
}

/** Stores what the collector read for a job it was handed. A robot check pauses the source. */
export async function collectResult(sourceId: string, body: { key?: unknown; rows?: unknown; offers?: unknown; blocked?: unknown; error?: unknown }, deps: DealDeps) {
  const source = deps.sources.find((s) => s.id === sourceId);
  const key = String(body.key ?? '');
  const notes = await deps.cache.getMany([wantKey(key), laterKey(key)]);
  const want = notes[0]?.data as Want | undefined;
  if (!source || !isRemote(source) || !want || want.source !== sourceId) return { stored: false, reason: 'no such job' };
  const nowDate = deps.now?.() ?? new Date();
  const now = nowDate.getTime();
  const blocked = body.blocked === true;
  let row: CacheRow;
  if (blocked || body.error) {
    row = { key, fetchedAt: nowDate.toISOString(), data: null, error: blocked ? `${sourceId}: the site showed a robot check` : `${sourceId}: ${String(body.error).slice(0, 150)}` };
  } else {
    const texts = Array.isArray(body.rows) ? body.rows.filter((x): x is string => typeof x === 'string').slice(0, 400) : [];
    const data = source.browser ? source.browser.parse(texts, want.q) : cleanOffers(body.offers, source, want.q);
    row = { key, fetchedAt: nowDate.toISOString(), data, error: null };
  }
  await deps.cache.put(row);
  if (!row.error) for (const n of notes) await deps.cache.remove(n.key);
  if (source.limits) {
    const usage = usageOf((await deps.cache.getMany([limitKey(sourceId)]))[0]);
    // Only a robot check pauses the source; a page that failed to load is simply tried later.
    await noteOutcome(deps.cache, sourceId, source.limits, usage, blocked, now);
  }
  return { stored: true, offers: Array.isArray(row.data) ? row.data.length : 0, paused: blocked };
}

/** A cache kept in memory, for tests and local experiments. */
export class MemoryCache implements OfferCache {
  rows = new Map<string, CacheRow>();
  async getMany(keys: string[]) {
    return keys.map((k) => this.rows.get(k)).filter((r): r is CacheRow => !!r);
  }
  async put(row: CacheRow) {
    this.rows.set(row.key, JSON.parse(JSON.stringify(row)) as CacheRow);
  }
  async list(prefix: string, limit: number) {
    return [...this.rows.values()].filter((r) => r.key.startsWith(prefix)).sort((a, b) => a.fetchedAt.localeCompare(b.fetchedAt)).slice(0, limit);
  }
  async remove(key: string) {
    this.rows.delete(key);
  }
}
