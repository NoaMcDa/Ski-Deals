import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { addDays, daysBetween, hasExactDates, isComplete, isIsoDate, type Party, type TripDates } from '../lib';
import { ils, long, short, span, weekdayMon0 } from '../app/format';
import { sharedSpan } from '../app/fit';
import {
  airlineOf, bookingList, bookingsText, candidateStarts, dealFileName, dealMarkdown, groupStays, includedText, isSkiIn, liftText, MAX_STARTS, optionOf, quoteText, sortDeals,
  type Deal, type DealSort, type DealsView, type PartLabel, type Stay,
} from '../app/deals';
import { Icon, type IconName } from '../app/ResortArt';
import { LiftLoader, SkiProgress, useArrivals } from '../app/Motion';
import { setTrip, setWho, toggleCompare, useAppState } from '../app/store';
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
  if (x.offers > 0) return { text: `${x.offers} ${x.offers === 1 ? 'offer' : 'offers'}${x.failed ? `, ${x.failed} ${x.failed === 1 ? 'search' : 'searches'} failed` : ''}`, bad: false };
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
      {extras.filter((p) => p.basis).map((p) => (
        <div key={p.label} className="calc-row">
          <span className="calc-what"><b>{p.label} estimate</b><span>{p.basis}</span></span>
        </div>
      ))}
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
            <span className="book-head">
              <b>{b.label}</b>
              {b.price > 0 && <span className="book-price">{ils(b.price)}{b.estimate && <small> est.</small>}</span>}
            </span>
            <span className="book-what">
              <span>{b.what}</span>
              {b.quote?.total && <span>{quoteText(b.quote, rates[b.quote.currency])}</span>}
            </span>
            {b.url ? (
              <a className="book-link" href={b.url} target="_blank" rel="noopener noreferrer">
                <span>{b.estimate ? `Look on ${b.site}` : `Book on ${b.site}`}</span><Icon name="out" size={14} />
              </a>
            ) : <span className="book-none">Buy at the resort</span>}
          </li>
        ))}
      </ol>
    </details>
  );
}

/** In the compact card, the long parts sit behind one "Details" fold. */
function Fold({ on, children }: { on: boolean; children: ReactNode }) {
  if (!on) return <>{children}</>;
  return (
    <details className="more">
      <summary><span>Details</span><span className="more-what">price breakdown, booking links, cancellation</span></summary>
      <div className="more-body">{children}</div>
    </details>
  );
}

/**
 * Shown when no start date fits every member who filled in: says so, shows the dates the most
 * members can make and who would miss each, and lets the admin search only those dates.
 */
function NoCommonDate() {
  const { scope: party, isAdmin, act, busy } = useParty();
  const s = party.settings;
  const best = party.bestStartDates();
  if (best.length === 0) return null;
  const on = s.mostPeopleDates === true;
  const total = best[0]!.free.length + best[0]!.busy.length;
  const name = (id: string) => party.members.get(id)?.name ?? id;
  return (
    <div className="notice nodate" role="status">
      <b>No start date fits everyone.</b>
      <span>
        {on
          ? `Deals are shown only for the ${best.length === 1 ? 'date' : `${best.length} dates`} the most people can make: ${best[0]!.free.length} of ${total}.`
          : `Deals are shown for every start date in the window. The most people any date fits is ${best[0]!.free.length} of ${total}.`}
      </span>
      <ul>
        {best.slice(0, 6).map((o) => (
          <li key={o.start}>{WEEKDAY[weekdayMon0(o.start)]} {span(o.start, addDays(o.start, s.tripNights))}: without {o.busy.map(name).join(', ')}</li>
        ))}
        {best.length > 6 && <li>and {best.length - 6} more dates</li>}
      </ul>
      {isAdmin ? (
        <button type="button" className="btn ghost" disabled={busy} onClick={() => act({ type: 'updateSettings', settings: { ...s, mostPeopleDates: !on } })}>
          {on ? 'Show every date in the window again' : 'Show only the dates the most people can make'}
        </button>
      ) : <span className="small">The admin chooses which dates are searched.</span>}
    </div>
  );
}

/**
 * One trip from a start date to an end date, of any length inside the Party's window. Anyone in the
 * Party may pick it; the deals are then searched for exactly those dates, on this browser only.
 * `party` is the Party as it is going, before the dates are narrowed.
 */
