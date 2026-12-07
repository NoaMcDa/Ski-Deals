import { useEffect } from 'react';
import { Navigate, NavLink, Outlet, useParams, Link, type RouteObject } from 'react-router-dom';
import { loadParty, useAppState } from './app/store';
import { Icon } from './app/ResortArt';
import { LiftLoader } from './app/Motion';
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
        <Link viewTransition to="/" className="brand">
          <span className="brand-mark"><Icon name="mountain" size={18} /></span>
          Ski Deals
        </Link>
        {inside && id && (
          <>
            <nav aria-label="Party">
              <NavLink viewTransition end to={`/p/${id}`}>Overview</NavLink>
              <NavLink viewTransition to={`/p/${id}/me`}>My dates<span className="wide"> and budget</span></NavLink>
              <NavLink viewTransition to={`/p/${id}/vote`}>Vote</NavLink>
              <NavLink viewTransition to={`/p/${id}/deals`}>Deals</NavLink>
              <NavLink viewTransition to={`/p/${id}/group`}>Group{view!.isAdmin && view!.pending.length > 0 && <span className="nav-count" aria-label={`${view!.pending.length} asking to join`}>{view!.pending.length}</span>}</NavLink>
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
        <p className="help">{error.status === 404 ? 'Its admin may have deleted it. Otherwise check that you have the whole invite link; the admin can send it again.' : error.message}</p>
        {error.status !== 404 && <button className="btn" onClick={() => void loadParty(id)}>Try again</button>}
        <Link viewTransition className="btn primary" to="/">Go to your Parties</Link>
      </main>
    );
  }
  if (!view) {
    return <main className="page"><LiftLoader text="Loading the Party…" /></main>;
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

/**
 * The app's pages. They are given to the router as data (not as nested <Routes>), because only
 * then does a link's `viewTransition` reach the router and animate the change of page.
 */
export const routes: RouteObject[] = [
  { path: '/', element: <><TopBar /><Home /></> },
  { path: '/new', element: <><TopBar /><PartyForm /></> },
  {
    path: '/p/:id',
    element: <><TopBar /><PartyRoute><Outlet /></PartyRoute></>,
    children: [
      { index: true, element: <Manage /> },
      { path: 'edit', element: <PartyForm /> },
      { path: 'me', element: <MemberPage /> },
      { path: 'join', element: <Navigate to=".." relative="path" replace /> },
      { path: 'vote', element: <VotePage /> },
      { path: 'deals', element: <Deals /> },
      { path: 'group', element: <Manage group /> },
      { path: 'compare', element: <Compare /> },
      { path: '*', element: <Navigate to=".." relative="path" replace /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
];
