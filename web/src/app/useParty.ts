import { useParams } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import type { Action } from '../server/api';
import { act as send, ApiError, compareOf, loadDeals, partyOf, scopeQuery, tripOf, useAppState, whoOf } from './store';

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
  // The admin's "who is going" filter: `scope` is the Party as if only those members were going.
  const whoTag = whoOf(id)?.join(',') ?? '';
  const who = useMemo(() => (whoTag ? whoTag.split(',') : null), [whoTag]);
  const going = useMemo(() => (who ? party.only(who) : party), [party, who]);
  // The start and end date picked on the Deals page: `scope` then holds that one trip.
  const trip = tripOf(id);
  const [start, end] = [trip?.start, trip?.end];
  const scope = useMemo(() => (start && end ? going.between({ start, end }) : going), [going, start, end]);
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

  return { id, view, party, going, scope, who, trip, me, isAdmin, act, busy, error, setError, compare: compareOf(id) };
}

/** The Party's live deals. Loads them on first use and whenever the filters in force change; with `search`, also runs any searches still pending. */
export function useDeals(search = false) {
  const { id = '' } = useParams();
  const state = useAppState();
  const filters = scopeQuery(id);
  useEffect(() => {
    if (id) void loadDeals(id, search);
  }, [id, search, filters]);
  return { view: state.deals[id], error: state.dealErrors[id] ?? null, reload: () => loadDeals(id, true) };
}
