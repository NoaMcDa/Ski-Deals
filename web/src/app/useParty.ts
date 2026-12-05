import { useParams } from 'react-router-dom';
import { useState } from 'react';
import { PartyError, type Party } from '../lib';
import { partyFrom, updateParty, useAppState } from './store';

/** The Party in the URL, who this browser is acting as, and a safe way to change it. */
export function useParty() {
  const { id = '' } = useParams();
  const state = useAppState();
  const stored = state.parties[id]!;
  const party = partyFrom(stored);
  const viewerId = state.viewer[id] ?? party.adminId;
  const me = party.members.get(viewerId) ?? party.members.get(party.adminId)!;
  const isAdmin = me.id === party.adminId;
  const [error, setError] = useState<string | null>(null);

  /** Run a change; show a PartyError as a message instead of crashing. Returns true on success. */
  function act(change: (p: Party) => void): boolean {
    try {
      updateParty(id, change);
      setError(null);
      return true;
    } catch (e) {
      if (e instanceof PartyError) {
        setError(e.message);
        return false;
      }
      throw e;
    }
  }

  return { id, party, me, isAdmin, act, error, setError, compare: state.compare[id] ?? [] };
}
