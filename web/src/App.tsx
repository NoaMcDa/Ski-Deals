import { Navigate, NavLink, Route, Routes, useParams, Link } from 'react-router-dom';
import { partyFrom, setViewer, useAppState } from './app/store';
import Home from './pages/Home';
import PartyForm from './pages/PartyForm';
import Manage from './pages/Manage';
import MemberPage from './pages/Member';
import Join from './pages/Join';
import VotePage from './pages/Vote';
import Deals from './pages/Deals';
import Compare from './pages/Compare';

function TopBar() {
  const { id } = useParams();
  const state = useAppState();
  const stored = id ? state.parties[id] : undefined;
  const party = stored ? partyFrom(stored) : null;
  const viewer = id ? state.viewer[id] : undefined;
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link to="/" className="brand">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 20l6-11 4 6 3-4 5 9z" /><path d="M8 11l1.5 2 1.5-1.5" /></svg>
          Ski Deals
        </Link>
        {party && id && (
          <>
            <nav aria-label="Party">
              <NavLink end to={`/p/${id}`}>Overview</NavLink>
              <NavLink to={`/p/${id}/me`}>My dates and budget</NavLink>
              <NavLink to={`/p/${id}/vote`}>Vote</NavLink>
              <NavLink to={`/p/${id}/deals`}>Deals</NavLink>
            </nav>
            <label className="viewer">
              Viewing as
              <select value={viewer ?? ''} onChange={(e) => setViewer(id, e.target.value)}>
                {[...party.members.values()].map((m) => (
                  <option key={m.id} value={m.id}>{m.name}{m.id === party.adminId ? ' (admin)' : ''}</option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
    </header>
  );
}

function PartyRoute({ children }: { children: React.ReactNode }) {
  const { id } = useParams();
  const state = useAppState();
  if (!id || !state.parties[id]) {
    return (
      <main className="page">
        <h1>Party not found</h1>
        <p className="help">This Party isn't saved in this browser. Parties live in this browser only for now.</p>
        <Link className="btn primary" to="/">Go to your Parties</Link>
      </main>
    );
  }
  return <>{children}</>;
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
      <Route path="join" element={<Join />} />
      <Route path="vote" element={<VotePage />} />
      <Route path="deals" element={<Deals />} />
      <Route path="compare" element={<Compare />} />
    </Routes>
  );
}
