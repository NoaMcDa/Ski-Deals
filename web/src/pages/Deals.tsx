import { useMemo, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { addDays } from '../lib';
import { ils, long, span } from '../app/format';
import { sharedSpan } from '../app/fit';
import {
  airlineOf, bookingList, bookingsText, candidateStarts, includedText, inRanges, isSkiIn, liftText, quoteText, sortDeals,
  type Deal, type DealSort, type DealsView, type PartLabel,
} from '../app/deals';
import { Icon, type IconName } from '../app/ResortArt';
import { toggleCompare } from '../app/store';
import { useDeals, useParty } from '../app/useParty';

type Filter = 'all' | 'package' | 'self-assembled' | 'ski-in';

const PART_ICON: Record<PartLabel, IconName> = {
  Flight: 'plane', Lodging: 'bed', Transfer: 'bus', 'Lift pass': 'ticket', Gear: 'skis', Food: 'food',
};

const SORTS: readonly (readonly [DealSort, string])[] = [
  ['recommended', 'Recommended'], ['price', 'Cheapest first'], ['lift', 'Closest to the slopes'],
];

/** What one site did for this Party's searches, in a few words. */
function siteStatus(x: DealsView['sources'][number]): { text: string; bad: boolean } {
  if (x.pausedUntil) return { text: 'Refused, paused for now', bad: true };
  if (x.offers > 0) return { text: `${x.offers} ${x.offers === 1 ? 'offer' : 'offers'}${x.failed ? `, ${x.failed} searches refused` : ''}`, bad: false };
  if (x.deferred > 0) return { text: 'Waiting for the collector', bad: false };
  if (x.pending > 0) return { text: 'Searching', bad: false };
  if (x.failed > 0) return { text: 'No answer, trying again later', bad: true };
  return { text: 'Nothing on sale for these dates', bad: false };
}

/** How close the stay is to the slopes: its own line on every card. */
function Slope({ d }: { d: Deal }) {
  const m = d.offer.liftM;
  return (
    <div className={`slope ${m === 0 ? 'on' : m === null ? 'unknown' : ''}`}>
      <Icon name="lift" size={18} />
      <span>{liftText(d, d.website)}</span>
    </div>
  );
}

/** How the per-person total is reached: the package or lodging as the site quotes it, what is added, the sum. */
function Calc({ d, rates }: { d: Deal; rates: Record<string, number> }) {
  const lodging = d.isPackage ? undefined : d.parts.find((p) => p.label === 'Lodging');
  const corePrice = d.isPackage ? d.base : lodging?.price ?? 0;
  const extras = d.parts.filter((p) => !p.included && p !== lodging && p.price > 0);
  const q = d.offer.quote;
  return (
    <div className="calc">
      <h3>How the price per person is worked out</h3>
      <div className="calc-row">
        <span className="calc-what">
          <b>{d.isPackage ? `Package: ${includedText(d)}` : 'Lodging'}</b>
          {q && <span>{quoteText(q, rates[q.currency])}</span>}
        </span>
        <span className="calc-sum">{ils(corePrice)}</span>
      </div>
      {extras.length > 0 && (
        <div className="calc-row">
          <span className="calc-what">
            <b>Added on top</b>
            <span>{extras.map((p) => `${p.label.toLowerCase()} ${ils(p.price)}${p.estimate ? ' est.' : ''}`).join(' + ')}</span>
          </span>
          <span className="calc-sum">+{ils(extras.reduce((n, p) => n + p.price, 0))}</span>
        </div>
      )}
      <div className="calc-row total">
        <span className="calc-what"><b>Total per person</b></span>
        <span className="calc-sum">{ils(d.total)}</span>
      </div>
    </div>
  );
}

/** Every separate booking of a deal, each with its own link. Folded away until asked for. */
function Bookings({ d, rates }: { d: Deal; rates: Record<string, number> }) {
  const list = bookingList(d);
  return (
    <details className="book">
      <summary>{bookingsText(d)}</summary>
      <ol className="book-list">
        {list.map((b) => (
          <li key={b.label} className="book-row">
            <span className="book-what">
              <b>{b.label}{b.price > 0 ? ` · ${ils(b.price)}${b.estimate ? ' est.' : ''}` : ''}</b>
              <span>{b.what}</span>
              {b.quote?.total && <span>{quoteText(b.quote, rates[b.quote.currency])}</span>}
            </span>
            {b.url ? (
              <a className="book-link" href={b.url} target="_blank" rel="noopener noreferrer">
                {b.estimate ? `Look on ${b.site}` : `Book on ${b.site}`}<Icon name="out" size={14} />
              </a>
            ) : <span className="book-none">Buy at the resort</span>}
          </li>
        ))}
      </ol>
    </details>
  );
}

export default function Deals() {
  const { id, party, isAdmin, act, busy, error, setError, compare } = useParty();
  const s = party.settings;
  const starts = useMemo(() => candidateStarts(party), [party]);
  const [start, setStart] = useState<string>('all');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<DealSort>('recommended');
  const shared = party.sharedPriceRanges();
  const [budgetOnly, setBudgetOnly] = useState(shared.length > 0);
  const { view, error: dealsError, reload } = useDeals(true);
  const all = view?.deals ?? [];
  const jobs = view?.jobs;
  const failing = view?.sources.filter((x) => x.failed > 0 && !x.pausedUntil) ?? [];
  const waiting = view?.sources.filter((x) => x.deferred > 0 || x.pausedUntil) ?? [];
  const shown = sortDeals(all.filter((d) =>
    (start === 'all' || d.start === start) &&
    (filter === 'all' || (filter === 'ski-in' ? isSkiIn(d) : d.kind === filter)) &&
    (!budgetOnly || inRanges(d.total, shared))), sort);
  const span2 = sharedSpan(shared);
  const nCmp = compare.length;
  const withOffers = view?.sources.filter((x) => x.offers > 0).length ?? 0;

  return (
    <main className="page deals">
      <div className="stack deals-intro" style={{ gap: 14 }}>
        <div className="stack-4">
          <div className="eyebrow">Deals for {s.title}</div>
          <h1>{shown.length} {shown.length === 1 ? 'option' : 'options'}{budgetOnly ? ' in your budget' : ''}</h1>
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
        <div className="wrap" style={{ alignItems: 'center', gap: '10px 18px' }}>
          <label className="sort">Sort by
            <select value={sort} onChange={(e) => setSort(e.target.value as DealSort)}>
              {SORTS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </label>
          {shared.length > 0 && (
            <label className="row" style={{ fontSize: 14, gap: 8 }}>
              <input type="checkbox" checked={budgetOnly} onChange={() => setBudgetOnly(!budgetOnly)} style={{ width: 20, height: 20 }} />
              Only deals in the shared budget
            </label>
          )}
        </div>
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
        {view && (
          <details className="sites">
            <summary>{view.sources.length} sites searched, {withOffers} with offers</summary>
            <ul>
              {view.sources.map((x) => {
                const st = siteStatus(x);
                return <li key={x.id} className={st.bad ? 'bad' : undefined}><span>{x.name}</span><span>{st.text}</span></li>;
              })}
            </ul>
          </details>
        )}
        {error && <div className="error" role="alert">{error}</div>}
        {view && shown.length === 0 && (
          <p className="help">{all.length === 0
            ? (jobs && jobs.pending > 0 ? 'No deals yet. They appear here as each site answers.' : 'No site has a trip on sale for these dates and destinations.')
            : `Nothing matches. Try another filter${budgetOnly ? ' or show deals outside the budget' : ''}.`}</p>
        )}
      </div>

      <div className="deal-grid">
        {shown.map((d, i) => {
          const inCompare = compare.includes(d.id);
          const inVote = party.options.has(d.id);
          return (
            <article key={d.id} className="card deal" style={{ '--i': Math.min(i, 8) } as CSSProperties}>
              <div className="wrap" style={{ gap: 6, alignItems: 'center' }}>
                <span className={`tag ${d.isPackage ? 'pkg' : 'self'}`}>{d.isPackage ? 'Package' : 'Self-assembled'}</span>
                {d.badges.map((b) => <span key={b} className="tag badge">{b}</span>)}
                {inVote && <span className="tag ok">In the vote</span>}
              </div>
              <div className="deal-head">
                <div className="stack-4" style={{ gap: 3, minWidth: 0 }}>
                  <h2>{d.name}</h2>
                  <span className="deal-where">{d.resort.name}, {d.resort.country} · {span(d.start, d.end)}</span>
                  <span className="deal-stay">{d.offer.lodging}</span>
                </div>
                <div className="deal-price">
                  <div className="price-big">{ils(d.total)}</div>
                  <div className="price-sub">per person, all in</div>
                </div>
              </div>
              <Slope d={d} />
              <div className="parts">
                {d.parts.map((p) => {
                  const airline = airlineOf(p);
                  return (
                    <div key={p.label} className={`part ${p.included ? 'in' : d.isPackage ? 'add' : ''}`} title={p.title}>
                      <span className="k"><Icon name={PART_ICON[p.label]} size={13} />{p.label}</span>
                      <span className="v">{p.included ? 'Included' : `${d.isPackage ? '+' : ''}${ils(p.price)}${p.estimate ? ' est.' : ''}`}</span>
                      {!p.included && airline && <span className="src air">{airline}</span>}
                      {!p.included && <span className="src">{airline ? `on ${p.source}` : p.source}</span>}
                    </div>
                  );
                })}
              </div>
              <Calc d={d} rates={view?.rates.perUnit ?? {}} />
              <Bookings d={d} rates={view?.rates.perUnit ?? {}} />
              <div className="facts">
                <span>{d.offer.cancelText}</span>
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
      </div>

      <p className="small muted">
        Every price is the full trip per person, for {view?.people ?? 2} sharing: flight, lodging, transfer, lift pass, gear and food.
        The transfer is a private vehicle shared by the group of {view?.group ?? 2}.
        Prices come live from each site and are converted to shekels{view ? ` at the rates of ${long(view.rates.date)}` : ''}. Anything a package leaves out is added from another site; “est.” marks a rule-of-thumb figure where no site gave a price.
      </p>

      <div className="dock">
        <div className="dock-inner">
          <span>{nCmp} of 3 picked to compare</span>
          <Link viewTransition className="btn" to={`/p/${id}/compare`}>Compare</Link>
        </div>
      </div>
    </main>
  );
}
