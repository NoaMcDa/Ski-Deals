import type { Deal } from './deals';
import { notBooked, orderSteps } from './booking';
import { ils } from './format';

/** The links to order a deal: the package in one booking, or each part of a self-assembled trip. */
export function OrderPanel({ deal, people }: { deal: Deal; people: number }) {
  const steps = orderSteps(deal, people);
  const food = notBooked(deal);
  return (
    <div className="order" aria-label={`Order ${deal.name}`}>
      <p className="small muted">
        {deal.isPackage
          ? steps.length > 1 ? 'Order the package, then the parts it leaves out.' : 'One booking covers the whole trip.'
          : `Book each part on its own, ${steps.length} bookings in all.`}
        {' '}Each link opens the supplier’s site, where you check the price and pay. Prices here are per person.
      </p>
      {steps.map((s, i) => (
        <div key={s.key} className="order-step">
          <span className="order-n">{i + 1}</span>
          <span className="stack-4" style={{ gap: 2, flex: 1, minWidth: 0 }}>
            <span style={{ fontWeight: 600 }}>{s.label}</span>
            <span className="small muted">{s.covers} · {ils(s.price)}{deal.isPackage && s.key === 'package' ? '' : ' est.'}</span>
          </span>
          <a className={`btn sm ${i === 0 && deal.isPackage ? 'primary' : ''}`} href={s.url} target="_blank" rel="noopener noreferrer">
            {s.site} <span aria-hidden="true">↗</span><span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
      ))}
      {food && <p className="small muted">{food}</p>}
    </div>
  );
}
