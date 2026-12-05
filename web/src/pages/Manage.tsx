import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { addDays, isComplete, rangeLabel } from '../lib';
import { dayOfMonth, ils, ilsK, long, runsText, span } from '../app/format';
import { sharedSpan } from '../app/fit';
import { useParty } from '../app/useParty';
import { ConstraintsEditor, monthsOf, WEEKDAYS } from './Member';

/** The member's own dates and budget on the Overview: a summary that opens into the editor in place. */
function MyConstraints() {
  const { party, me } = useParty();
  const complete = isComplete(me);
  const [editing, setEditing] = useState(!complete);
  const free = party.freeDays(me.id);
  const ranges = party.settings.priceRanges;
  const budget = [...me.priceRangePicks].sort((a, b) => a - b).map((i) => ranges[i]).filter((r) => !!r).map((r) => rangeLabel(r!)).join(', ');
  return (
    <section className="card focus" aria-labelledby="mine">
      <div className="between" style={{ alignItems: 'center' }}>
        <div className="stack-4" style={{ gap: 2 }}>
          <h2 id="mine">Your dates and budget</h2>
          {!complete && <span className="help">Mark when you can go and what you can spend. You can change it later.</span>}
        </div>
        {complete && !editing && !party.locked && <button type="button" className="btn sm" onClick={() => setEditing(true)}>Edit</button>}
      </div>
      {editing ? (
        <ConstraintsEditor bare onSaved={() => setEditing(false)} {...(complete ? { onCancel: () => setEditing(false) } : {})} />
      ) : (
        <div className="grid2" style={{ gap: 8 }}>
          <div className="tile"><span className="k">You can go</span><span className="v">{free.size ? runsText(free) : 'No free days'}</span></div>
          <div className="tile"><span className="k">Your budget per person</span><span className="v">{budget}</span></div>
        </div>
      )}
    </section>
  );
}

