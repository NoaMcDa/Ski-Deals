# Ski-Deals

For cheap ski deals.

Finds ski deals in France and compares ready-made packages against trips you assemble yourself, at one full price per person.

## Contributing

- Work on a branch and open a pull request into `main`.
- Pull requests into `main` need an approval from @NoaMcDa (see `.github/CODEOWNERS`).

## Party: planning a trip as a group

`web/src/lib/` holds the group logic in TypeScript with no framework, so the web app (and later a server) can share it:

- **Admin settings:** title, description, date window, trip length, departure airport (IATA code), destination countries (empty means any European country, France, Italy and Austria first), which package suppliers to search (`suppliers.ts`, only the ones the app can search live), whether self-assembled trips count, and the per-person price ranges.
- **Dates:** each member marks a whitelist (only these dates work) or a blacklist (every date in the window except these).
- **Budget:** each member picks one or more of the admin's price ranges.
- **Votes:** once the admin opens voting, members vote yes, maybe or no on each trip option, and can take a vote back.
- **Shortlist:** options that fit every member's dates and budget, ranked by fewest "no" votes, then vote score, then price. If nothing fits everyone, it shows the options that fit the most members and who each one leaves out.

Run the tests with `cd web && npm ci && npm test`.

## Web app

`web/` is a React + TypeScript app (Vite) built on the Party logic in `web/src/lib`, made to run on Cloudflare: the pages on Cloudflare Pages, the shared Party API as a Pages Function (`web/functions/api/[[path]].ts` calling `web/src/server/api.ts`), and Parties stored in Cloudflare D1.

There is no sign-in. The Party id in the invite link is a long random secret. Each person who creates or joins a Party gets a private key that stays in their browser (the server stores only its hash), and the admin approves each person who asks to join before they can see the Party. Deals are searched live on travel sites (see "Live deals" below).

Run it locally (wrangler runs the API with a local D1, no Cloudflare account needed):

```
cd web
npm install --legacy-peer-deps
npm run dev      # http://localhost:5173, API on 127.0.0.1:8788
npm test
```

Deploy to Cloudflare (once, then `npm run deploy` for each release):

```
cd web
npx wrangler login
npx wrangler d1 create ski-deals          # put the database_id it prints into wrangler.toml
npm run db:migrate:remote
npx wrangler pages project create ski-deals --production-branch main
npm run deploy
```

Screens: create or edit a Party (date window, trip length, destinations, ski-in/ski-out preference, departure airport, package suppliers, budget ranges), ask to join and wait for approval, fill in your dates and budget, the admin overview with join requests, the vote, the deal finder and a side-by-side comparison.

## Live deals

The deal finder shows real prices fetched from travel sites, not sample data.

- **Sources** (`web/src/server/sources/`): one adapter per site behind the `Source` contract in `types.ts`. Each asks one site for one resort and one week using plain `fetch`, so it runs inside a Cloudflare Pages Function. `index.ts` lists the sources in use:

  | Part of the trip | Sites |
  |---|---|
  | Package with a flight from Tel Aviv | Club Med Israel, Ski Deal, Issta |
  | Lodging with lift pass, no flight | Sunweb, UCPA, Travelski |
  | Lodging only, for self-assembled trips | Ski France |
  | Flight | Kiwi.com, and Google Flights under strict limits |
  | Transfer | Alps2Alps (its official public API) |
  | Lift pass | Val Thorens / 3 Vallées, La Plagne / Paradiski |
  | Gear rental | Skiset |
  | Exchange rates | European Central Bank daily rates (`fx.ts`) |

- **Searching** (`web/src/server/deals.ts`): for a Party, the server lists the searches it needs (site x resort x candidate week), runs up to 8 that are missing or stale per request, at most one per site at a time, and stores each answer in the D1 table `source_cache`, shared by all Parties. A good answer is reused for 12 hours; a failed search is retried after 20 minutes. The browser calls `POST /api/parties/:id/deals/refresh` until nothing is pending and shows a progress bar; `GET /api/parties/:id/deals` returns the deals built from the cache.
- **Sites that punish frequent requests.** A source can carry `limits` (`types.ts`). About 20 plain requests in a few minutes got the development network flagged by Google as "unusual traffic" for hours, which also blocked ordinary browser use of Google Flights there. So Google Flights is asked at most once every 5 minutes and 12 times a day across all Parties, its answers are kept for 2 days, it is never retried, and any refusal pauses it for 1 day, then 3, then 7. Its waiting searches are "deferred" and never hold up a search: Kiwi.com answers every flight search, and a Google price replaces it only when Google's is cheaper. The usage counter lives in `source_cache` under `limit:google-flights`.
- **Building a deal** (`web/src/server/assemble.ts`): every deal is one full price per person in shekels across six parts (flight, lodging, transfer, lift pass, gear, food). A package covers some parts; each part it leaves out is filled with the cheapest live price from another source for the same resort and week. Where no site gave a price, a rule-of-thumb estimate is used and shown as "est.". Food is always an estimate. Lodging and packages are priced for 2 sharing; the transfer is a private vehicle priced for the whole group.
- **Known limits.** These are undocumented site endpoints (only Alps2Alps is an official API), so any of them can change or refuse without notice; a failing site is named under the deal list. Several sites' robots.txt or terms discourage automated searching, so ask for permission or a partnership before opening this to the public. WeSki, Ophir Tours and Booking.com need a real browser and are not included. The Pierre & Vacances adapter (`pierre-vacances.ts`) works from Node but is refused by the site when the request comes from the Cloudflare Workers runtime, so it is not in `index.ts`; it needs a job that runs outside Workers.

Check one source against its real site (the normal test run stays offline and replays recorded answers from `sources/fixtures/`):

```
cd web
LIVE=1 SOURCE=clubmed npx vitest run src/server/sources/live.test.ts
```

After pulling this change, apply the new migration before deploying: `npm run db:migrate:remote`.
