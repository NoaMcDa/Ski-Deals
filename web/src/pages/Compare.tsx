import { Link } from 'react-router-dom';
import { ils, span, long } from '../app/format';
import { airlineOf, bookingList, bookingsText, includedText, liftText, PARTS, quoteText, type Deal } from '../app/deals';
import { Icon } from '../app/ResortArt';
import { LiftLoader } from '../app/Motion';
import { toggleCompare } from '../app/store';
import { useDeals, useParty } from '../app/useParty';

export default function Compare() {
  const { id, party, compare } = useParty();
  const { view } = useDeals();
  const deals = compare.map((d) => view?.deals.find((x) => x.id === d)).filter((d): d is Deal => !!d);
  const s = party.settings;

  if (!view) return <main className="page"><LiftLoader text="Loading the deals…" /></main>;
  if (deals.length === 0) {
    return (
      <main className="page">
        <h1>Nothing to compare yet</h1>
        <p className="help">Pick up to 3 deals with “Add to comparison”.</p>
        <Link viewTransition className="btn primary" to={`/p/${id}/deals`}>Go to the deals</Link>
      </main>
    );
  }

  const minTotal = Math.min(...deals.map((d) => d.total));
  const minLift = Math.min(...deals.map((d) => d.offer.liftM ?? Infinity));
  const cancel = (d: Deal) => d.offer.cancelDays ?? -1;
  const bestCancel = Math.max(...deals.map(cancel));
  const minBookings = Math.min(...deals.map((d) => d.bookings));
  const best = (cond: boolean) => (cond && deals.length > 1 ? 'best' : undefined);

  return (
    <main className="page wide">
      <div className="between" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <div className="stack-4">
          <div className="eyebrow">{s.title} · from {s.departureAirport === 'TLV' ? 'Tel Aviv' : s.departureAirport} · per person</div>
          <h1>Compare {deals.length} {deals.length === 1 ? 'option' : 'options'}</h1>
        </div>
        <div className="legend" style={{ fontSize: 13 }}>
          <span><span className="swatch" style={{ background: 'var(--ok-soft)', border: '1px solid var(--ok)', width: 12, height: 12 }} />Best in the row</span>
          <span><span className="swatch" style={{ background: 'var(--glow-soft)', width: 12, height: 12 }} />Add-on, not in the package</span>
        </div>
      </div>
      <div className="table-wrap">
        <table className="compare">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only" /></th>
              {deals.map((d) => (
                <th key={d.id} scope="col">
                  <div className="stack" style={{ gap: 6 }}>
                    <span className="wrap" style={{ gap: 6 }}>
                      <span className={`tag ${d.isPackage ? 'pkg' : 'self'}`}>{d.isPackage ? 'Package' : 'Self-assembled'}</span>
                      {d.badges.map((b) => <span key={b} className="tag badge">{b}</span>)}
                    </span>
                    <span className="num" style={{ fontSize: 18, fontWeight: 700 }}>{d.name}</span>
                    <span className="help" style={{ fontWeight: 400 }}>{d.resort.name}, {d.resort.country} · {d.offer.lodging} · {span(d.start, d.end)}</span>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="total">
              <th scope="row" style={{ fontWeight: 600 }}>Total per person</th>
              {deals.map((d) => (
                <td key={d.id} className={best(d.total === minTotal)}><span className="num" style={{ fontSize: 30, fontWeight: 700 }}>{ils(d.total)}</span></td>
              ))}
            </tr>
            <tr>
              <th scope="row" className="muted">Package price</th>
              {deals.map((d) => (
                <td key={d.id} className={d.isPackage ? undefined : 'muted'}>
                  {d.isPackage ? ils(d.base) : 'No package'}
                  {d.isPackage && <span className="sub">For {includedText(d)}</span>}
                  {d.isPackage && d.offer.quote && <span className="sub">{quoteText(d.offer.quote, view.rates.perUnit[d.offer.quote.currency])}</span>}
                </td>
              ))}
            </tr>
            {PARTS.map((label, i) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {deals.map((d) => {
                  const p = d.parts[i]!;
                  if (p.included) return <td key={d.id} className="inc">Included</td>;
                  const airline = airlineOf(p);
                  const from = <span className="sub">{airline ? `${airline}, booked on ${p.source}` : p.source}</span>;
                  if (!d.isPackage) return <td key={d.id}>{ils(p.price)}{from}</td>;
                  return <td key={d.id} className="addon">+{ils(p.price)}{from}</td>;
                })}
              </tr>
            ))}
            <tr className="section"><th scope="row" colSpan={deals.length + 1}>Beyond price</th></tr>
            <tr>
              <th scope="row">Distance to the slopes</th>
              {deals.map((d) => <td key={d.id} className={best(d.offer.liftM !== null && d.offer.liftM === minLift)}>{liftText(d, d.website)}</td>)}
            </tr>
            <tr>
              <th scope="row">Cancellation</th>
              {deals.map((d) => <td key={d.id} className={best(cancel(d) === bestCancel && bestCancel >= 0)}>{d.offer.cancelText}</td>)}
            </tr>
            <tr>
              <th scope="row">Separate bookings</th>
              {deals.map((d) => <td key={d.id} className={best(d.bookings === minBookings)}>{bookingsText(d)}</td>)}
            </tr>
            <tr>
              <th scope="row">Where to book</th>
              {deals.map((d) => (
                <td key={d.id}>
                  <div className="links">
                    {bookingList(d).map((b) => b.url ? (
                      <a key={b.label} className="book-link" href={b.url} target="_blank" rel="noopener noreferrer">
                        {b.label}: {b.estimate ? `look on ${b.site}` : b.site}<Icon name="out" size={14} />
                      </a>
                    ) : <span key={b.label} className="book-none">{b.label}: buy at the resort</span>)}
                  </div>
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">Snow outlook</th>
              {deals.map((d) => <td key={d.id}>{d.resort.snowDetail}</td>)}
            </tr>
            <tr>
              <th scope="row" />
              {deals.map((d) => (
                <td key={d.id}>
                  <button className="btn ghost" onClick={() => toggleCompare(id, d.id)}>Remove</button>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="small muted">Live prices in shekels per person for {view.people} sharing, converted at the rates of {long(view.rates.date)}. “Estimate” means no site gave a price for that part.</p>
      <Link viewTransition className="btn" to={`/p/${id}/deals`} style={{ alignSelf: 'flex-start' }}>Back to the deals</Link>
    </main>
  );
}