export default function Manage() {
  const { id, view, party, me, isAdmin, act, busy, error } = useParty();
  const [params] = useSearchParams();
  const [copied, setCopied] = useState(false);
  const s = party.settings;
  const members = [...party.members.values()];
  const done = members.filter(isComplete);
  const pending = members.filter((m) => !isComplete(m));
  const starts = party.possibleStartDates();
  const shared = sharedSpan(party.sharedPriceRanges());
  const window = party.windowDays();
  const freeBy = new Map(done.map((m) => [m.id, party.freeDays(m.id)]));
  const inviteUrl = `${location.origin}/p/${id}/join`;
  const adminName = party.members.get(party.adminId)?.name ?? '';
  const options = [...party.options.values()].sort((a, b) => a.pricePerPersonIls - b.pricePerPersonIls);
  const shortlist = party.shortlist(3);
  const totalVotes = members.reduce((n, m) => n + m.votes.size, 0);

  async function copy() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <main className="page">
      {params.get('created') && (
        <div className="notice">Your Party is ready. Send the invite link below to the group, then fill in your own dates and budget.</div>
      )}
      <div className="between" style={{ alignItems: 'flex-start' }}>
        <div className="stack-4">
          <div className="eyebrow">{isAdmin ? 'Your Party' : `Party by ${adminName}`}</div>
          <h1 style={{ fontSize: 26 }}>{s.title}</h1>
          <div className="help" style={{ fontSize: 14 }}>{done.length} of {members.length} members have filled in</div>
        </div>
        {isAdmin && <Link viewTransition className="btn ghost" to={`/p/${id}/edit`}>Edit</Link>}
      </div>
      {error && <div className="error" role="alert">{error}</div>}

      {isAdmin && view.pending.length > 0 && (
        <section className="card" aria-labelledby="requests" style={{ gap: 10 }}>
          <div className="between">
            <h2 id="requests" style={{ fontSize: 16 }}>Asking to join</h2>
            <span className="small muted">{view.pending.length}</span>
          </div>
          <p className="help">Only approve people you know. Anyone with the invite link can ask to join.</p>
          {view.pending.map((r) => (
            <div key={r.id} className="between" style={{ alignItems: 'center' }}>
              <span className="row" style={{ gap: 10 }}>
                <span className="avatar">{r.name.slice(0, 1).toUpperCase()}</span>
                <span style={{ fontWeight: 600 }}>{r.name}</span>
              </span>
              <span className="row" style={{ gap: 6 }}>
                <button className="btn ghost" disabled={busy} onClick={() => act({ type: 'decline', memberId: r.id })}>Decline</button>
                <button className="btn primary" disabled={busy} onClick={() => act({ type: 'approve', memberId: r.id })}>Approve</button>
              </span>
            </div>
          ))}
        </section>
      )}

      <MyConstraints />

      <div className="card dark" style={{ gap: 14 }}>
        <div className="grid2" style={{ gap: 12 }}>
          <div className="stack-4">
            <span className="small muted">Dates that fit everyone</span>
            <span className="num" style={{ fontSize: 22, fontWeight: 700 }}>
              {starts.length ? span(starts[0]!, addDays(starts[0]!, s.tripNights)) : done.length ? 'None yet' : '–'}
            </span>
            <span className="small muted">
              {starts.length > 1 ? `${s.tripNights} nights · ${starts.length} start dates work` : `${s.tripNights} nights`}
            </span>
          </div>
          <div className="stack-4">
            <span className="small muted">Shared budget per person</span>
            <span className="num" style={{ fontSize: 22, fontWeight: 700 }}>
              {shared ? `${ils(shared[0])}–${shared[1].toLocaleString('en-US')}` : done.length ? 'No overlap' : '–'}
            </span>
            <span className="small muted">{done.length ? `The range all ${done.length} picked` : 'Waiting for members'}</span>
          </div>
        </div>
        <div className="wrap" style={{ paddingTop: 12, borderTop: '1px solid var(--night-line)' }}>
          <span className="pill">From {s.departureAirport === 'TLV' ? 'Tel Aviv' : s.departureAirport}</span>
          <span className="pill">{s.destinationCountries.length ? s.destinationCountries.join(', ') : 'Anywhere in Europe'}</span>
          <span className="pill">{s.packageSuppliers.length} package suppliers</span>
          {s.includeSelfAssembled && <span className="pill">+ self-assembled trips</span>}
          {s.skiInSkiOut !== false && <span className="pill">Ski-in, ski-out preferred</span>}
          <span className="pill">{party.votingOpen ? 'Vote is open' : 'Collecting dates and budgets'}</span>
        </div>
      </div>

      {party.votingOpen && (
        <section className="card">
          <div className="between">
            <h2 style={{ fontSize: 16 }}>Leading options</h2>
            <span className="small muted">{totalVotes} votes so far</span>
          </div>
          {shortlist.entries.length === 0 && <p className="help">No option fits anyone who filled in yet.</p>}
          {!shortlist.fitsEveryone && shortlist.entries.length > 0 && (
            <p className="small warn">No option fits everyone. These fit the most members.</p>
          )}
          {shortlist.entries.map((e, i) => (
            <div key={e.option.id} className="between" style={{ alignItems: 'center' }}>
              <span className="stack-4" style={{ gap: 2 }}>
                <span style={{ fontWeight: 600 }}>{i + 1}. {e.option.resort} · {span(e.option.start, addDays(e.option.start, e.option.nights))}</span>
                <span className="small muted">{e.option.title} · {ils(e.option.pricePerPersonIls)}</span>
              </span>
              <span className="small" style={{ fontWeight: 600 }}>{e.votes.yes} {e.votes.yes === 1 ? 'vote' : 'votes'}</span>
            </div>
          ))}
          <Link viewTransition className="btn primary" to={`/p/${id}/vote`}>Go to the vote</Link>
        </section>
      )}

      <section className="card" style={{ gap: 10 }}>
        <div className="between">
          <h2 style={{ fontSize: 16 }}>Who can go</h2>
          <span className="small muted">of {done.length} filled in</span>
        </div>
        {monthsOf(window).map((m) => (
          <div key={m.key} className="stack" style={{ gap: 4 }}>
            <div className="small" style={{ fontWeight: 600 }}>{m.title}</div>
            <div className="weekdays" style={{ gap: 4, fontSize: 11 }}>{WEEKDAYS.map((w) => <span key={w}>{w}</span>)}</div>
            <div className="cal compact">
              {m.cells.map((d, i) => {
                if (d === null) return <span key={`pad-${i}`} />;
                const c = done.filter((x) => freeBy.get(x.id)?.has(d)).length;
                const cls = done.length && c === done.length ? 'all' : done.length > 1 && c === done.length - 1 ? 'most' : '';
                return (
                  <div key={d} className={`heat ${cls}`} title={`${long(d)}: ${c} of ${done.length} can go`}>
                    <b>{dayOfMonth(d)}</b><span>{c}/{done.length}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        <div className="legend">
          <span><span className="swatch" style={{ background: 'var(--ok)', width: 12, height: 12 }} />All {done.length}</span>
          <span><span className="swatch" style={{ background: 'var(--ok-mid)', width: 12, height: 12 }} />All but one</span>
          <span><span className="swatch" style={{ border: '1px solid var(--field)', width: 10, height: 10 }} />Fewer</span>
        </div>
      </section>

      <section className="card" style={{ gap: 10 }}>
        <h2 style={{ fontSize: 16 }}>Budget range picks</h2>
        {s.priceRanges.map((r, i) => {
          const c = done.filter((m) => m.priceRangePicks.has(i)).length;
          const pct = done.length ? Math.round((c / done.length) * 100) : 0;
          return (
            <div key={i} className="bar-row">
              <span className="num" style={{ fontWeight: 600 }}>₪{ilsK(r.minIls)}–{ilsK(r.maxIls)}k</span>
              <span className="bar"><span className={done.length && c === done.length ? 'all' : ''} style={{ width: `${pct}%` }} /></span>
              <span className="small muted" style={{ textAlign: 'right' }}>{c} of {done.length}</span>
            </div>
          );
        })}
      </section>

      <section className="card flush" aria-label="Members">
        {members.map((m) => {
          const complete = isComplete(m);
          const free = party.freeDays(m.id);
          return (
            <div key={m.id} className="member">
              <span className="avatar">{m.name.slice(0, 1).toUpperCase()}</span>
              <span className="stack-4" style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <span style={{ fontSize: 15, fontWeight: 600 }}>{m.name}{m.id === party.adminId ? ' (admin)' : ''}{m.id === me.id ? ' · you' : ''}</span>
                {complete && (isAdmin || m.id === me.id) ? (
                  <>
                    <span className="small muted">
                      {m.dateMode === 'whitelist' ? 'Available list · ' : 'Unavailable list · '}
                      {free.size ? `Can go ${runsText(free)}` : 'No free days'}
                    </span>
                    <span className="small muted">Budget: {[...m.priceRangePicks].sort((a, b) => a - b).map((i) => s.priceRanges[i]).filter((r) => !!r).map((r) => rangeLabel(r!)).join(', ')}</span>
                  </>
                ) : (
                  <span className="small muted">{complete ? 'Dates and budget in' : 'Hasn’t filled in yet'}</span>
                )}
              </span>
              <span className={`tag ${complete ? 'ok' : 'wait'}`}>{complete ? 'Filled in' : 'Pending'}</span>
              {isAdmin && m.id !== party.adminId && (
                <button className="btn ghost sm" aria-label={`Remove ${m.name}`} disabled={busy}
                  onClick={() => { if (confirm(`Remove ${m.name} from the Party? Their dates, budget and votes are deleted.`)) act({ type: 'removeMember', memberId: m.id }); }}>
                  Remove
                </button>
              )}
            </div>
          );
        })}
        <div className="stack" style={{ padding: 14 }}>
          <div className="label">Invite link</div>
          <div className="row">
            <input className="input sm" readOnly value={inviteUrl} aria-label="Invite link" onFocus={(e) => e.target.select()} />
            <button className="btn" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
          </div>
          <p className="small muted">Anyone with this link can ask to join. You approve each person before they see the Party.</p>
        </div>
      </section>

      <section className="card">
        <div className="between">
          <h2 style={{ fontSize: 16 }}>Trip options for the vote</h2>
          <span className="small muted">{options.length}</span>
        </div>
        {options.length === 0 && <p className="help">No options yet. {isAdmin ? 'Add some from the deals.' : 'The admin adds them from the deals.'}</p>}
        {options.map((o) => (
          <div key={o.id} className="between" style={{ alignItems: 'center' }}>
            <span className="stack-4" style={{ gap: 2 }}>
              <span style={{ fontWeight: 600 }}>{o.resort}, {o.country}</span>
              <span className="small muted">{o.title} · {span(o.start, addDays(o.start, o.nights))} · {ils(o.pricePerPersonIls)}</span>
            </span>
            {isAdmin && (
              <button className="btn ghost" disabled={busy} onClick={() => act({ type: 'removeOption', optionId: o.id })}>Remove</button>
            )}
          </div>
        ))}
        <Link viewTransition className="btn" to={`/p/${id}/deals`}>{isAdmin ? 'Find deals to add' : 'See the deals'}</Link>
      </section>

      {isAdmin && pending.length > 0 && !party.votingOpen && (
        <p className="help">Still waiting for {pending.map((m) => m.name).join(', ')}. Send them the invite link.</p>
      )}
      {isAdmin && !party.votingOpen && (
        <button className="btn primary big" disabled={busy} onClick={() => act({ type: 'startVote' })}>Lock constraints and start the vote</button>
      )}
      {isAdmin && party.votingOpen && (
        <button className="btn dark big" style={{ background: 'var(--surface)' }}
          disabled={busy} onClick={() => act({ type: 'closeVote' })}>Close the vote</button>
      )}
      {!isAdmin && party.votingOpen && <Link viewTransition className="btn primary big" to={`/p/${id}/vote`}>Vote on where and when</Link>}
      <p className="small muted">Window {long(s.windowStart)} – {long(s.windowEnd)}.</p>
    </main>
  );
}