function TripPicker({ id, party, trip, onApply }: { id: string; party: Party; trip: TripDates | null; onApply: () => void }) {
  const s = party.settings;
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState<string>(trip?.start ?? '');
  const [end, setEnd] = useState<string>(trip?.end ?? '');
  useEffect(() => { setStart(trip?.start ?? ''); setEnd(trip?.end ?? ''); }, [trip?.start, trip?.end]);

  // Checked by the Party's own rules, as the server does.
  let problem = '';
  try {
    party.checkTripDates({ start, end });
  } catch (e) {
    problem = e instanceof Error ? e.message : String(e);
  }
  const outside = !!problem && isIsoDate(start) && isIsoDate(end) && end > start;
  const members = [...party.members.values()].filter(isComplete);
  const busy = problem ? [] : party.between({ start, end }).startOptions()[0]!.busy.map((m) => party.members.get(m)?.name ?? m);
  const nights = problem ? 0 : daysBetween(start, end);
  const apply = (next: TripDates | null) => {
    setTrip(id, next);
    setOpen(false);
    onApply();
  };
  return (
    <details className="sites more-filters" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span>Pick start and end dates</span>
        {trip && <span className="applied">{span(trip.start, trip.end)}</span>}
      </summary>
      <div className="body">
        <p className="help">Any trip between {short(s.windowStart)} and {long(s.windowEnd)}, as long or short as you like. Only you see this; the Party doesn't change.</p>
        <div className="grid2">
          <label className="field sub">Start date
            <input className="input" type="date" value={start} min={s.windowStart} max={addDays(s.windowEnd, -1)}
              onChange={(e) => {
                const next = e.target.value;
                setStart(next);
                // Moving the start past the end suggests the Party's usual length from there.
                if (isIsoDate(next) && end <= next) {
                  const usual = addDays(next, s.tripNights);
                  setEnd(usual <= s.windowEnd ? usual : s.windowEnd);
                }
              }} />
          </label>
          <label className="field sub">End date
            <input className="input" type="date" value={end} min={isIsoDate(start) ? addDays(start, 1) : s.windowStart} max={s.windowEnd} onChange={(e) => setEnd(e.target.value)} />
          </label>
        </div>
        <div className={`result ${problem || busy.length ? 'none' : ''}`} role="status">
          {outside ? `The dates have to be between ${long(s.windowStart)} and ${long(s.windowEnd)}.` : problem ? `${problem}.` : (
            <>
              <b>{nights} {nights === 1 ? 'night' : 'nights'}.</b>{' '}
              {members.length === 0 ? 'Nobody has filled in their dates yet.'
                : busy.length === 0 ? `All ${members.length} who filled in can go.`
                : `${members.length - busy.length} of ${members.length} can go, without ${busy.join(', ')}.`}
            </>
          )}
        </div>
        <button type="button" className="btn primary" disabled={!!problem || (start === trip?.start && end === trip?.end)} onClick={() => apply({ start, end })}>
          Show deals for these dates
        </button>
        {trip && <button type="button" className="link" onClick={() => apply(null)}>Back to {hasExactDates(s) ? "the Party's dates" : `every ${s.tripNights}-night trip`}</button>}
      </div>
    </details>
  );
}

/**
 * The admin's extra filters, closed until asked for. "Who is going" leaves members out: the deals
 * are then searched for the dates the rest can all make and priced for that many. It applies on
 * this browser only; the Party itself and what the other members see do not change.
 */
