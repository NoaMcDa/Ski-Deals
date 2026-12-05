import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { addDays } from '../lib';
import { ils, long, span } from '../app/format';
import { sharedSpan } from '../app/fit';
import { bookingsText, candidateStarts, inRanges, isSkiIn, liftText } from '../app/deals';
import { toggleCompare } from '../app/store';
import { useDeals, useParty } from '../app/useParty';

type Filter = 'all' | 'package' | 'self-assembled' | 'ski-in';

export default function Deals() {
  const { id, party, isAdmin, act, busy, error, setError, compare } = useParty();
  const s = party.settings;
  const starts = useMemo(() => candidateStarts(party), [party]);
  const [start, setStart] = useState<string>('all');
  const [filter, setFilter] = useState<Filter>('all');
  const shared = party.sharedPriceRanges();
  const [budgetOnly, setBudgetOnly] = useState(shared.length > 0);
  const { view, error: dealsError, reload } = useDeals(true);
  const all = view?.deals ?? [];
  const jobs = view?.jobs;
  const failing = view?.sources.filter((x) => x.failed > 0 && !x.pausedUntil) ?? [];
  const waiting = view?.sources.filter((x) => x.deferred > 0 || x.pausedUntil) ?? [];
  const shown = all.filter((d) =>
    (start === 'all' || d.start === start) &&
    (filter === 'all' || (filter === 'ski-in' ? isSkiIn(d) : d.kind === filter)) &&
    (!budgetOnly || inRanges(d.total, shared)));
  const span2 = sharedSpan(shared);
  const nCmp = compare.length;

  return (
    <main className="page">
      <div className="stack-4">
        <div className="eyebrow">Deals for {s.title}</div>
        <h1 style={{ fontSize: 26 }}>{shown.length} {shown.length === 1 ? 'option' : 'options'}{budgetOnly ? ' in your budget' : ''}</h1>
      </div>
      <div className="wrap" style={{ gap: 6 }}>
        <span className="pill light">{s.tripNights} nights</span>
        <span className="pill light">From {s.departureAirport === 'TLV' ? 'Tel Aviv' : s.departureAirport}</span>
        <span className="pill light">{s.destinationCountries.length ? s.destinationCountries.join(', ') : 'Anywhere in Europe'}</span>
        {span2 && <span className="pill light">{ils(span2[0])}–{span2[1].toLocaleString('en-US')} per person</span>}
        {s.skiInSkiOut !== false && <span className="pill light">Ski-in, ski-out first</span>}
      </div>

      {starts.length > 1 && (
        <div className="wrap" role="group" aria-label="Dates">
          <button className={`chip sm ${start === 'all' ? 'on' : ''}`} aria-pressed={start === 'all'} onClick={() => setStart('all')}>All dates</button>
          {starts.map((d) => (
            <button key={d} className={`chip sm ${start === d ? 'on' : ''}`} aria-pressed={start === d} onClick={() => setStart(d)}>{span(d, addDays(d, s.tripNights))}</button>
          ))}
        </div>
      )}
      <div className="wrap" role="group" aria-label="Deal type">
        {([['all', 'All'], ['package', 'Packages'], ['self-assembled', 'Self-assembled'], ['ski-in', 'Ski-in, ski-out']] as const).map(([k, label]) => (
          <button key={k} className={`chip ${filter === k ? 'on' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>
        ))}
      </div>
      {shared.length > 0 && (
        <label className="row small" style={{ fontSize: 14 }}>
          <input type="checkbox" checked={budgetOnly} onChange={() => setBudgetOnly(!budgetOnly)} style={{ width: 20, height: 20, accentColor: '#1D5A9E' }} />
          Only deals in the shared budget
        </label>
      )}
      <p className="small muted">
        Every price is the full trip per person, for {view?.people ?? 2} sharing: flight, lodging, transfer, lift pass, gear and food.
        The transfer is a private vehicle shared by the group of {view?.group ?? 2}.
        Prices come live from each site and are converted to shekels{view ? ` at the rates of ${long(view.rates.date)}` : ''}. Anything a package leaves out is added from another site; “est.” marks a rule-of-thumb figure where no site gave a price.
      </p>
      {dealsError && <div className="error" role="alert">{dealsError} <button className="btn ghost" onClick={() => void reload()}>Try again</button></div>}
      {!view && !dealsError && <p className="help" role="status">Loading the deals…</p>}
      {jobs && jobs.pending > 0 && (
        <div className="search-status" role="status">
          <div className="between"><span>Searching the sites: {jobs.done + jobs.failed} of {jobs.total} searches done</span><span>{all.length} deals so far</span></div>
          <div className="search-bar"><i style={{ width: `${Math.round(((jobs.done + jobs.failed) / Math.max(1, jobs.total)) * 100)}%` }} /></div>
        </div>
      )}
      {jobs && jobs.pending === 0 && (
        <p className="small muted" role="status">
          Searched {view!.sources.length} sites{view!.fetchedAt ? `, last at ${new Date(view!.fetchedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : ''}.
          {failing.length > 0 && ` No answer from ${failing.map((x) => x.name).join(', ')}; they are tried again in 20 minutes.`}
          {waiting.map((x) => x.pausedUntil
            ? ` ${x.name} refused and is paused until ${new Date(x.pausedUntil).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.`
            : ` ${x.name} is read slowly by a separate browser job, so ${x.deferred} of its searches are still waiting.`).join('')}
        </p>
      )}
      {error && <div className="error" role="alert">{error}</div>}
      {view && shown.length === 0 && (
        <p className="help">{all.length === 0
          ? (jobs && jobs.pending > 0 ? 'No deals yet. They appear here as each site answers.' : 'No site has a trip on sale for these dates and destinations.')
          : `Nothing matches. Try another filter${budgetOnly ? ' or show deals outside the budget' : ''}.`}</p>
      )}

      {shown.map((d) => {
        const inCompare = compare.includes(d.id);
        const inVote = party.options.has(d.id);
        return (
          <article key={d.id} className="card">
            <div className="wrap" style={{ gap: 6, alignItems: 'center' }}>
              <span className={`tag ${d.isPackage ? 'pkg' : 'self'}`}>{d.isPackage ? 'Package' : 'Self-assembled'}</span>
              {d.badges.map((b) => <span key={b} className="tag badge">{b}</span>)}
              {isSkiIn(d) && <span className="tag ok">Ski-in, ski-out</span>}
              {inVote && <span className="tag ok">In the vote</span>}
            </div>
            <div className="between" style={{ alignItems: 'flex-start' }}>
              <div className="stack-4" style={{ gap: 2, minWidth: 0 }}>
                <h2 style={{ fontSize: 17, fontFamily: 'Inter, sans-serif' }}>{d.name}</h2>
                <span className="help">{d.resort.name}, {d.resort.country} · {d.offer.lodging}</span>
                <span className="small muted">{span(d.start, d.end)}</span>
              </div>
              <div style={{ textAlign: 'right', flex: 'none' }}>
                <div className="price-big">{ils(d.total)}</div>
                <div className="small muted" style={{ fontSize: 11, marginTop: 4 }}>per person, all in</div>
              </div>
            </div>
            <div className="parts">
              {d.parts.map((p) => (
                <div key={p.label} className={`part ${p.included ? 'in' : d.isPackage ? 'add' : ''}`} title={p.title}>
                  <span className="k">{p.label}</span>
                  <span className="v">{p.included ? 'Included' : `${d.isPackage ? '+' : ''}${ils(p.price)}${p.estimate ? ' est.' : ''}`}</span>
                  {!p.included && <span className="src">{p.source}</span>}
                </div>
              ))}
            </div>
            <div className="facts">
              <span>{liftText(d)}</span>
              <span>{d.offer.cancelText}</span>
              <span>{bookingsText(d)} · <a href={d.offer.url} target="_blank" rel="noopener noreferrer">See it on {d.website ?? 'the site'}</a></span>
              {d.offer.note && <span className="muted">{d.offer.note}</span>}
            </div>
            <div className="grid2" style={{ gap: 8 }}>
              <button className={`btn ${inCompare ? 'on' : 'ghost'}`} aria-pressed={inCompare}
                onClick={() => { if (!toggleCompare(id, d.id)) setError('You can compare up to 3 deals. Remove one first.'); else setError(null); }}>
                {inCompare ? 'In comparison' : 'Add to comparison'}
              </button>
              {isAdmin ? (
                <button className="btn" disabled={busy} onClick={() => act(inVote ? { type: 'removeOption', optionId: d.id } : { type: 'addOption', dealId: d.id })}>
                  {inVote ? 'Remove from vote' : 'Add to vote'}
                </button>
              ) : <span />}
            </div>
          </article>
        );
      })}

      <div className="dock">
        <div className="dock-inner">
          <span>{nCmp} of 3 picked to compare</span>
          <Link className="btn" to={`/p/${id}/compare`}>Compare</Link>
        </div>
      </div>
    </main>
  );
}
