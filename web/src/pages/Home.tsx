import { Link } from 'react-router-dom';
import { partyFrom, resetSampleData, useAppState } from '../app/store';
import { long } from '../app/format';

export default function Home() {
  const state = useAppState();
  const parties = Object.values(state.parties).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <main className="page">
      <div className="stack-4">
        <div className="eyebrow">Plan a ski trip as a group</div>
        <h1>Your Parties</h1>
        <p className="help">A Party is one trip. The admin sets the dates, destinations and budget ranges, everyone marks when they can go and what they can spend, then the group votes on resorts and deals.</p>
      </div>
      <Link className="btn primary big" to="/new">Create a Party</Link>
      {parties.length === 0 && <p className="help">No Parties yet.</p>}
      {parties.map((s) => {
        const p = partyFrom(s);
        const admin = p.members.get(p.adminId);
        const filled = p.members.size - p.pendingMembers().length;
        return (
          <Link key={s.id} to={`/p/${s.id}`} className="card party-link">
            <div className="between">
              <h2>{p.settings.title}</h2>
              <span className={`tag ${p.votingOpen ? 'ok' : 'wait'}`}>{p.votingOpen ? 'Voting' : 'Collecting dates'}</span>
            </div>
            <p className="help">{p.settings.description}</p>
            <div className="small muted">
              {long(p.settings.windowStart)} – {long(p.settings.windowEnd)} · {p.settings.tripNights} nights · admin {admin?.name} · {filled} of {p.members.size} filled in
            </div>
          </Link>
        );
      })}
      <div className="notice">
        Everything is saved in this browser only, with sample deals instead of a live search. Use “Viewing as” at the top of a Party to act as each member.
      </div>
      <button className="btn ghost" onClick={() => { if (confirm('Delete all Parties in this browser and restore the sample Party?')) resetSampleData(); }}>
        Reset to the sample data
      </button>
    </main>
  );
}
