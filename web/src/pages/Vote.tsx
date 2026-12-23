import { useState } from 'react';
import { Link } from 'react-router-dom';
import { addDays, isComplete } from '../lib';
import { ils, span } from '../app/format';
import { fitFor } from '../app/fit';
import { altitudeText, RESORTS_BY_NAME, slopesText, SNOW_LABELS } from '../app/resorts';
import { useDeals, useParty } from '../app/useParty';
import { Check, ResortArt } from '../app/ResortArt';
import { press, SnowBurst, useJustClosed } from '../app/Motion';

type Sort = 'votes' | 'price' | 'snow';

export default function VotePage() {
  const { id, party, scope, me, act, error } = useParty();
  const [sort, setSort] = useState<Sort>('votes');
  const members = [...party.members.values()];
  const done = members.filter(isComplete);
  const loaded = useDeals().view;

  const cards = [...party.options.values()].map((o) => {
    const resort = RESORTS_BY_NAME[o.resort];
    const voters = members.filter((m) => m.votes.get(o.id) === 'yes');
    const fit = fitFor(party, o.start, o.nights, o.pricePerPersonIls);
    // The deals loaded here are those of the dates in force in this browser. For an option of other dates or another length they say nothing.
    const covered = !!loaded && loaded.starts.includes(o.start) && scope.settings.tripNights === o.nights;
    const found = loaded?.deals.filter((d) => d.resort.name === o.resort && d.start === o.start && d.nights === o.nights).length ?? 0;
    const deals = covered || found > 0 ? found : null;
    return { o, resort, voters, fit, deals, mine: me.votes.get(o.id) === 'yes' };
  });
  const key: Record<Sort, (c: (typeof cards)[number]) => number> = {
    votes: (c) => -c.voters.length,
    price: (c) => c.o.pricePerPersonIls,
    snow: (c) => -(c.resort?.snow ?? 0),
  };
  cards.sort((a, b) => key[sort](a) - key[sort](b) || a.o.pricePerPersonIls - b.o.pricePerPersonIls);
  const myCount = cards.filter((c) => c.mine).length;
  // When the admin closes the vote while this page is open, the leading option lifts and snow falls once.
  const justClosed = useJustClosed(party.votingOpen);
  const winner = justClosed ? party.shortlist(1).entries[0]?.option.id : undefined;

  const toggle = (optionId: string, mine: boolean) =>
    act(mine ? { type: 'unvote', optionId } : { type: 'vote', optionId });

  return (
    <main className="page">
      <div className="stack-4">
        <div className="eyebrow">{party.settings.title} · {done.length === members.length ? `all ${members.length} members filled in` : `${done.length} of ${members.length} members filled in`}</div>
        <h1 style={{ fontSize: 26 }}>Vote on where and when</h1>
        <p className="help" style={{ fontSize: 14 }}>
          These are the options the admin picked from the deals that fit the group. Vote for as many as you like. You are voting as <b>{me.name}</b>.
        </p>
      </div>
      {!party.votingOpen && (
        <div className="notice">The vote hasn’t started yet. The admin starts it from the Overview once everyone has filled in.</div>
      )}
      {error && <div className="error" role="alert">{error}</div>}
      {justClosed && <SnowBurst />}

      <div className="wrap" role="group" aria-label="Sort options">
        {([['votes', 'Most votes'], ['price', 'Cheapest'], ['snow', 'Best snow']] as const).map(([k, label]) => (
          <button key={k} className={`chip sm ${sort === k ? 'on' : ''}`} aria-pressed={sort === k} onClick={() => setSort(k)}>{label}</button>
        ))}
      </div>

      {cards.length === 0 && <p className="help">No trip options yet. <Link viewTransition to={`/p/${id}/deals`}>See the deals</Link>.</p>}

      {cards.map(({ o, resort, voters, fit, deals, mine }) => {
        const allCan = fit.counted > 0 && fit.canGo === fit.counted;
        const allBudget = fit.counted > 0 && fit.budgetOk === fit.counted;
        return (
          <article key={o.id} className={`card ${mine ? 'selected' : ''} ${o.id === winner ? 'won' : ''}`} style={{ overflow: 'hidden' }}>
            <ResortArt color={resort?.color ?? '#3F6E9C'} name={o.resort} />
            <div className="between" style={{ alignItems: 'flex-start' }}>
              <div className="stack-4" style={{ gap: 2, minWidth: 0 }}>
                <h2 style={{ fontSize: 20, fontWeight: 700 }}>{o.resort}</h2>
                <span className="help">{resort?.area ?? o.country}</span>
              </div>
              <div style={{ textAlign: 'right', flex: 'none' }}>
                <div className="num" style={{ fontSize: 17, fontWeight: 600 }}>{span(o.start, addDays(o.start, o.nights))}</div>
                <div className={`small ${allCan ? 'good' : 'warn'}`} style={{ fontWeight: 600 }}>
                  {fit.counted === 0 ? 'No dates in yet' : allCan ? `All ${fit.counted} can go` : `${fit.canGo} of ${fit.counted} can go`}
                </div>
              </div>
            </div>
            <div className="grid2" style={{ gap: 8 }}>
              <div className="tile">
                <span className="k">Price per person</span>
                <span className="v">{ils(o.pricePerPersonIls)}</span>
                <span className={`small ${allBudget ? 'good' : 'warn'}`} style={{ fontSize: 11, fontWeight: 600 }}>
                  {fit.counted === 0 ? '' : allBudget ? 'In everyone’s budget' : `In ${fit.budgetOk} of ${fit.counted} budgets`}
                </span>
              </div>
              <div className="tile" style={{ gap: 4 }}>
                <span className="k">Snow outlook</span>
                <span className="snow" aria-hidden="true">{[1, 2, 3, 4, 5].map((n) => <span key={n} className={n <= (resort?.snow ?? 0) ? 'on' : ''} />)}</span>
                <span style={{ fontSize: 12, fontWeight: 600 }}>{resort ? SNOW_LABELS[resort.snow] : 'Unknown'}</span>
              </div>
            </div>
            {resort && <p className="small muted">{resort.snowDetail}</p>}
            <div className="facts">
              <span>{o.title}</span>
              {resort && <span>{altitudeText(resort)}</span>}
              {resort && <span>{slopesText(resort)}</span>}
              {resort && <span>{resort.transfer}</span>}
              {deals !== null && <span>{deals === 1 ? '1 deal found' : `${deals} deals found`} for these dates</span>}
            </div>
            <div className="row">
              <span className="row" style={{ gap: 0 }}>
                {voters.map((v) => <span key={v.id} className="avatar sm" title={v.name}>{v.name.slice(0, 1).toUpperCase()}</span>)}
              </span>
              <span className="help" style={{ flex: 1, paddingLeft: 6 }}>
                {voters.length === 0 ? 'No votes yet' : `${voters.length} ${voters.length === 1 ? 'vote' : 'votes'}`}
              </span>
              <button className={`btn ${mine ? 'on' : ''}`} aria-pressed={mine} disabled={!party.votingOpen} onClick={(e) => { press(e); void toggle(o.id, mine); }}>
                {mine && <Check />}{mine ? 'Voted' : 'Vote'}
              </button>
            </div>
          </article>
        );
      })}

      <p className="small muted" style={{ lineHeight: 1.45 }}>
        Snow outlook comes from past seasons for the same weeks (sample figures for now). Resort pictures are drawings, not photos.
      </p>

      <div className="dock">
        <div className="dock-inner">
          <span>You voted for {myCount} {myCount === 1 ? 'option' : 'options'}</span>
          <Link viewTransition className="btn" to={`/p/${id}`}>Done</Link>
        </div>
      </div>
    </main>
  );
}
