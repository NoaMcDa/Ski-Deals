import { describe, expect, it } from 'vitest';
import { handle, MemoryStore, type PartyView } from './api';
import { MemoryCache, type DealDeps } from './deals';
import { fake, fakeSources } from './fakes';

const settings = {
  title: 'Ski week',
  description: '',
  windowStart: '2027-02-01',
  windowEnd: '2027-02-28',
  tripNights: 7,
  departureAirport: 'tlv',
  priceRanges: [{ minIls: 4000, maxIls: 6000 }, { minIls: 6000, maxIls: 8000 }],
  packageSuppliers: ['skideal', 'clubmed', 'sunweb'],
  includeSelfAssembled: true,
  destinationCountries: ['France', 'Italy', 'Austria'],
  skiInSkiOut: true,
};

function client(store: MemoryStore, deals?: DealDeps) {
  return async (method: string, path: string, body?: unknown, key?: string) => {
    const res = await handle(new Request(`http://x/api/${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(key ? { 'x-member-key': key } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), store, deals);
    return { status: res.status, body: (await res.json()) as any };
  };
}

async function setup() {
  const store = new MemoryStore();
  const deals: DealDeps = { cache: new MemoryCache(), sources: fakeSources(), ctx: { fetch: async () => new Response('{}', { status: 500 }) } };
  const call = client(store, deals);
  const created = await call('POST', 'parties', { adminName: 'Michal', settings });
  return { store, call, id: created.body.id as string, adminKey: created.body.key as string, created };
}

describe('Party API', () => {
  it('creates a Party with a secret id and gives the admin a key', async () => {
    const { created, store } = await setup();
    expect(created.status).toBe(201);
    expect(created.body.id).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(created.body.view.isAdmin).toBe(true);
    expect(created.body.view.party.settings.departureAirport).toBe('TLV');
    // Only a hash of the key is stored.
    expect([...store.rows.values()].join('')).not.toContain(created.body.key);
  });

  it('shows only the summary to people without an approved key', async () => {
    const { call, id } = await setup();
    const v = (await call('GET', `parties/${id}`)).body as PartyView;
    expect(v.party).toBeNull();
    expect(v.summary.title).toBe('Ski week');
    expect(v.summary.adminName).toBe('Michal');
  });

  it('makes people who join wait until the admin approves them', async () => {
    const { call, id, adminKey } = await setup();
    const joined = await call('POST', `parties/${id}/join`, { name: 'Yoav' });
    const yoavKey = joined.body.key as string;
    expect(joined.body.view.me.status).toBe('pending');
    expect(joined.body.view.party).toBeNull();

    const blocked = await call('POST', `parties/${id}/actions`, { type: 'setConstraints', mode: 'blacklist', dates: [], picks: [0] }, yoavKey);
    expect(blocked.status).toBe(403);

    const adminView = (await call('GET', `parties/${id}`, undefined, adminKey)).body as PartyView;
    expect(adminView.pending.map((p) => p.name)).toEqual(['Yoav']);
    // Pending people are invisible to other members.
    const notAdmin = await call('POST', `parties/${id}/actions`, { type: 'approve', memberId: joined.body.memberId }, yoavKey);
    expect(notAdmin.status).toBe(403);

    const approved = await call('POST', `parties/${id}/actions`, { type: 'approve', memberId: joined.body.memberId }, adminKey);
    expect(approved.status).toBe(200);
    const yoav = (await call('GET', `parties/${id}`, undefined, yoavKey)).body as PartyView;
    expect(yoav.me?.status).toBe('member');
    expect(yoav.party).not.toBeNull();
    expect(yoav.pending).toEqual([]);

    const saved = await call('POST', `parties/${id}/actions`, { type: 'setConstraints', mode: 'blacklist', dates: ['2027-02-01'], picks: [0, 1] }, yoavKey);
    expect(saved.status).toBe(200);
    const m = saved.body.party.members.find((x: any) => x.id === joined.body.memberId);
    expect(m.priceRangePicks).toEqual([0, 1]);
  });

  it('lets the admin decline a request, which voids that key', async () => {
    const { call, id, adminKey } = await setup();
    const joined = await call('POST', `parties/${id}/join`, { name: 'Spammer' });
    await call('POST', `parties/${id}/actions`, { type: 'decline', memberId: joined.body.memberId }, adminKey);
    const v = (await call('GET', `parties/${id}`, undefined, joined.body.key)).body as PartyView;
    expect(v.me).toBeNull();
  });

  it('runs the Party rules: options come from deals, only the admin adds them, votes need an open vote', async () => {
    const { call, id, adminKey } = await setup();
    // Members only: without a key the deals stay closed.
    expect((await call('GET', `parties/${id}/deals`)).status).toBe(403);
    let view = (await call('POST', `parties/${id}/deals/refresh`, undefined, adminKey)).body;
    while (view.jobs.pending > 0) view = (await call('POST', `parties/${id}/deals/refresh`, undefined, adminKey)).body;
    const deal = view.deals[0]!;
    expect(deal.total).toBeGreaterThan(0);

    const early = await call('POST', `parties/${id}/actions`, { type: 'startVote' }, adminKey);
    expect(early.status).toBe(400);
    expect(early.body.error).toMatch(/option/);

    const added = await call('POST', `parties/${id}/actions`, { type: 'addOption', dealId: deal.id }, adminKey);
    expect(added.body.party.options[0].pricePerPersonIls).toBe(deal.total);
    expect((await call('POST', `parties/${id}/actions`, { type: 'addOption', dealId: 'made-up-20270214' }, adminKey)).status).toBe(400);

    expect((await call('POST', `parties/${id}/actions`, { type: 'vote', optionId: deal.id }, adminKey)).status).toBe(400);
    await call('POST', `parties/${id}/actions`, { type: 'startVote' }, adminKey);
    const voted = await call('POST', `parties/${id}/actions`, { type: 'vote', optionId: deal.id }, adminKey);
    expect(voted.body.party.members[0].votes[deal.id]).toBe('yes');
  });

  it('lets the admin, and only the admin, see the deals as if only some members were going', async () => {
    const { call, id, adminKey } = await setup();
    const act = (action: unknown, key: string) => call('POST', `parties/${id}/actions`, action, key);
    const join = async (name: string) => {
      const j = await call('POST', `parties/${id}/join`, { name });
      await act({ type: 'approve', memberId: j.body.memberId }, adminKey);
      return { id: j.body.memberId as string, key: j.body.key as string };
    };
    const [ben, gal, dan, late] = [await join('Ben'), await join('Gal'), await join('Dan'), await join('Late')];
    const feb = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => `2027-02-${String(a + i).padStart(2, '0')}`);
    // The admin can only go on 1-12 Feb, Ben from the 3rd; the others any day. Everyone: starts on the 3rd, 4th, 5th.
    await act({ type: 'setConstraints', mode: 'whitelist', dates: feb(1, 12), picks: [0] }, adminKey);
    await act({ type: 'setConstraints', mode: 'whitelist', dates: feb(3, 28), picks: [0, 1] }, ben.key);
    await act({ type: 'setConstraints', mode: 'blacklist', dates: [], picks: [0, 1] }, gal.key);
    await act({ type: 'setConstraints', mode: 'blacklist', dates: [], picks: [1] }, dan.key);

    const all = (await call('GET', `parties/${id}/deals?deals=0`, undefined, adminKey)).body;
    expect([all.people, all.starts]).toEqual([4, ['2027-02-03', '2027-02-04', '2027-02-05']]);

    const who = [ben.id, gal.id, dan.id].join(',');
    const some = (await call('GET', `parties/${id}/deals?deals=0&who=${who}`, undefined, adminKey)).body;
    expect(some.people).toBe(3);
    // Without the admin the three can start any day from the 3rd to the 21st: 14 are searched, Saturdays first.
    expect(some.starts.slice(0, 4)).toEqual(['2027-02-06', '2027-02-13', '2027-02-20', '2027-02-03']);
    expect(some.starts).toHaveLength(14);

    expect((await call('GET', `parties/${id}/deals?deals=0&who=${who}`, undefined, ben.key)).status).toBe(403);
    expect((await call('GET', `parties/${id}/deals?deals=0&who=${ben.id}`, undefined, adminKey)).status).toBe(400);
    expect((await call('GET', `parties/${id}/deals?deals=0&who=${ben.id},${late.id}`, undefined, adminKey)).status).toBe(400);
    expect((await call('GET', `parties/${id}/deals?deals=0&who=${ben.id},nobody`, undefined, adminKey)).status).toBe(400);

    // A deal found for the three starts on a day the whole Party cannot do, so adding it to the vote needs the same filter.
    let view = (await call('POST', `parties/${id}/deals/refresh?who=${who}`, undefined, adminKey)).body;
    while (view.jobs.pending > 0) view = (await call('POST', `parties/${id}/deals/refresh?who=${who}`, undefined, adminKey)).body;
    const deal = view.deals.find((d: any) => d.start === '2027-02-13');
    expect(deal).toBeTruthy();
    expect((await act({ type: 'addOption', dealId: deal.id }, adminKey)).status).toBe(400);
    const added = await act({ type: 'addOption', dealId: deal.id, who: who.split(',') }, adminKey);
    expect(added.status).toBe(200);
    expect(added.body.party.options.map((o: any) => o.id)).toEqual([deal.id]);
    // The Party itself still holds everyone.
    expect(added.body.party.members).toHaveLength(5);
  });

  it('finds and adds deals for any start and end date, of any length', async () => {
    const { call, id, adminKey } = await setup();
    const act = (action: unknown, key: string) => call('POST', `parties/${id}/actions`, action, key);
    const j = await call('POST', `parties/${id}/join`, { name: 'Yoav' });
    await act({ type: 'approve', memberId: j.body.memberId }, adminKey);
    const search = async (query: string, key: string) => {
      let v = (await call('POST', `parties/${id}/deals/refresh?${query}`, undefined, key)).body;
      while (v.jobs.pending > 0) v = (await call('POST', `parties/${id}/deals/refresh?${query}`, undefined, key)).body;
      return v;
    };
    // Any member may look; the Party's own length is 7 nights, this trip is 10.
    const long = await search('from=2027-02-04&to=2027-02-14', j.body.key);
    expect(long.starts).toEqual(['2027-02-04']);
    expect(long.deals.length).toBeGreaterThan(0);
    expect(long.deals.every((d: any) => d.start === '2027-02-04' && d.end === '2027-02-14' && d.nights === 10)).toBe(true);

    // The same stay for 3 nights and for the usual 7 are other deals, so all three can be voted on.
    const brief = await search('from=2027-02-04&to=2027-02-07', adminKey);
    const usual = await search('from=2027-02-04&to=2027-02-11', adminKey);
    expect(new Set([long, brief, usual].map((v) => v.deals[0].id)).size).toBe(3);
    const trip = { start: '2027-02-04', end: '2027-02-14' };
    expect((await act({ type: 'addOption', dealId: long.deals[0].id }, adminKey)).status).toBe(400);
    expect((await act({ type: 'addOption', dealId: long.deals[0].id, trip }, j.body.key)).status).toBe(403);
    expect((await act({ type: 'addOption', dealId: long.deals[0].id, trip }, adminKey)).status).toBe(200);
    await act({ type: 'addOption', dealId: brief.deals[0].id, trip: { start: '2027-02-04', end: '2027-02-07' } }, adminKey);
    // A trip of the usual length has the id it has without picked dates.
    const added = await act({ type: 'addOption', dealId: usual.deals[0].id }, adminKey);
    expect(added.body.party.options.map((o: any) => o.nights)).toEqual([10, 3, 7]);
    expect(added.body.party.settings.tripNights).toBe(7);

    // Whatever the admin sets as the usual length afterwards, a deal and its option stay the same.
    const settings = added.body.party.settings;
    await act({ type: 'updateSettings', settings: { ...settings, tripNights: 10 } }, adminKey);
    expect((await search('from=2027-02-04&to=2027-02-14', adminKey)).deals[0].id).toBe(long.deals[0].id);
    const twice = await act({ type: 'addOption', dealId: long.deals[0].id, trip }, adminKey);
    expect([twice.status, twice.body.error]).toEqual([400, 'That deal is already in the vote']);

    for (const bad of ['from=2027-02-04', 'from=2027-02-14&to=2027-02-04', 'from=2027-01-20&to=2027-02-04', 'from=x&to=y']) {
      expect((await call('GET', `parties/${id}/deals?${bad}`, undefined, adminKey)).status).toBe(400);
    }
  });

  it('lets a member leave, and only the admin delete the Party', async () => {
    const { call, id, adminKey, store } = await setup();
    const joined = await call('POST', `parties/${id}/join`, { name: 'Yoav' });
    const yoavKey = joined.body.key as string;
    await call('POST', `parties/${id}/actions`, { type: 'approve', memberId: joined.body.memberId }, adminKey);
    await call('POST', `parties/${id}/actions`, { type: 'setConstraints', mode: 'blacklist', dates: [], picks: [0] }, yoavKey);

    // The admin can't leave, and nobody but the admin can delete.
    expect((await call('POST', `parties/${id}/actions`, { type: 'leave' }, adminKey)).status).toBe(400);
    expect((await call('DELETE', `parties/${id}`, undefined, yoavKey)).status).toBe(403);
    expect((await call('DELETE', `parties/${id}`)).status).toBe(403);

    // Leaving takes the member and their key out; the Party goes on without them.
    const left = await call('POST', `parties/${id}/actions`, { type: 'leave' }, yoavKey);
    expect(left.status).toBe(200);
    expect(left.body.me).toBeNull();
    expect(left.body.party).toBeNull();
    const after = (await call('GET', `parties/${id}`, undefined, adminKey)).body as PartyView;
    expect(after.party!.members.map((m) => m.name)).toEqual(['Michal']);
    expect((await call('POST', `parties/${id}/actions`, { type: 'leave' }, yoavKey)).status).toBe(403);

    // Deleting removes the Party for everyone.
    expect((await call('DELETE', `parties/${id}`, undefined, adminKey)).body).toEqual({ deleted: true });
    expect(store.rows.size).toBe(0);
    expect((await call('GET', `parties/${id}`, undefined, adminKey)).status).toBe(404);
  });

  it('lets an admin make another member an admin too, alongside the creator', async () => {
    const { call, id, adminKey } = await setup();
    const act = (key: string, a: object) => call('POST', `parties/${id}/actions`, a, key);
    const joinAs = async (name: string) => {
      const j = await call('POST', `parties/${id}/join`, { name });
      await act(adminKey, { type: 'approve', memberId: j.body.memberId });
      return { key: j.body.key as string, memberId: j.body.memberId as string };
    };
    const noa = await joinAs('Noa');
    const guy = await joinAs('Guy');
    const creator = ((await call('GET', `parties/${id}`, undefined, adminKey)).body as PartyView).party!.adminId;

    // A plain member can't hand out the role.
    expect((await act(noa.key, { type: 'setAdmin', memberId: noa.memberId, admin: true })).status).toBe(403);
    const made = await act(adminKey, { type: 'setAdmin', memberId: noa.memberId, admin: true });
    expect(made.status).toBe(200);
    expect((made.body as PartyView).party!.coAdmins).toEqual([noa.memberId]);

    // Noa now sees the requests and can do admin things, and the creator still can.
    const asNoa = (await call('GET', `parties/${id}`, undefined, noa.key)).body as PartyView;
    expect(asNoa.isAdmin).toBe(true);
    expect(((await call('GET', `parties/${id}`, undefined, adminKey)).body as PartyView).isAdmin).toBe(true);
    expect(((await call('GET', `parties/${id}`, undefined, guy.key)).body as PartyView).isAdmin).toBe(false);
    const waiting = await call('POST', `parties/${id}/join`, { name: 'Dana' });
    expect((await act(noa.key, { type: 'approve', memberId: waiting.body.memberId })).status).toBe(200);

    // Nobody can take the creator out or their role away.
    expect((await act(noa.key, { type: 'setAdmin', memberId: creator, admin: false })).status).toBe(400);
    expect((await act(noa.key, { type: 'removeMember', memberId: creator })).status).toBe(400);

    // An admin who is not the creator can still leave, and the role goes with them.
    expect((await act(noa.key, { type: 'leave' })).status).toBe(200);
    const after = ((await call('GET', `parties/${id}`, undefined, adminKey)).body as PartyView).party!;
    expect(after.coAdmins).toEqual([]);
    expect(after.members.map((m) => m.name)).toEqual(['Michal', 'Guy', 'Dana']);

    // Taking the role back works too.
    await act(adminKey, { type: 'setAdmin', memberId: guy.memberId, admin: true });
    await act(adminKey, { type: 'setAdmin', memberId: guy.memberId, admin: false });
    expect(((await call('GET', `parties/${id}`, undefined, guy.key)).body as PartyView).isAdmin).toBe(false);
  });

  it('rejects bad input and unknown Parties', async () => {
    const { call, id, adminKey } = await setup();
    expect((await call('GET', 'parties/nope-nope-nope')).status).toBe(404);
    expect((await call('POST', `parties/${id}/join`, { name: '' })).status).toBe(400);
    expect((await call('POST', 'parties', { adminName: 'A', settings: { ...settings, title: '' } })).status).toBe(400);
    expect((await call('POST', `parties/${id}/actions`, { type: 'nope' }, adminKey)).status).toBe(400);
    expect((await call('POST', `parties/${id}/actions`, { type: 'startVote' }, 'wrong-key')).status).toBe(403);
  });

  it('keeps both changes when two members save at once', async () => {
    const { call, id, adminKey } = await setup();
    const j = await call('POST', `parties/${id}/join`, { name: 'Shira' });
    await call('POST', `parties/${id}/actions`, { type: 'approve', memberId: j.body.memberId }, adminKey);
    await Promise.all([
      call('POST', `parties/${id}/actions`, { type: 'setConstraints', mode: 'blacklist', dates: [], picks: [0] }, adminKey),
      call('POST', `parties/${id}/actions`, { type: 'setConstraints', mode: 'blacklist', dates: [], picks: [1] }, j.body.key),
    ]);
    const v = (await call('GET', `parties/${id}`, undefined, adminKey)).body as PartyView;
    expect(v.party!.members.every((m) => m.dateMode === 'blacklist')).toBe(true);
  });

  it('creates a sample Party only when run on the developer’s computer', async () => {
    const { call, store } = await setup();
    // The public site has no sample Party.
    expect((await call('POST', 'parties/sample')).status).toBe(404);
    const res = await handle(new Request('http://127.0.0.1:8788/api/parties/sample', { method: 'POST' }), store);
    expect(res.status).toBe(201);
    const body = (await res.json()) as any;
    expect(body.view.party.options.length).toBe(0);
    expect(body.view.isAdmin).toBe(true);
  });

  it('keeps the collector routes closed without the right secret', async () => {
    const store = new MemoryStore();
    const deps: DealDeps = { cache: new MemoryCache(), sources: fakeSources(), ctx: { fetch } };
    const post = async (d: DealDeps, key?: string) => (await handle(new Request('http://x/api/collect/next', {
      method: 'POST', headers: { 'content-type': 'application/json', ...(key ? { 'x-collector-key': key } : {}) }, body: JSON.stringify({ source: 'flights' }),
    }), store, d)).status;
    expect(await post(deps, 'anything')).toBe(503); // no secret set on the server
    expect(await post({ ...deps, collectorKey: 'secret' })).toBe(403);
    expect(await post({ ...deps, collectorKey: 'secret' }, 'wrong')).toBe(403);
    expect(await post({ ...deps, collectorKey: 'secret' }, 'secret')).toBe(200);
  });

  it('plans the collector\'s searches from the stored Parties, a batch per request', async () => {
    const store = new MemoryStore();
    const away = fake('away', ['val-thorens', 'tignes', 'la-plagne'], ['lodging'], 400, 'EUR', { offsite: true });
    const deps: DealDeps = { cache: new MemoryCache(), sources: [...fakeSources(), away], ctx: { fetch }, collectorKey: 'secret', now: () => new Date('2026-12-07T08:00:00Z') };
    await client(store, deps)('POST', 'parties', { adminName: 'Michal', settings });
    const plan = async (key: string) => {
      const res = await handle(new Request('http://x/api/collect/plan', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-collector-key': key }, body: JSON.stringify({ source: 'away' }),
      }), store, deps);
      return { status: res.status, body: await res.json() };
    };
    expect((await plan('wrong')).status).toBe(403);
    // 14 start dates in February, three resorts: 42 searches, noted 30 at a time.
    expect((await plan('secret')).body).toEqual({ planned: true, parties: 1, searches: 42, fresh: 0, added: 30, left: 12 });
    expect((await plan('secret')).body).toEqual({ planned: true, parties: 1, searches: 42, fresh: 0, added: 12, left: 0 });
  });
});
