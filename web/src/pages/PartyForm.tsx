import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { addDays, daysBetween, hasExactDates, isIsoDate, PartyError, PREFERRED_COUNTRIES, priceRange, rangeLabel, validateSettings, type PartySettings, type PriceRange } from '../lib';
import { act, ApiError, createParty, partyOf, useAppState } from '../app/store';
import { AIRPORTS, COUNTRIES, SUPPLIER_DESCRIPTIONS, suppliersFor } from '../app/supplierInfo';
import { Check, Cross } from '../app/ResortArt';

const NIGHTS = [4, 5, 6, 7, 8, 10];

/** A real date in a sensible year. While a year is being typed, the browser reports dates such as 0202-02-01. */
const isTripDate = (d: string) => isIsoDate(d) && d >= '2020' && d < '2100';

/** What a new Party starts with. */
export function newPartySettings(): PartySettings {
  const all = suppliersFor('TLV').map((s) => s.id);
  return {
    title: '',
    description: '',
    windowStart: '2027-02-01',
    windowEnd: '2027-04-30',
    tripNights: 7,
    departureAirport: 'TLV',
    priceRanges: [priceRange(4000, 6000), priceRange(6000, 8000), priceRange(8000, 10000), priceRange(10000, 12000)],
    packageSuppliers: all,
    includeSelfAssembled: true,
    destinationCountries: [...PREFERRED_COUNTRIES],
    skiInSkiOut: true,
  };
}

