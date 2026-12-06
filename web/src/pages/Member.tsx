import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { rangeLabel, withLowerRanges, type DateMode, type IsoDate } from '../lib';
import type { PartySummary } from '../server/api';
import { dayOfMonth, long, monthKey, monthTitle, runsText, short, span, weekdayMon0 } from '../app/format';
import { useParty } from '../app/useParty';
import { Check } from '../app/ResortArt';
import { press } from '../app/Motion';

type InviteInfo = Omit<PartySummary, 'adminName'>;

export function PartyInvite({ info: s, admin }: { info: InviteInfo; admin: string }) {
  const countries = s.destinationCountries.length ? s.destinationCountries.join(', ') : 'Anywhere in Europe';
  return (
    <div className="card dark" style={{ gap: 6 }}>
      <div className="eyebrow">Party invite · admin: {admin}</div>
      <h1 style={{ fontSize: 24 }}>{s.title}</h1>
      {s.description && <p style={{ fontSize: 14, lineHeight: 1.45, color: 'var(--on-night-soft)' }}>{s.description}</p>}
      <div className="wrap" style={{ marginTop: 6 }}>
        <span className="pill">Flying from {s.departureAirport === 'TLV' ? 'Tel Aviv' : s.departureAirport}</span>
        <span className="pill">{countries}</span>
        <span className="pill">{s.tripNights} nights</span>
        <span className="pill">{span(s.windowStart, s.windowEnd)} {s.windowEnd.slice(0, 4)}</span>
      </div>
    </div>
  );
}

/** Days of the window grouped by month, padded so each week starts on Monday. */
export function monthsOf(days: IsoDate[]): { key: string; title: string; cells: (IsoDate | null)[] }[] {
  const out: { key: string; title: string; cells: (IsoDate | null)[] }[] = [];
  for (const d of days) {
    let m = out[out.length - 1];
    if (!m || m.key !== monthKey(d)) {
      m = { key: monthKey(d), title: monthTitle(d), cells: Array(weekdayMon0(d)).fill(null) };
      out.push(m);
    }
    m.cells.push(d);
  }
  return out;
}

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * The calendar and the budget picks of the member using this browser, with a Save button.
 * On its own page it is two cards; `bare` drops the cards so it can sit inside another section.
 */
