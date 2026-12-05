import { useEffect } from 'react';
import { Navigate, NavLink, Route, Routes, useParams, Link } from 'react-router-dom';
import { loadParty, useAppState } from './app/store';
import Home from './pages/Home';
import PartyForm from './pages/PartyForm';
import Manage from './pages/Manage';
import MemberPage from './pages/Member';
import Join, { Waiting } from './pages/Join';
import VotePage from './pages/Vote';
import Deals from './pages/Deals';
import Compare from './pages/Compare';

function TopBar() {
  const { id } = useParams();
  const state = useAppState();
  const view = id ? state.views[id] : undefined;
  const inside = !!view?.party && view.me?.status === 'member';
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link to="/" className="brand">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 20l6-11 4 6 3-4 5 9z" /><path d="M8 11l1.5 2 1.5-1.5" /></svg>
          Ski Deals
        </Link>
        {inside && id && (
          <>
            <nav aria-label="Party">
              <NavLink end to={`/p/${id}`}>Overview</NavLink>
              <NavLink to={`/p/${id}/me`}>My dates and budget</NavLink>
              <NavLink to={`/p/${id}/vote`}>Vote</NavLink>
              <NavLink to={`/p/${id}/deals`}>Deals</NavLink>
            </nav>
            <span className="viewer">You: {view!.me!.name}{view!.isAdmin ? ' (admin)' : ''}</span>
          </>
        )}
      </div>
    </header>
  );
}

const REFRESH_MS = 30_000;

/** Loads the Party, keeps it fresh, and lets in only approved members. */
function PartyRoute({ children }: { children: React.ReactNode }) {
  const { id = '' } = useParams();
  const state = useAppState();
  const view = state.views[id];
  const error = state.errors[id];

  useEffect(() => {
    if (!id) return;
    void loadParty(id);
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void loadParty(id); }, REFRESH_MS);
    const onFocus = () => void loadParty(id);
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [id]);

  if (!view && error) {
    return (
      <main className="page">
        <h1>{error.status === 404 ? 'Party not found' : 'Can’t open this Party'}</h1>
        <p className="help">{error.status === 404 ? 'Check that you have the whole invite link. The admin can send it again.' : error.message}</p>
        {error.status !== 404 && <button className="btn" onClick={() => void loadParty(id)}>Try again</button>}
        <Link className="btn primary" to="/">Go to your Parties</Link>
      </main>
    );
  }
  if (!view) {
    return <main className="page"><p className="help" role="status">Loading the Party…</p></main>;
  }
  if (!view.me) return <Join view={view} declined={!!state.keys[id]} />;
  if (view.me.status === 'pending') return <Waiting view={view} />;
  return (
    <>
      {error && <div className="page" style={{ paddingBottom: 0 }}><div className="notice" role="status">Couldn’t refresh: {error.message}</div></div>}
      {children}
    </>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<><TopBar /><Home /></>} />
      <Route path="/new" element={<><TopBar /><PartyForm /></>} />
      <Route path="/p/:id/*" element={<><TopBar /><PartyRoute><PartyRoutes /></PartyRoute></>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function PartyRoutes() {
  return (
    <Routes>
      <Route index element={<Manage />} />
      <Route path="edit" element={<PartyForm />} />
      <Route path="me" element={<MemberPage />} />
      <Route path="join" element={<Navigate to=".." relative="path" replace />} />
      <Route path="vote" element={<VotePage />} />
      <Route path="deals" element={<Deals />} />
      <Route path="compare" element={<Compare />} />
    </Routes>
  );
}
