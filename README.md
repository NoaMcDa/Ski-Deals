# Ski-Deals

For cheap ski deals.

Finds ski deals in France and compares ready-made packages against trips you assemble yourself, at one full price per person.

## Contributing

- Work on a branch and open a pull request into `main`.
- Pull requests into `main` need an approval from @NoaMcDa (see `.github/CODEOWNERS`).

## Party: planning a trip as a group

`web/src/lib/` holds the group logic in TypeScript with no framework, so the web app (and later a server) can share it:

- **Admin settings:** title, description, date window, trip length, departure airport (IATA code), destination countries (empty means any European country, France, Italy and Austria first), which package suppliers to search (`suppliers.ts`), whether self-assembled trips count, and the per-person price ranges.
- **Dates:** each member marks a whitelist (only these dates work) or a blacklist (every date in the window except these).
- **Budget:** each member picks one or more of the admin's price ranges.
- **Votes:** once the admin opens voting, members vote yes, maybe or no on each trip option, and can take a vote back.
- **Shortlist:** options that fit every member's dates and budget, ranked by fewest "no" votes, then vote score, then price. If nothing fits everyone, it shows the options that fit the most members and who each one leaves out.

Run the tests with `cd web && npm ci && npm test`.

## Web app

`web/` is a React + TypeScript app (Vite) built on the Party logic in `web/src/lib`, made to run on Cloudflare: the pages on Cloudflare Pages, the shared Party API as a Pages Function (`web/functions/api/[[path]].ts` calling `web/src/server/api.ts`), and Parties stored in Cloudflare D1.

There is no sign-in. The Party id in the invite link is a long random secret. Each person who creates or joins a Party gets a private key that stays in their browser (the server stores only its hash), and the admin approves each person who asks to join before they can see the Party. Deals are still generated from sample offers (`web/src/app/deals.ts`).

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