function MoreFilters({ id, party, who, onApply }: { id: string; party: Party; who: string[] | null; onApply: () => void }) {
  const members = [...party.members.values()];
  const done = members.filter(isComplete);
  const everyone = done.map((m) => m.id);
  const applied = who ?? everyone;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(applied);
  const appliedTag = applied.join(',');
  useEffect(() => setDraft(appliedTag ? appliedTag.split(',') : []), [appliedTag]);
  // With two people there is nobody to leave out.
  if (done.length < 3) return null;

  const n = draft.length;
  const all = n === done.length;
  const sub = party.only(draft);
  const starts = sub.possibleStartDates();
  const budget = sharedSpan(sub.sharedPriceRanges());
  const whole = party.possibleStartDates().length;
  const toggle = (m: string) => setDraft(everyone.filter((x) => (x === m ? !draft.includes(x) : draft.includes(x))));
  const apply = (ids: string[] | null) => {
    setWho(id, ids && ids.length < done.length ? ids : null);
    setOpen(false);
    onApply();
  };
  return (
    <details className="sites more-filters" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span>More filters</span>
        {who && <span className="applied">{done.filter((m) => who.includes(m.id)).map((m) => m.name).join(', ')}</span>}
      </summary>
      <div className="body">
        <h3>Who is going</h3>
        <p className="help">Tap to leave people out. Deals are then searched for the dates the rest can all make, and priced for that many. Only you see this; the Party doesn't change.</p>
        <div className="wrap" role="group" aria-label="Who is going">
          {done.map((m) => (
            <button key={m.id} type="button" className={`chip sm ${draft.includes(m.id) ? 'on' : ''}`} aria-pressed={draft.includes(m.id)} onClick={() => toggle(m.id)}>{m.name}</button>
          ))}
          {members.filter((m) => !isComplete(m)).map((m) => (
            <button key={m.id} type="button" className="chip sm off" disabled>{m.name} · not filled in</button>
          ))}
        </div>
        {n < 2 ? (
          <div className="result none" role="status">Choose at least 2 people.</div>
        ) : (
          <div className={`result ${starts.length ? '' : 'none'}`} role="status">
            <b>{all ? `Everyone who filled in (${n})` : `${n} of ${done.length} chosen`}: {starts.length === 0
              ? `no start date fits all ${n}`
              : `${starts.length} ${starts.length === 1 ? 'start date fits' : 'start dates fit'} all ${n}`}</b>
            {starts.length > 0 && ` (${starts.length === 1 ? long(starts[0]!) : `${short(starts[0]!)} to ${short(starts[starts.length - 1]!)}`})`}
            {!all && `, instead of ${whole} for all ${done.length}`}.
            {starts.length > MAX_STARTS && ` The first ${MAX_STARTS} are searched, Saturdays first.`}
            <br />{budget ? `Budget they share: ${ils(budget[0])}–${budget[1].toLocaleString('en-US')}.` : 'They share no budget range.'}
          </div>
        )}
        <button type="button" className="btn primary" disabled={n < 2 || draft.join(',') === appliedTag} onClick={() => apply(draft)}>
          {all ? `Show deals for everyone (${n})` : `Show deals for these ${n}`}
        </button>
        {who && <button type="button" className="link" onClick={() => apply(null)}>Back to everyone ({done.length})</button>}
      </div>
    </details>
  );
}

/** One choice in a checkbox filter, with a short text beside its name. */
interface FilterItem { id: string; name: string; text: string }

/** A closed list of checkboxes, any number of them. The "all" row is ticked while no single item is. */
function CheckFilter({ label, all, items, on, onChange }: { label: string; all: string; items: FilterItem[]; on: string[]; onChange: (ids: string[]) => void }) {
  return (
    <details className="sites more-filters">
      <summary>
        <span>{label}</span>
        <span className="applied">{on.length ? items.filter((x) => on.includes(x.id)).map((x) => x.name).join(', ') : `${all} (${items.length})`}</span>
      </summary>
      <div className="check-list" role="group" aria-label={label}>
        <label className="check-row">
          <input type="checkbox" checked={on.length === 0} onChange={() => onChange([])} />
          <span className="name">{all}</span>
        </label>
        {items.map((x) => (
          <label key={x.id} className="check-row">
            <input type="checkbox" checked={on.includes(x.id)} onChange={() => onChange(on.includes(x.id) ? on.filter((y) => y !== x.id) : [...on, x.id])} />
            <span className="name">{x.name}</span>
            <span className="muted">{x.text}</span>
          </label>
        ))}
      </div>
    </details>
  );
}

const dealCount = (n: number) => `${n} ${n === 1 ? 'deal' : 'deals'}`;

/** Stays shown at first, and added by each "Show more". */
const PAGE = 24;

const WEEKDAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** Whether the group fits in the stay, in the site's terms; amber when the site could not be asked. */
function RoomLine({ room, people }: { room: NonNullable<Deal['offer']['room']>; people: number }) {
  return (
    <div className={`fit ${room.checked ? 'ok' : 'unknown'}`}>
      <span className="dot" aria-hidden="true">{room.checked ? '✓' : '?'}</span>
      <span>
        <b>{room.checked ? `Room for all ${people}:` : `Room for ${people} not checked.`}</b> {room.text}
        {!room.checked && ' Ask the site before the vote.'}
      </span>
    </div>
  );
}

