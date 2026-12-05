import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { addDays } from '../lib';
import { ils, span } from '../app/format';
import { sharedSpan } from '../app/fit';
import { bookingsText, candidateStarts, dealsForParty, inRanges, isSkiIn, liftText } from '../app/deals';
import { toggleCompare } from '../app/store';
import { OrderPanel } from '../app/OrderPanel';
import { useParty } from '../app/useParty';

type Filter = 'all' | 'package' | 'self-assembled' | 'ski-in';

export default function Deals() {
  const { id, party, isAdmin, act, busy, error, setError, compare } = useParty();
  const s = party.settings;
  const starts = useMemo(() => candidateStarts(party), [party]);
  const [start, setStart] = useState<string>('all');
  const [filter, setFilter] = useState<Filter>('all');
  const shared = party.sharedPriceRanges();
  const [budgetOnly, setBudgetOnly] = useState(shared.length > 0);
  const all = useMemo(() => dealsForParty(party), [party]);
  const shown = all.filter((d) =>
    (start === 'all' || d.start === start) &&
    (filter === 'all' || (filter === 'ski-in' ? isSkiIn(d) : d.kind === filter)) &&
    (!budgetOnly || inRanges(d.total, shared)));
  const span2 = sharedSpan(shared);
  const nCmp = compare.length;
  const [ordering, setOrdering] = useState<string | null>(null);
  const people = party.members.size;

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
      <p className="small muted">Every price is the full trip per person: flight, lodging, transfer, lift pass, gear and food. Anything a package leaves out is estimated and marked as an add-on. Sample deals, not a live search.</p>
      {error && <div className="error" role="alert">{error}</div>}
      {shown.length === 0 && <p className="help">Nothing matches. Try another filter{budgetOnly ? ' or show deals outside the budget' : ''}.</p>}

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
                <div key={p.label} className={`part ${p.included ? 'in' : d.isPackage ? 'add' : ''}`}>
                  <span className="k">{p.label}</span>
                  <span className="v">{p.included ? 'Included' : `${d.isPackage ? '+' : ''}${ils(p.price)}`}</span>
                </div>
              ))}
            </div>
            <div className="facts">
              <span>{liftText(d)}</span>
              <span>{d.offer.cancelText}</span>
              <span>{bookingsText(d)}{d.website ? ` · ${d.website}` : ''}</span>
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
            <button className={`btn ${ordering === d.id ? 'on' : ''}`} aria-expanded={ordering === d.id}
              onClick={() => setOrdering(ordering === d.id ? null : d.id)}>
              {d.isPackage ? 'Order this package' : 'Order the parts'}
            </button>
            {ordering === d.id && <OrderPanel deal={d} people={people} />}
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
