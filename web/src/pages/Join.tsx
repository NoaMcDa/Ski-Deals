import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { PartyView } from '../server/api';
import { ApiError, joinParty, loadParty } from '../app/store';
import { long } from '../app/format';
import { PartyInvite } from './Member';

/** What someone with the invite link sees before the admin lets them in. */
export default function Join({ view, declined }: { view: PartyView; declined: boolean }) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const s = view.summary;

  async function join(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Tell the group your name');
      return;
    }
    setBusy(true);
    try {
      await joinParty(view.id, name.trim());
      setError(null);
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
      else throw err;
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <PartyInvite info={s} admin={s.adminName} />
      {declined && (
        <div className="notice">You’re not in this Party anymore. The admin declined the request or removed you. You can ask again.</div>
      )}
      <form className="card" onSubmit={join}>
        <h2>Ask to join this Party</h2>
        <p className="help">
          {s.adminName} approves each person who joins. Once you’re in, you mark the days you can go between {long(s.windowStart)} and {long(s.windowEnd)}, and the budget ranges that work for you.
        </p>
        {error && <div className="error" role="alert">{error}</div>}
        <label className="field">Your name
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" autoFocus maxLength={40} />
        </label>
        <button className="btn primary big" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Ask to join'}</button>
      </form>
      <p className="small muted">This browser remembers that it’s you. Open the Party on the same device and browser later.</p>
    </main>
  );
}

/** Shown after asking to join, until the admin approves. */
export function Waiting({ view }: { view: PartyView }) {
  const [checking, setChecking] = useState(false);
  const s = view.summary;
  async function check() {
    setChecking(true);
    await loadParty(view.id);
    setChecking(false);
  }
  return (
    <main className="page">
      <PartyInvite info={s} admin={s.adminName} />
      <section className="card">
        <h2>Waiting for {s.adminName}</h2>
        <p className="help">
          You asked to join as <b>{view.me?.name}</b>. {s.adminName} needs to approve you before you can see the Party. This page updates by itself, so you can leave it open or come back later in this browser.
        </p>
        <button className="btn" onClick={check} disabled={checking}>{checking ? 'Checking…' : 'Check now'}</button>
      </section>
      <Link viewTransition className="btn ghost" to="/">Go to your Parties</Link>
    </main>
  );
}