export function ConstraintsEditor({ bare = false, onSaved, onCancel }: { bare?: boolean; onSaved?: () => void; onCancel?: () => void }) {
  const { party, me, act, busy, error } = useParty();
  const window = useMemo(() => party.windowDays(), [party]);
  const [mode, setMode] = useState<DateMode>(me.dateMode ?? 'whitelist');
  // Start from what the member saved; a new member starts with every day available.
  const [marked, setMarked] = useState<Set<IsoDate>>(() =>
    me.dateMode ? new Set(me.markedDates) : new Set(window));
  const [picks, setPicks] = useState<Set<number>>(() => new Set(me.priceRangePicks));
  const admin = party.members.get(party.adminId)?.name ?? '';
  const ranges = party.settings.priceRanges;

  const isAvail = (d: IsoDate) => (mode === 'whitelist' ? marked.has(d) : !marked.has(d));
  const available = window.filter(isAvail);

  function switchMode(next: DateMode) {
    if (next === mode) return;
    // Keep the same days available: the marks flip between "can go" and "can't go".
    setMarked(new Set(window.filter((d) => !marked.has(d))));
    setMode(next);
  }

  function toggleDay(d: IsoDate) {
    const next = new Set(marked);
    if (next.has(d)) next.delete(d);
    else next.add(d);
    setMarked(next);
  }

  /**
   * Tapping a range makes it the most you would pay, with every lower range included.
   * Tapping the dearest picked range takes it off again, so the next one down becomes the top.
   */
  function togglePick(i: number) {
    const top = [...picks].reduce((a, b) => ((ranges[b]?.maxIls ?? 0) > (ranges[a]?.maxIls ?? 0) ? b : a), [...picks][0] ?? -1);
    const next = new Set(picks);
    if (i === top) next.delete(i);
    else next.add(i);
    setPicks(withLowerRanges(ranges, i === top ? next : [i]));
  }

  const pickList = [...picks].sort((a, b) => a - b);
  let budgetLabel = 'Pick at least one';
  if (pickList.length) {
    const contiguous = pickList.every((p, k) => k === 0 || p === (pickList[k - 1] ?? -2) + 1);
    const lo = ranges[pickList[0]!];
    const hi = ranges[pickList[pickList.length - 1]!];
    budgetLabel = contiguous && lo && hi ? rangeLabel({ minIls: lo.minIls, maxIls: hi.maxIls }) : `${pickList.length} ranges`;
  }

  async function save() {
    const ok = await act({ type: 'setConstraints', mode, dates: [...marked], picks: [...picks] });
    if (ok) onSaved?.();
  }

  const part = bare ? 'editor-part' : 'card';
  return (
    <>
      <section className={part} aria-labelledby="when">
        <h2 id="when">When can you go?</h2>
        <div className="segmented" role="radiogroup" aria-label="How to mark days">
          <button type="button" role="radio" aria-checked={mode === 'whitelist'} onClick={() => switchMode('whitelist')}>Days I can go</button>
          <button type="button" role="radio" aria-checked={mode === 'blacklist'} onClick={() => switchMode('blacklist')}>Days I can’t go</button>
        </div>
        <p className="help">
          {mode === 'whitelist'
            ? 'Available list: mark only the days you can go. Every other day counts as unavailable.'
            : 'Unavailable list: mark only the days you can’t go. Every other day in the window counts as available.'}
        </p>
        {monthsOf(window).map((m, mi) => (
          <div key={m.key} className="stack">
            <div className="between">
              <div style={{ fontSize: 15, fontWeight: 600 }}>{m.title}</div>
              {mi === 0 && <div className="small good" style={{ fontWeight: 600, fontSize: 13 }}>{available.length} of {window.length} days available</div>}
            </div>
            <div className="weekdays">{WEEKDAYS.map((w) => <span key={w}>{w}</span>)}</div>
            <div className="cal">
              {m.cells.map((d, i) => d === null ? <span key={`pad-${i}`} /> : (
                <button key={d} type="button"
                  className={`day ${mode === 'whitelist' ? 'white' : 'black'} ${isAvail(d) ? 'avail' : ''}`}
                  aria-pressed={marked.has(d)}
                  aria-label={`${long(d)}, ${isAvail(d) ? 'available' : 'not available'}`}
                  onClick={(e) => { press(e); toggleDay(d); }}>{dayOfMonth(d)}</button>
              ))}
            </div>
          </div>
        ))}
        <div className="legend">
          <span><span className="swatch" style={{ background: mode === 'whitelist' ? 'var(--ok)' : 'var(--ok-soft)' }} />Counts as available</span>
          <span><span className="swatch" style={{ border: '1px solid var(--field-strong)', background: 'var(--surface)', width: 12, height: 12 }} />Not available</span>
          <span>Tap a day to switch it</span>
        </div>
        {available.length > 0 && <p className="small muted">You can go: {runsText(available)}</p>}
      </section>

      <section className={part} aria-labelledby="spend">
        <h2 id="spend">What can you spend per person?</h2>
        <p className="help">{admin} set these ranges for the full trip. Tap the most you would pay. Every lower range is included with it.</p>
        <div className="stack">
          {ranges.map((r, i) => {
            const on = picks.has(i);
            return (
              <button key={i} type="button" className={`pick ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => togglePick(i)}>
                <span className="box"><Check size={14} color="#fff" /></span>
                <span className="num" style={{ flex: 1, fontSize: 17, fontWeight: 600 }}>{rangeLabel(r)}</span>
                <span className="small muted">{on ? 'Works for me' : ''}</span>
              </button>
            );
          })}
        </div>
        <div className="between" style={{ paddingTop: 4, borderTop: '1px solid var(--line-soft)' }}>
          <span className="help">Your budget</span>
          <span className="num" style={{ fontSize: 18, fontWeight: 700 }}>{budgetLabel}</span>
        </div>
        <p className="small muted">Only the admin sees your picks. The group sees only the shared budget.</p>
      </section>

      {error && <div className="error" role="alert">{error}</div>}
      <div className="row">
        {onCancel && <button type="button" className="btn ghost big" style={{ width: 'auto', flex: 'none' }} onClick={onCancel} disabled={busy}>Cancel</button>}
        <button type="button" className="btn primary big" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save my dates and budget'}</button>
      </div>
    </>
  );
}

export default function MemberPage() {
  const { id, party, me } = useParty();
  const navigate = useNavigate();
  const admin = party.members.get(party.adminId)?.name ?? '';
  return (
    <main className="page">
      <PartyInvite info={party.settings} admin={admin} />
      <div className="eyebrow">Filling in as <b>{me.name}</b>.</div>
      <ConstraintsEditor onSaved={() => navigate(party.votingOpen ? `/p/${id}/vote` : `/p/${id}`, { viewTransition: true })} />
      <p className="small muted">Window: {short(party.settings.windowStart)} to {long(party.settings.windowEnd)}, {party.settings.tripNights}-night trip.</p>
    </main>
  );
}