const datesLabel = (d: Deal) => `${WEEKDAY[weekdayMon0(d.start)]} ${span(d.start, d.end)}`;

/** One stay: its card shows the chosen date's deal, with the other dates as choices. */
/** How the list is laid out. Read from the address (?layout=compact,buildings) while the options are being compared. */
interface Layout { compact: boolean; buildings: boolean }

/** "flight ₪1,020, transfer ₪1,640" for the parts a deal adds on top of its base. */
const addedText = (d: Deal) => d.parts.filter((p) => !p.included).map((p) => `${p.label.toLowerCase()} ${ils(p.price)}${p.estimate ? ' est.' : ''}`).join(', ');

/** One building from one site: its rooms and boards are choices inside one card. */
function BuildingCard({ stays, arrive, rates, compact }: { stays: Stay[]; arrive: number | null; rates: Record<string, number>; compact: boolean }) {
  const [room, setRoom] = useState(0);
  // Fixed when the card first mounts; cleared once it has risen in, so changing room doesn't replay it.
  const [rise, setRise] = useState(arrive);
  const stay = stays[Math.min(room, stays.length - 1)]!;
  const low = (x: Stay) => Math.min(...x.options.map((d) => d.total));
  const rooms = stays.length > 1 && (
    <div className="dates">
      <h3>{stays.length} rooms or boards in this building</h3>
      <div className="dates-row" role="group" aria-label="Rooms">
        {stays.map((x, i) => (
          <button key={x.key} type="button" className={`date-chip ${x === stay ? 'on' : ''}`} aria-pressed={x === stay} onClick={() => setRoom(i)}>
            <span>{x.best.offer.lodging.replace(`${x.best.offer.title}, `, '') || 'Room'}</span>
            <b>from {ils(low(x))}</b>
          </button>
        ))}
      </div>
    </div>
  );
  return <StayCard key={stay.key} stay={stay} arrive={rise} onArrived={() => setRise(null)} rates={rates} compact={compact} rooms={rooms} />;
}

/** Hands a text file to the browser to save. */
function saveText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function StayCard({ stay, arrive, onArrived, rates, compact = false, rooms }: {
  stay: Stay; arrive: number | null; onArrived: () => void; rates: Record<string, number>; compact?: boolean; rooms?: ReactNode;
}) {
  const { id, party, isAdmin, act, busy, setError, compare } = useParty();
  const view = useAppState().deals[id];
  const [picked, setPicked] = useState<string | null>(null);
  const d = stay.options.find((o) => o.id === picked) ?? stay.best;
  const lowest = Math.min(...stay.options.map((o) => o.total));
  const inCompare = compare.includes(d.id);
  const inVote = optionOf(party, d);
  return (
    <article className={`card deal ${arrive === null ? '' : 'arrive'}`} style={arrive === null ? undefined : { '--i': arrive } as CSSProperties}
      onAnimationEnd={(e) => { if (e.target === e.currentTarget) onArrived(); }}>
      {d.offer.image && (
        <img className="deal-photo" src={d.offer.image} alt={`${d.offer.title}, photo from ${d.website}`} loading="lazy" decoding="async"
          referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
      )}
      <div className="wrap" style={{ gap: 6, alignItems: 'center' }}>
        <span className={`tag ${d.isPackage ? 'pkg' : 'self'}`}>{d.isPackage ? 'Package' : 'Self-assembled'}</span>
        {d.badges.map((b) => <span key={b} className="tag badge">{b}</span>)}
        {inVote && <span className="tag ok">In the vote</span>}
      </div>
      <div className="deal-head">
        <div className="stack-4" style={{ gap: 3, minWidth: 0 }}>
          <h2>{d.name}</h2>
          <span className="deal-where">{d.resort.name}, {d.resort.country} · {datesLabel(d)}</span>
          <span className="deal-stay">{d.offer.lodging}</span>
        </div>
        <div className="deal-price">
          <div className="price-big">{ils(d.total)}</div>
          <div className="price-sub">per person, all in</div>
        </div>
      </div>
      {d.offer.room && <RoomLine room={d.offer.room} people={view?.people ?? 2} />}
      {rooms}
      {stay.options.length > 1 && (
        <div className="dates">
          <h3>{stay.options.length} dates for this stay. Tap one to see its price and flights.</h3>
          <div className="dates-row" role="group" aria-label="Dates for this stay">
            {stay.options.map((o) => (
              <button key={o.id} type="button" className={`date-chip ${o.id === d.id ? 'on' : ''} ${o.total === lowest ? 'low' : ''}`}
                aria-pressed={o.id === d.id} onClick={() => setPicked(o.id)}>
                <span>{datesLabel(o)}</span>
                <b>{ils(o.total)}</b>
              </button>
            ))}
          </div>
        </div>
      )}
      <Slope d={d} />
      {compact && (
        <p className="brief">
          {d.isPackage && <><b>Included:</b> {includedText(d)}. </>}
          <b>{d.isPackage ? 'Added' : 'Parts'}:</b> {addedText(d)}.
        </p>
      )}
      <Fold on={compact}>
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
      <Calc d={d} rates={rates} />
      <Bookings d={d} rates={rates} />
      <div className="facts">
        <span>{d.offer.cancelText}</span>
        {d.offer.note && <span className="muted">{d.offer.note}</span>}
      </div>
      </Fold>
      <button type="button" className="export" onClick={() => view && saveText(dealFileName(d), dealMarkdown(d, view))} disabled={!view}>
        <Icon name="out" size={13} />Export as a file (.md)
      </button>
      <div className="grid2" style={{ gap: 8 }}>
        <button className={`btn ${inCompare ? 'on' : 'ghost'}`} aria-pressed={inCompare}
          onClick={() => { if (!toggleCompare(id, d.id)) setError('You can compare up to 3 deals. Remove one first.'); else setError(null); }}>
          {inCompare ? 'In comparison' : 'Add to comparison'}
        </button>
        {isAdmin ? (
          <button className="btn" disabled={busy} onClick={() => act(inVote ? { type: 'removeOption', optionId: inVote.id } : { type: 'addOption', dealId: d.id })}>
            {inVote ? 'Remove from vote' : 'Add to vote'}
          </button>
        ) : <span />}
      </div>
    </article>
  );
}

