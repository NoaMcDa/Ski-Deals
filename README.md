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

`web/` is a React + TypeScript app (Vite) built on the Party logic in `web/src/lib`. It runs entirely in the browser: Parties are saved in localStorage, deals are generated from sample offers (`web/src/app/deals.ts`), and "Viewing as" in the top bar lets one person act as each member.

```
cd web
npm install --legacy-peer-deps
npm run dev      # http://localhost:5173
npm test
```

Screens: create or edit a Party (date window, trip length, destinations, ski-in/ski-out preference, departure airport, package suppliers, budget ranges), fill in your dates and budget, the admin overview, the vote, the deal finder and a side-by-side comparison.
