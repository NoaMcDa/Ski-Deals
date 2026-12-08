import { useState, type CSSProperties } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { addDays, isComplete, rangeLabel } from '../lib';
import { dayOfMonth, ils, ilsK, long, runsText, span } from '../app/format';
import { sharedSpan } from '../app/fit';
import { useParty } from '../app/useParty';
import { ApiError, deleteParty, forgetParty, leaveParty } from '../app/store';
import { SnowBurst, useJustClosed } from '../app/Motion';
import { monthsOf, WEEKDAYS } from './Member';

/** The member's own dates and budget on the Overview: a summary that opens into the editor in place. */
/**
 * The Party's two management pages share their data. The Overview shows only the Party's summary
 * and a button to the member's own dates; everything about the group (requests, members, invite
 * link, who can go, the options and the vote) is on the Group page.
 */
export default function Manage({ group = false }: { group?: boolean }) {
  const { id, view, party, me, isAdmin, act, busy, error } = useParty();
  const [params] = useSearchParams();
  const [copied, setCopied] = useState(false);
  const navigate = useNavigate();
  /** Deleting the Party (admin) or leaving it (member): in progress, or the server's refusal. */
  const [ending, setEnding] = useState(false);
  const [endError, setEndError] = useState<string | null>(null);
  /** The day of the "Who can go" map the admin tapped, to see who can't go then. */
  const [day, setDay] = useState<string | null>(null);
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
  // Closing the vote here shows the winning option once, with a burst of snow; a later visit doesn't replay it.
  const justClosed = useJustClosed(party.votingOpen);
  const won = justClosed ? party.shortlist(1).entries[0] : undefined;

  async function copy() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  /** An admin deletes the Party for everyone; a member takes themself out. Both are asked first. */
  async function end(remove: boolean) {
    const sure = remove
      ? confirm(`Delete “${s.title}” for everyone? Its members, dates, budgets, options and votes are deleted. This can’t be undone.`)
      : confirm(`Leave “${s.title}”? Your dates, budget and votes are deleted.`);
    if (!sure) return;
    setEnding(true);
    setEndError(null);
    try {
      await (remove ? deleteParty(id) : leaveParty(id));
    } catch (e) {
      setEnding(false);
      if (!(e instanceof ApiError)) throw e;
      setEndError(e.message);
      return;
    }
    forgetParty(id);
    navigate('/', { replace: true });
  }

  return (
    <main className="page">
      {!group && params.get('created') && (
        <div className="notice">Your Party is ready. Fill in your own dates and budget, and send the invite link from the Group page.</div>
      )}
      <div className="between" style={{ alignItems: 'flex-start' }}>
        <div className="stack-4">
          <div className="eyebrow">{group ? s.title : isAdmin ? 'Your Party' : `Party by ${adminName}`}</div>
          <h1 style={{ fontSize: 26 }}>{group ? 'Group' : s.title}</h1>
          <div className="help" style={{ fontSize: 14 }}>{done.length} of {members.length} members have filled in</div>
        </div>
        {!group && isAdmin && <Link viewTransition className="btn ghost" to={`/p/${id}/edit`}>Edit</Link>}
      </div>
      {error && <div className="error" role="alert">{error}</div>}

      {group && isAdmin && view.pending.length > 0 && (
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

      {!group && <div className="card dark" style={{ gap: 14 }}>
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
      </div>}

      {!group && !party.locked && (
        <Link viewTransition className={`btn big ${isComplete(me) ? '' : 'primary'}`} to={`/p/${id}/me`}>
          {isComplete(me) ? 'Change my dates and budget' : 'Choose my dates and budget'}
        </Link>
      )}

      {group && <>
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
                // The share of people who can go sets how deep the green is; the text turns white once it is dark.
                const pct = done.length ? Math.round((c / done.length) * 100) : 0;
                const cls = `heat ${c === 0 ? 'zero' : ''} ${pct >= 70 ? 'dark' : ''} ${day === d ? 'picked' : ''}`;
                const label = `${long(d)}: ${c} of ${done.length} can go`;
                const inner = <><b>{dayOfMonth(d)}</b><span>{c}/{done.length}</span></>;
                return isAdmin
                  ? <button key={d} type="button" className={cls} style={{ '--p': pct } as CSSProperties} aria-label={label} aria-pressed={day === d} onClick={() => setDay(day === d ? null : d)}>{inner}</button>
                  : <div key={d} className={cls} style={{ '--p': pct } as CSSProperties} title={label}>{inner}</div>;
              })}
            </div>
          </div>
        ))}
        <div className="heat-scale">
          <span>Nobody</span>
          <span className="steps" aria-hidden="true">{[0, 20, 40, 60, 80, 100].map((p) => <i key={p} style={{ '--p': p } as CSSProperties} />)}</span>
          <span>All {done.length}</span>
        </div>
        <p className="small muted">The darker the green, the more people can go that day.{isAdmin && ' Tap a day to see who can’t.'}</p>
        {isAdmin && day && (() => {
          const cant = done.filter((x) => !freeBy.get(x.id)?.has(day));
          return (
            <div className="heat-day" role="status">
              <b>{long(day)} · {done.length - cant.length} of {done.length} can go</b>
              <span>{cant.length ? `Can’t: ${cant.map((x) => x.name).join(', ')}` : 'Everyone who filled in can go.'}</span>
            </div>
          );
        })()}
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
                <span style={{ fontSize: 15, fontWeight: 600 }}>{m.name}{party.isAdmin(m.id) ? ' (admin)' : ''}{m.id === me.id ? ' · you' : ''}</span>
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
                <span className="member-actions">
                  <button className="btn ghost sm" disabled={busy}
                    aria-label={party.coAdmins.has(m.id) ? `Stop ${m.name} being an admin` : `Make ${m.name} an admin`}
                    onClick={() => {
                      const make = !party.coAdmins.has(m.id);
                      if (confirm(make ? `Make ${m.name} an admin? They can change the settings, approve and remove members, run the vote and delete the Party.` : `Stop ${m.name} being an admin?`)) act({ type: 'setAdmin', memberId: m.id, admin: make });
                    }}>
                    {party.coAdmins.has(m.id) ? 'Not admin' : 'Make admin'}
                  </button>
                  {m.id !== me.id && (
                    <button className="btn ghost sm" aria-label={`Remove ${m.name}`} disabled={busy}
                      onClick={() => { if (confirm(`Remove ${m.name} from the Party? Their dates, budget and votes are deleted.`)) act({ type: 'removeMember', memberId: m.id }); }}>
                      Remove
                    </button>
                  )}
                </span>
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

      {justClosed && <SnowBurst />}
      {won && (
        <section className="card won" role="status" style={{ gap: 4 }}>
          <div className="eyebrow">The vote is closed. The group picked</div>
          <h2>{won.option.resort} · {span(won.option.start, addDays(won.option.start, won.option.nights))}</h2>
          <span className="small muted">{won.option.title} · {ils(won.option.pricePerPersonIls)} · {won.votes.yes} {won.votes.yes === 1 ? 'vote' : 'votes'}</span>
        </section>
      )}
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

      <section className="card" aria-labelledby="end-party" style={{ gap: 10 }}>
        <h2 id="end-party" style={{ fontSize: 16 }}>{isAdmin ? 'Delete this Party' : 'Leave this Party'}</h2>
        <p className="help">{isAdmin
          ? 'Deletes the Party for everyone: its members, their dates and budgets, the options and the votes. This can’t be undone.'
          : 'Your dates, budget and votes are deleted. To come back you need the invite link and the admin’s approval again.'}</p>
        {endError && <div className="error" role="alert">{endError}</div>}
        <div className="wrap" style={{ gap: 8 }}>
          {isAdmin && (
            <button className="btn danger" disabled={busy || ending} onClick={() => end(true)}>{ending ? 'Deleting…' : 'Delete this Party'}</button>
          )}
          {/* Everyone but the creator can leave, an admin they made included. */}
          {me.id !== party.adminId && (
            <button className={`btn ${isAdmin ? 'ghost' : 'danger'}`} disabled={busy || ending} onClick={() => end(false)}>{ending && !isAdmin ? 'Leaving…' : 'Leave this Party'}</button>
          )}
        </div>
      </section>
      </>}
    </main>
  );
}
