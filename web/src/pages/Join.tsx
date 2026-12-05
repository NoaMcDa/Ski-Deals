import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { newId, setViewer } from '../app/store';
import { useParty } from '../app/useParty';
import { long } from '../app/format';
import { PartyInvite } from './Member';

export default function Join() {
  const { id, party, act, error, setError } = useParty();
  const [name, setName] = useState('');
  const navigate = useNavigate();
  const admin = party.members.get(party.adminId)?.name ?? '';

  function join(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Tell the group your name');
      return;
    }
    const memberId = newId(name);
    if (act((p) => p.join(memberId, name.trim()))) {
      setViewer(id, memberId);
      navigate(`/p/${id}/me`);
    }
  }

  return (
    <main className="page">
      <PartyInvite party={party} admin={admin} />
      <form className="card" onSubmit={join}>
        <h2>Join this Party</h2>
        <p className="help">Next you mark the days you can go between {long(party.settings.windowStart)} and {long(party.settings.windowEnd)}, and the budget ranges that work for you.</p>
        {error && <div className="error" role="alert">{error}</div>}
        <label className="field">Your name
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" autoFocus />
        </label>
        <button className="btn primary big" type="submit">Join</button>
      </form>
    </main>
  );
}