export default function PartyForm() {
  const { id } = useParams();
  const state = useAppState();
  const navigate = useNavigate();
  const view = id ? state.views[id] : undefined;
  const editing = view ? partyOf(view) : null;
  const [s, setS] = useState<PartySettings>(() =>
    editing ? { ...structuredClone(editing.settings), skiInSkiOut: editing.settings.skiInSkiOut ?? true } : newPartySettings());
  // Exact dates are a window the trip fills completely, so the Party keeps one shape for both.
  const [exact, setExact] = useState(() => !!editing && hasExactDates(editing.settings));
  // The window and length from before "Exact dates" was picked, to put back if the admin changes their mind.
  const [flexible, setFlexible] = useState<Pick<PartySettings, 'windowStart' | 'windowEnd' | 'tripNights'> | null>(null);
  const [adminName, setAdminName] = useState('');
  const [newMin, setNewMin] = useState('');
  const [newMax, setNewMax] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (view && !view.isAdmin) {
    return (
      <main className="page">
        <h1>Only the admin can edit this Party</h1>
        <p className="help">Ask {view.summary.adminName} if something needs to change.</p>
        <Link viewTransition className="btn" to={`/p/${id}`}>Back to the Party</Link>
      </main>
    );
  }

  const set = (patch: Partial<PartySettings>) => setS((x) => ({ ...x, ...patch }));
  const available = suppliersFor(s.departureAirport);
  const on = available.filter((x) => s.packageSuppliers.includes(x.id));
  const allOn = on.length === available.length;
  const toggleSupplier = (sid: string) =>
    set({ packageSuppliers: s.packageSuppliers.includes(sid) ? s.packageSuppliers.filter((x) => x !== sid) : [...s.packageSuppliers, sid] });
  const toggleCountry = (c: string) =>
    set({ destinationCountries: s.destinationCountries.includes(c) ? s.destinationCountries.filter((x) => x !== c) : [...s.destinationCountries, c] });

  /** Sets the start or end date. With exact dates the number of nights follows from them. */
  function setWindow(patch: Partial<Pick<PartySettings, 'windowStart' | 'windowEnd'>>, asExact = exact) {
    const next = { windowStart: s.windowStart, windowEnd: s.windowEnd, ...patch };
    if (asExact && isTripDate(next.windowStart) && isTripDate(next.windowEnd)) {
      // A start moved past the end carries the end with it.
      if (patch.windowStart && next.windowEnd <= next.windowStart) next.windowEnd = addDays(next.windowStart, s.tripNights);
      // An end before the start is not a length: keep the last real one until the dates make sense again.
      const nights = daysBetween(next.windowStart, next.windowEnd);
      set({ ...next, tripNights: nights > 0 ? nights : s.tripNights });
    } else set(next);
  }

  function pickExact(on: boolean) {
    if (on === exact) return;
    setExact(on);
    if (on) {
      setFlexible({ windowStart: s.windowStart, windowEnd: s.windowEnd, tripNights: s.tripNights });
      // Coming from a window, start from one trip of the length picked so far.
      if (isTripDate(s.windowStart)) setWindow({ windowEnd: addDays(s.windowStart, s.tripNights) }, true);
    } else if (flexible) set(flexible);
  }

  function addRange() {
    const lo = Number(newMin.replace(/[^\d]/g, ''));
    const hi = Number(newMax.replace(/[^\d]/g, ''));
    try {
      if (!newMin || !newMax) throw new PartyError('Fill in both ends of the range');
      const r = priceRange(lo, hi);
      if (s.priceRanges.some((x) => x.minIls === r.minIls && x.maxIls === r.maxIls)) throw new PartyError('That range is already there');
      set({ priceRanges: [...s.priceRanges, r].sort((a, b) => a.minIls - b.minIls || a.maxIls - b.maxIls) });
      setNewMin(String(hi));
      setNewMax(String(hi + (hi - lo || 2000)));
      setError(null);
    } catch (e) {
      if (e instanceof PartyError) setError(e.message);
      else throw e;
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (!editing && !adminName.trim()) throw new PartyError('Add your name so members know who the admin is');
      if (exact && !exactOk) throw new PartyError('The trip has to end after it starts');
      const clean = validateSettings(s);
      if (editing && id) {
        await act(id, { type: 'updateSettings', settings: clean });
        navigate(`/p/${id}`, { viewTransition: true });
      } else {
        const newId = await createParty(adminName.trim(), clean);
        navigate(`/p/${newId}?created=1`, { viewTransition: true });
      }
    } catch (err) {
      if (err instanceof PartyError || err instanceof ApiError) {
        setError(err.message);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else throw err;
    } finally {
      setBusy(false);
    }
  }

  const exactOk = isTripDate(s.windowStart) && isTripDate(s.windowEnd) && s.windowEnd > s.windowStart;
  const ap = AIRPORTS.find((a) => a.code === s.departureAirport) ?? AIRPORTS[0];
  const supplierRow = (x: (typeof available)[number]) => (
    <label key={x.id} className="check-row">
      <input type="checkbox" checked={s.packageSuppliers.includes(x.id)} onChange={() => toggleSupplier(x.id)} />
      <span className="stack-4" style={{ flex: 1 }}>
        <span style={{ fontSize: 15, fontWeight: 600 }}>{x.name}</span>
        <span className="help">{SUPPLIER_DESCRIPTIONS[x.id]}</span>
      </span>
    </label>
  );

  return (
    <main className="page">
      <form onSubmit={save} className="stack" style={{ gap: 22 }}>
        <div className="stack-4">
          <div className="eyebrow">Ski trip · you are the admin</div>
          <h1>{editing ? 'Edit Party' : 'Create a Party'}</h1>
          <p className="help">Members see the title and description before they fill anything in.</p>
        </div>
        {error && <div className="error" role="alert">{error}</div>}

        {!editing && (
          <label className="field">Your name
            <input className="input" value={adminName} onChange={(e) => setAdminName(e.target.value)} placeholder="Michal" autoComplete="given-name" />
          </label>
        )}

        <label className="field">Title
          <input className="input" value={s.title} onChange={(e) => set({ title: e.target.value })} placeholder="Ski week in the Alps" />
        </label>

        <label className="field">Short description
          <textarea className="input" rows={3} value={s.description} onChange={(e) => set({ description: e.target.value })}
            placeholder="A ski week between February and April: shared apartment, mixed levels, flying together from Tel Aviv." />
        </label>

        <div className="stack">
          <div className="label" id="when">Trip dates</div>
          <div className="segmented" role="radiogroup" aria-labelledby="when">
            <button type="button" role="radio" aria-checked={!exact} onClick={() => pickExact(false)}>Flexible</button>
            <button type="button" role="radio" aria-checked={exact} onClick={() => pickExact(true)}>Exact dates</button>
          </div>
          <div className="grid2">
            <label className="field sub">{exact ? 'Start date' : 'Earliest start'}
              <input className="input" type="date" value={s.windowStart} onChange={(e) => setWindow({ windowStart: e.target.value })} />
            </label>
            <label className="field sub">{exact ? 'End date' : 'Latest end'}
              <input className="input" type="date" value={s.windowEnd} min={s.windowStart} onChange={(e) => setWindow({ windowEnd: e.target.value })} />
            </label>
          </div>
          <p className="small muted">{exact
            ? exactOk ? `${s.tripNights} ${s.tripNights === 1 ? 'night' : 'nights'}. Deals are searched for these dates only.` : 'The trip has to end after it starts.'
            : 'Members mark the days they can go inside these dates.'}</p>
        </div>

        {!exact && <div className="stack">
          <div className="label" id="len">Usual trip length</div>
          <div className="wrap" role="group" aria-labelledby="len">
            {(NIGHTS.includes(s.tripNights) ? NIGHTS : [...NIGHTS, s.tripNights].filter((n) => n > 0).sort((a, b) => a - b)).map((n) => (
              <button type="button" key={n} className={`chip ${s.tripNights === n ? 'on' : ''}`} aria-pressed={s.tripNights === n} onClick={() => set({ tripNights: n })}>
                {n} nights
              </button>
            ))}
          </div>
          <p className="small muted">Deals are searched for this length first. On the Deals page anyone can pick another start and end date.</p>
        </div>}

        <div className="stack">
          <div className="label" id="where">Where to</div>
          <div className="wrap" role="group" aria-labelledby="where">
            {COUNTRIES.map((c) => {
              const active = s.destinationCountries.includes(c);
              return (
                <button type="button" key={c} className={`chip ${active ? 'on' : ''}`} aria-pressed={active} onClick={() => toggleCountry(c)}>{c}</button>
              );
            })}
          </div>
          <p className="small muted">Resorts in these countries are suggested for the group vote.</p>
        </div>

        <div className="stack">
          <div className="label" id="skiin">Ski-in, ski-out</div>
          <div className="segmented" role="radiogroup" aria-labelledby="skiin">
            <button type="button" role="radio" aria-checked={s.skiInSkiOut !== false} onClick={() => set({ skiInSkiOut: true })}>Yes</button>
            <button type="button" role="radio" aria-checked={s.skiInSkiOut === false} onClick={() => set({ skiInSkiOut: false })}>No preference</button>
          </div>
          <p className="small muted">With Yes, lodging you can ski to and from the door is shown first in the deals.</p>
        </div>

        <div className="stack">
          <div className="label">Flying from</div>
          <div className="card" style={{ flexDirection: 'row', alignItems: 'center', padding: '12px 14px', borderRadius: 12 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 16l20-6-3-2-6 2-6-6-2 1 4 6-5 2-2-2-1 1z" /><path d="M3 20h18" /></svg>
            <span className="stack-4" style={{ flex: 1, gap: 2 }}>
              <span style={{ fontSize: 15, fontWeight: 600 }}>{ap.city}</span>
              <span className="help">{ap.name}</span>
            </span>
            <span className="num muted" style={{ fontWeight: 600 }}>{ap.code}</span>
          </div>
          <p className="small muted">More departure airports later.</p>
        </div>

        <div className="stack">
          <div className="between">
            <div className="label">Package suppliers to search</div>
            <div className="help">{on.length} of {available.length} selected</div>
          </div>
          <div className="card flush">
            <label className="check-row">
              <input type="checkbox" checked={allOn}
                onChange={() => set({ packageSuppliers: allOn ? [] : available.map((x) => x.id) })} />
              <span style={{ fontSize: 15, fontWeight: 600 }}>Select all</span>
            </label>
            <div className="group-head">Israeli packages · flight from Tel Aviv</div>
            {available.filter((x) => x.market === 'israel').map(supplierRow)}
            <div className="group-head">European packages · lodging and lift pass, flight priced separately</div>
            {available.filter((x) => x.market === 'europe').map(supplierRow)}
          </div>
          <label className="card" style={{ flexDirection: 'row', gap: 12, padding: '12px 14px', cursor: 'pointer' }}>
            <input type="checkbox" style={{ width: 20, height: 20, accentColor: 'var(--primary)', margin: '2px 0 0', flex: 'none' }}
              checked={s.includeSelfAssembled} onChange={() => set({ includeSelfAssembled: !s.includeSelfAssembled })} />
            <span className="stack-4" style={{ flex: 1 }}>
              <span className="row" style={{ gap: 8, fontSize: 15, fontWeight: 600 }}>Also build trips myself <span className="tag self">Self-assembled</span></span>
              <span className="help">Flights from Google Flights, Skyscanner or Kayak, lodging from Booking.com, Airbnb or Vrbo, plus transfers, gear and lessons from sites like Alps2Alps, Skiset and ESF. Priced as one trip.</span>
            </span>
          </label>
        </div>

        <div className="stack">
          <div className="label">Budget ranges per person</div>
          <p className="help">Members pick the ranges that work for them. Full trip price, in shekels.</p>
          <div className="card flush">
            {s.priceRanges.map((r: PriceRange, i) => (
              <div key={`${r.minIls}-${r.maxIls}`} className="range-row">
                <span className="num">{rangeLabel(r)}</span>
                <button type="button" className="icon-btn" aria-label={`Remove range ${rangeLabel(r)}`}
                  onClick={() => set({ priceRanges: s.priceRanges.filter((_, j) => j !== i) })}><Cross /></button>
              </div>
            ))}
            <div className="range-add">
              <label className="field sub">From ₪
                <input className="input sm" inputMode="numeric" value={newMin} onChange={(e) => setNewMin(e.target.value)} placeholder="12,000" />
              </label>
              <label className="field sub">To ₪
                <input className="input sm" inputMode="numeric" value={newMax} onChange={(e) => setNewMax(e.target.value)} placeholder="14,000" />
              </label>
              <button type="button" className="btn" onClick={addRange}>Add</button>
            </div>
          </div>
        </div>

        <div className="stack">
          <div className="label">What each member fills in</div>
          <div className="card flush">
            <div className="check-ok"><Check size={18} color="var(--ok)" />Days they can go, as an available list or an unavailable list</div>
            <div className="check-ok"><Check size={18} color="var(--ok)" />Which of your budget ranges work for them</div>
          </div>
        </div>

        <button type="submit" className="btn primary big" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Save and get invite link'}</button>
        {editing && <Link viewTransition className="btn ghost" to={`/p/${id}`}>Cancel</Link>}
      </form>
    </main>
  );
}
