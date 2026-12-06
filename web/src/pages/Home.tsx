import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, createSample, forgetParty, loadParty, useAppState } from '../app/store';
import { long } from '../app/format';
import { LiftLoader, Snowfall } from '../app/Motion';

export default function Home() {
  const state = useAppState();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = Object.keys(state.keys);

  useEffect(() => {
    ids.forEach((id) => void loadParty(id));
    // Load once per visit to this page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The sample Party is offered only when the app runs on this computer, never on the public site.
  const DEV = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);

  async function trySample() {
    setBusy(true);
    try {
      const id = await createSample();
      navigate(`/p/${id}`, { viewTransition: true });
    } catch (e) {
      if (e instanceof ApiError) setError(e.message);
      else throw e;
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <section className="hero">
        <div className="eyebrow">Plan a ski trip as a group</div>
        <h1>Find the ski week your whole group can do</h1>
        <p>A Party is one trip. The admin sets the dates, destinations and budget ranges, everyone marks when they can go and what they can spend, then the group votes on resorts and deals.</p>
        <span className="hero-sun" aria-hidden="true" />
        <svg className="hero-art" viewBox="0 0 600 120" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 120 L0 78 L70 40 L130 74 L210 18 L290 80 L350 48 L430 86 L500 34 L560 70 L600 52 L600 120 Z" fill="#DCE8EA" opacity=".55" />
          <path d="M210 18 L232 40 L216 44 L198 32 Z M500 34 L520 52 L506 55 L490 44 Z" fill="#FFFFFF" opacity=".9" />
          <path d="M0 120 L0 98 L90 66 L170 100 L260 58 L350 102 L440 72 L530 104 L600 84 L600 120 Z" fill="#F2F5F3" />
        </svg>
        <Snowfall />
      </section>
      <Link viewTransition className="btn primary big" to="/new">Create a Party</Link>
      <h2>Your Parties</h2>
      {error && <div className="error" role="alert">{error}</div>}
      {ids.length === 0 && <p className="help">No Parties in this browser yet. Create one, or open an invite link someone sent you.</p>}
      {ids.map((id) => {
        const v = state.views[id];
        const err = state.errors[id];
        if (!v) {
          return (
            <div key={id} className="card">
              {err ? <p className="help">{err.status === 404 ? 'This Party no longer exists.' : `Can’t load this Party: ${err.message}`}</p> : <LiftLoader text="Loading…" />}
              {err?.status === 404 && <button className="btn ghost" onClick={() => forgetParty(id)}>Remove from this list</button>}
            </div>
          );
        }
        const s = v.summary;
        const p = v.party;
        const status = !v.me ? 'Not a member' : v.me.status === 'pending' ? 'Waiting for approval' : p?.votingOpen ? 'Voting' : 'Collecting dates';
        return (
          <Link viewTransition key={id} to={`/p/${id}`} className="card party-link">
            <div className="between">
              <h2>{s.title}</h2>
              <span className={`tag ${p?.votingOpen ? 'ok' : 'wait'}`}>{status}</span>
            </div>
            {s.description && <p className="help">{s.description}</p>}
            <div className="small muted">
              {long(s.windowStart)} – {long(s.windowEnd)} · {s.tripNights} nights · admin {s.adminName}
              {p ? ` · ${p.members.length} members` : ''}
              {v.isAdmin && v.pending.length ? ` · ${v.pending.length} asking to join` : ''}
            </div>
          </Link>
        );
      })}
      {DEV && <button className="btn ghost" onClick={trySample} disabled={busy}>{busy ? 'Creating…' : 'Try a sample Party (development only)'}</button>}
      <div className="notice">
        Parties are shared through their invite link, with no sign-in. This browser keeps a private key that proves it’s you, so open your Parties on this device. Deals are searched live on the travel sites.
      </div>
    </main>
  );
}
