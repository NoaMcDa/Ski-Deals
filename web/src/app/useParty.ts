import { useParams } from 'react-router-dom';
import { useEffect, useState } from 'react';
import type { Action } from '../server/api';
import { act as send, ApiError, loadDeals, partyOf, useAppState } from './store';

/**
 * The Party in the URL as this browser's member sees it, and a safe way to change it.
 * Only used under PartyRoute, which makes sure the member is approved and the Party is loaded.
 */
export function useParty() {
  const { id = '' } = useParams();
  const state = useAppState();
  const view = state.views[id]!;
  const party = partyOf(view)!;
  const me = party.members.get(view.me!.memberId)!;
  const isAdmin = view.isAdmin;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** Send a change to the server; show a refusal as a message. Resolves true on success. */
  async function act(action: Action): Promise<boolean> {
    setBusy(true);
    try {
      await send(id, action);
      setError(null);
      return true;
    } catch (e) {
      if (e instanceof ApiError) {
        setError(e.message);
        return false;
      }
      throw e;
    } finally {
      setBusy(false);
    }
  }

  return { id, view, party, me, isAdmin, act, busy, error, setError, compare: state.compare[id] ?? [] };
}

/** The Party's live deals. Loads them on first use; with `search`, also runs any searches still pending. */
export function useDeals(search = false) {
  const { id = '' } = useParams();
  const state = useAppState();
  useEffect(() => {
    if (id) void loadDeals(id, search);
  }, [id, search]);
  return { view: state.deals[id], error: state.dealErrors[id] ?? null, reload: () => loadDeals(id, true) };
}