export default function Deals() {
  // `party` here is the Party as the deals see it: narrowed to the admin's "who is going" filter and to the picked start and end date, when they are on.
  const { id, party: wholeParty, going, scope: party, who, trip, isAdmin, error, compare } = useParty();
  const s = party.settings;
  const searched = useMemo(() => candidateStarts(party), [party]);
  const [start, setStart] = useState<string>('all');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<DealSort>('recommended');
  const [limit, setLimit] = useState(PAGE);
  // The ticked ski resorts and sites; none ticked means all of them.
  const [pickedResorts, setPickedResorts] = useState<string[]>([]);
  const [pickedSites, setPickedSites] = useState<string[]>([]);
  const layout = useMemo<Layout>(() => {
    const on = new Set((new URLSearchParams(window.location.search).get('layout') ?? '').split(','));
    return { compact: on.has('compact'), buildings: on.has('buildings') };
  }, []);
  const shared = party.sharedPriceRanges();
  const { view, error: dealsError, reload } = useDeals(true);
  // A site may only sell a neighbouring changeover day (a Sunday for a Saturday search), so the menu
  // lists the start days the deals really have as well as the ones that were searched.
  const starts = useMemo(() => [...new Set([...searched, ...(view?.deals ?? []).map((d) => d.start)])].sort(), [searched, view]);
  const all = view?.deals ?? [];
  const jobs = view?.jobs;
  const failing = view?.sources.filter((x) => x.failed > 0 && !x.pausedUntil) ?? [];
  const waiting = view?.sources.filter((x) => x.deferred > 0 || x.pausedUntil) ?? [];
  // One card per stay; its dates are choices inside the card.
  const resorts = useMemo(() => {
    const by = new Map<string, { id: string; name: string; n: number; low: number }>();
    for (const d of all) {
      const r = by.get(d.resort.id) ?? { id: d.resort.id, name: d.resort.name, n: 0, low: Infinity };
      r.n++;
      r.low = Math.min(r.low, d.total);
      by.set(r.id, r);
    }
    return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [all]);
  // The site each deal's stay or package is booked on.
  const sites = useMemo(() => {
    const by = new Map<string, { id: string; name: string; n: number }>();
    for (const d of all) {
      const x = by.get(d.offer.source) ?? { id: d.offer.source, name: view?.sources.find((y) => y.id === d.offer.source)?.name ?? d.offer.source, n: 0 };
      x.n++;
      by.set(x.id, x);
    }
    return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [all, view]);
  // A resort or site picked earlier may have no deals any more (other dates, another group): then it filters nothing.
  const resortsOn = useMemo(() => resorts.filter((r) => pickedResorts.includes(r.id)).map((r) => r.id), [resorts, pickedResorts]);
  const sitesOn = useMemo(() => sites.filter((x) => pickedSites.includes(x.id)).map((x) => x.id), [sites, pickedSites]);
  const { shown, stays, cards } = useMemo(() => {
    const shown = sortDeals(all.filter((d) =>
      (resortsOn.length === 0 || resortsOn.includes(d.resort.id)) &&
      (start === 'all' || d.start === start) &&
      (sitesOn.length === 0 || sitesOn.includes(d.offer.source)) &&
      (filter === 'all' || (filter === 'ski-in' ? isSkiIn(d) : d.kind === filter))), sort);
    const stays = groupStays(shown);
    // One card per stay, or per building with its rooms inside.
    const by = new Map<string, Stay[]>();
    for (const x of stays) {
      const k = layout.buildings ? `${x.best.offer.source}|${x.best.resort.id}|${x.best.offer.title}` : x.key;
      by.set(k, [...(by.get(k) ?? []), x]);
    }
    return { shown, stays, cards: [...by.entries()] };
  }, [all, start, sitesOn, filter, sort, resortsOn, layout]);
  const span2 = sharedSpan(shared);
  const filled = [...wholeParty.members.values()].filter(isComplete).length;
  const hidden = view?.hidden ?? [];
  const nCmp = compare.length;
  const withOffers = view?.sources.filter((x) => x.offers > 0).length ?? 0;
  const rates = view?.rates.perUnit ?? {};
  const more = cards.length - limit;
  const arrival = useArrivals();

  return (
    <main className="page deals">
      <div className="stack deals-intro" style={{ gap: 14 }}>
        <div className="stack-4">
          <div className="eyebrow">Deals for {s.title}</div>
          <h1>{cards.length} {cards.length === 1 ? 'stay' : 'stays'}</h1>
          {view && <p className="help">{shown.length} {shown.length === 1 ? 'deal' : 'deals'} over {starts.length} {starts.length === 1 ? 'start date' : 'start dates'}. Each card is one place to stay; its dates are choices inside the card.{' '}
            {who
              ? <>Stays are searched and priced for the <b>{view.people} people chosen in More filters</b>, of the {filled} who filled in.</>
              : filled >= 2
              ? <>Stays are searched and priced for the <b>{view.people} people who filled in their dates</b>.</>
              : <>Stays are priced for 2 sharing until more members fill in their dates.</>}</p>}
        </div>
        <div className="wrap" style={{ gap: 6 }}>
          {view && <span className="pill light group">Group of {view.people}{who ? ` of ${filled}` : ''}</span>}
          <span className="pill light">{s.tripNights} {s.tripNights === 1 ? 'night' : 'nights'}{trip ? `, ${span(trip.start, trip.end)}` : ''}</span>
          <span className="pill light">From {s.departureAirport === 'TLV' ? 'Tel Aviv' : s.departureAirport}</span>
          <span className="pill light">{s.destinationCountries.length ? s.destinationCountries.join(', ') : 'Anywhere in Europe'}</span>
          {span2 && <span className="pill light">{ils(span2[0])}–{span2[1].toLocaleString('en-US')} per person</span>}
          {s.skiInSkiOut !== false && <span className="pill light">Ski-in, ski-out first</span>}
        </div>

        <div className="wrap" role="group" aria-label="Deal type">
          {([['all', 'All'], ['package', 'Packages'], ['self-assembled', 'Self-assembled'], ['ski-in', 'Ski-in, ski-out']] as const).map(([k, label]) => (
            <button key={k} className={`chip ${filter === k ? 'on' : ''}`} aria-pressed={filter === k} onClick={() => { setFilter(k); setLimit(PAGE); }}>{label}</button>
          ))}
        </div>
        <div className="wrap" style={{ alignItems: 'center', gap: '10px 18px' }}>
          {starts.length > 1 && (
            <label className="sort">Dates
              <select value={start} onChange={(e) => { setStart(e.target.value); setLimit(PAGE); }}>
                <option value="all">All dates ({starts.length} start days)</option>
                {starts.map((d) => <option key={d} value={d}>{WEEKDAY[weekdayMon0(d)]} {span(d, addDays(d, s.tripNights))}</option>)}
              </select>
            </label>
          )}
          <label className="sort">Sort by
            <select value={sort} onChange={(e) => setSort(e.target.value as DealSort)}>
              {SORTS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </label>
        </div>
        {sites.length > 1 && (
          <CheckFilter label="Site" all="All sites" on={sitesOn} onChange={(ids) => { setPickedSites(ids); setLimit(PAGE); }}
            items={sites.map((x) => ({ id: x.id, name: x.name, text: dealCount(x.n) }))} />
        )}
        {resorts.length > 1 && (
          <CheckFilter label="Ski resort" all="All resorts" on={resortsOn} onChange={(ids) => { setPickedResorts(ids); setLimit(PAGE); }}
            items={resorts.map((r) => ({ id: r.id, name: r.name, text: `${dealCount(r.n)} from ${ils(r.low)}` }))} />
        )}
        <TripPicker id={id} party={going} trip={trip} onApply={() => { setStart('all'); setLimit(PAGE); }} />
        {isAdmin && <MoreFilters id={id} party={trip ? wholeParty.between(trip) : wholeParty} who={who} onApply={() => { setStart('all'); setLimit(PAGE); }} />}
        {dealsError && <div className="error" role="alert">{dealsError} <button className="btn ghost" onClick={() => void reload()}>Try again</button></div>}
        {!view && !dealsError && <LiftLoader text="Loading the deals…" />}
        {jobs && jobs.pending > 0 && (
          <div className="search-status" role="status">
            <div className="between"><span>Searching the sites: {jobs.done + jobs.failed} of {jobs.total} searches done</span><span>{all.length} deals so far</span></div>
            <SkiProgress share={(jobs.done + jobs.failed) / Math.max(1, jobs.total)} />
            <span className="small muted">{starts.length > 1 && 'Saturday starts are searched first, then the other days. '}New deals are added to the list every few seconds.</span>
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
        {view && hidden.length > 0 && (
          <details className="sites hidden-stays">
            <summary>{hidden.length} {hidden.length === 1 ? 'stay is' : 'stays are'} hidden: no room for {view.people}</summary>
            <p className="small muted">Listed where a site says why. Sites that only answer with what fits simply leave the rest out.</p>
            <ul>
              {hidden.map((h) => (
                <li key={h.id}>
                  <span className="t">{h.title}</span>
                  <span className="w">{h.resort} · {h.site} · {span(h.start, h.end)}</span>
                  <span className="why">{h.why}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
        {!trip && <NoCommonDate />}
        {error && <div className="error" role="alert">{error}</div>}
        {view && cards.length === 0 && (
          <p className="help">{all.length === 0
            ? (jobs && jobs.pending > 0 ? 'No deals yet. They appear here as each site answers.' : 'No site has a trip on sale for these dates and destinations.')
            : 'Nothing matches. Try another filter.'}</p>
        )}
      </div>

      <div className="deal-grid">
        {cards.slice(0, limit).map(([k, group]) => <BuildingCard key={k} stays={group} arrive={arrival(k)} rates={rates} compact={layout.compact} />)}
      </div>
      {more > 0 && (
        <button type="button" className="btn big" onClick={() => setLimit(limit + PAGE)}>
          Show {Math.min(PAGE, more)} more {more === 1 ? 'stay' : 'stays'} ({more} not shown yet)
        </button>
      )}

      <p className="small muted">
        Every price is the full trip per person, for {view?.people ?? 2} sharing: flight, lodging, transfer, lift pass, gear and food.
        The transfer is a private vehicle shared by the group of {view?.group ?? 2}; where the transfer site gave no price, the estimate is a typical price for that resort's route, explained in the card's price breakdown.
        Prices come live from each site and are converted to shekels{view ? ` at the rates of ${long(view.rates.date)}` : ''}. Anything a package leaves out is added from another site; “est.” marks a rule-of-thumb figure where no site gave a price.
        {trip ? 'Only the dates you picked are searched' : `Every start day the group can do is searched, up to ${MAX_STARTS} of them`}, and every offer a site returns for a resort and date is listed (each site returns its 12 cheapest for a start day).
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
