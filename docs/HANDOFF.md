# Project handoff

Everything decided and designed so far for the vacation project, for whoever picks it up next.

Status: 5 December 2026. A first web app is built in `web/`: the Party flow, the vote, the deal finder with comparison and ordering, and a shared API made to run on Cloudflare. Deals are still sample data, and nothing is deployed yet. See "What is built" below.

## What the project is

Two connected ideas:

1. **Deal finder.** Find cheap ski trips to France and compare ready-made packages against trips you assemble yourself, at one full price per person.
2. **Party.** A group coordinates a vacation: an admin opens a Party, members join and enter when they are available and what they can spend, and the app finds the dates and budget that fit everyone. Ski is the first example, but a Party can be any vacation.

The intended flow joins them: once the Party's constraints are locked, the deal finder searches for deals inside the shared dates and budget.

## Deal finder

### Where deals come from

Sites marked "verified" came up in a web search on 5 December 2026. Sites marked "from memory" were not confirmed that day, so check they are still active. No prices were checked.

**Ready-made packages**

| Source | What it sells | Checked |
|---|---|---|
| Club Med Israel | All-inclusive: lodging, food, lift pass, lessons. Gear is extra | Verified |
| WeSki | Builds a package online: flight, lodging, transfer, lift pass, gear | Verified |
| Travelski | Lodging with lift pass | Verified |
| Belambra | All-inclusive clubs, pre-booked lift pass, gear and lessons | Verified |
| UCPA | All-inclusive including gear and instructors, budget-oriented | Verified |
| Peak Retreats, Ski France | Apartments in many resorts, with add-on lift pass, gear, lessons | Verified |
| Skiworld, Inghams, Sno, Ski Solutions, Skiline | British operators, mostly catered chalets. Flights leave from the UK | Verified |
| Ski Deal, Skipass (Israeli ski specialists) | Flight, transfers, lodging, lift pass from Tel Aviv | From memory |
| Issta, Gulliver, Flying Carpet, Ophir Tours | General Israeli agencies with a ski desk | From memory |
| Sunweb | Lodging with lift pass almost always included | From memory |

**Assembling a trip yourself**

| Component | Where to book | Checked |
|---|---|---|
| Flight (Geneva, Lyon, Grenoble) | Google Flights, Skyscanner, airline sites | From memory |
| Lodging | Booking, Airbnb, Expedia (flight and hotel together) | Expedia verified |
| Lodging | Pierre & Vacances, CGH Résidences | From memory |
| Airport transfer | Alps2Alps, Altibus, AlpyBus | Verified |
| Airport transfer | Ben's Bus | From memory |
| Lift pass | Each resort's official site, or through Alps2Alps | Verified |
| Gear | Skiset, Intersport Rent (cheaper when pre-booked online) | Verified through Belambra's partner page only |
| Lessons | ESF | Verified |
| Lessons | Maison Sport | From memory |

### How a deal is shown

The core problem: a package and a self-assembled trip do not include the same things, so raw prices mislead. The rules agreed for every view:

1. **Normalize to one basket.** Every option shows the same six components: flight, lodging, transfer, lift pass, gear, food. A component a package leaves out gets a price estimate and is marked as an add-on.
2. **One large number.** Total per person, in shekels, for the same dates, including the add-ons. The original foreign-currency price is secondary.
3. **A clear type tag.** "Package" or "Self-assembled", in different colors, because the difference is effort as well as price.
4. **Three badges only.** Cheapest, most convenient, best value.
5. **What decides beyond price.** Distance from the lift, cancellation terms, number of separate bookings.
6. **Side-by-side on demand.** A list of cards to scan, then pick two or three for a comparison table.

### Deal designs

Canvas: https://claude.ai/artifact/XXK8DA5KvxttDMy6CQcfWd (private to the owner; she has to share it before anyone else can open it).

| Screen | What it shows |
|---|---|
| Mobile card list | One card per option, with working filter chips (all, packages, self-assembled) |
| Side-by-side comparison | Three options in a table, one row per component, best value per row highlighted |
| Daily email | Top three deals stacked, then a short list of the rest |
| Flyer per deal (three examples) | Photo of the resort on top, then name, full price, six components, three facts, booking button |

All prices and deals on the canvas are sample data. The flyer photos are real photos of Les Menuires, Val Thorens and La Plagne from Wikimedia Commons (CC0 and CC BY-SA), with the photographer credited on each flyer. Real deals will need their own image source and licence check.

## Party

### Requirements as given

- People join a Party and enter availability constraints and budget constraints as ranges.
- A main title, for example "Ski vacation". It can be any vacation.
- A short description the admin writes before anyone joins, so members know what it is about.
- An admin who uses the app creates and manages the group.

### Party designs

Canvas: https://claude.ai/artifact/H3J4hjUpSwR4oLHg9ipw2A (private to the owner, same as above).

| Screen | Who | What it shows |
|---|---|---|
| 1. Create a Party | Admin | Title, short description, possible date window, trip length, button that creates an invite link |
| 2. Fill in constraints | Member | The admin's title and description, a calendar to mark available days (tapping a day toggles it), a minimum-to-maximum budget range |
| 3. Manage the group | Admin | Dates and budget that fit everyone, member list with who has filled in and who is pending, reminder to pending members, lock and search for deals |

### Assumptions in the mockup, not yet confirmed

These were put to the owner as questions and are still open:

| Topic | Assumed in the mockup | Alternative |
|---|---|---|
| Budget privacy | Only the admin sees each member's range. Others see the shared range | Everyone sees everything |
| Joining | Decided: by secret invite link, admin approves each member | — |
| Availability input | Marking days in a calendar, inside a window the admin sets | Free date ranges |
| After locking | Search for deals inside the shared dates and budget | Stop at the coordination result |
| No overlap | Not designed | Show the option that fits most members |

## What is built

As of 5 December 2026, in `web/` (see the README for how to run and deploy it):

- **Stack.** React and TypeScript with Vite. The Party rules live in `web/src/lib` and run in both the browser and the server, so the two can't disagree.
- **Hosting.** Made for Cloudflare: the pages on Cloudflare Pages, the API as a Pages Function (`web/functions/api/[[path]].ts`, calling `web/src/server/api.ts`), and Parties stored in Cloudflare D1. Locally, `npm run dev` runs everything with a local D1 and no account. Not deployed yet; that needs the owner's Cloudflare login.
- **Joining.** No sign-in. The invite link holds a long random secret. Each person who creates or joins a Party gets a private key kept in their browser (the server stores only its hash). Whoever opens the link asks to join, and the admin approves or declines each request before that person sees the Party. The admin can also remove members.
- **Party screens.** Create or edit a Party (title, description, date window, trip length, destination countries, a ski-in/ski-out preference that defaults to yes, departure airport, package suppliers, budget ranges), fill in your dates and budget, the admin overview with join requests, and the vote.
- **Deal finder.** Cards for packages and self-assembled trips on the six-component basket, with filters, the three badges, and a side-by-side comparison of up to three deals. Deals come from a fixed catalog of sample offers (`web/src/app/deals.ts`), for the dates that fit the group.
- **Ordering.** Each deal has order links; the app doesn't take payment. A package gets one link to the supplier, plus a link for each add-on it leaves out (flight, transfer, gear). A self-assembled trip gets a link for each part: Google Flights and Booking.com open with the dates, resort and group size filled in, the transfer goes to Alps2Alps, the lift pass to the resort's site, and gear to Skiset. Food has no link, only an estimate.
- **Language.** The app is in English, following the English versions of the mockups.

Known gaps: every approved member's browser receives everyone's budget picks (the screens show them only to the admin and the member), comparison picks stay in each browser, and the sample deal prices are made up.

## Look and feel

Both canvases share one look. Reuse it unless the owner asks otherwise.

- Hebrew, right to left.
- Fonts: Heebo for text, Rubik for headings and prices.
- Colors: ground `#EEF2F6`, ink `#14202B`, muted text `#4A5967`, package and primary action `#1D5A9E`, self-assembled `#9A4A06`, included or best `#1B6B45`, add-on cost `#8A4205`.

## Repository setup

- Default branch `main`, protected: changes go through a pull request with one approval from the code owner, stale approvals are dismissed on new commits, force pushes and branch deletion are blocked.
- `.github/CODEOWNERS` makes the repository owner the owner of every file.
- The rule is not enforced on repository admins, on purpose: GitHub does not let an author approve their own pull request, so enforcing it would block the owner's own pull requests. She can turn enforcement on if a second approver joins.
- One collaborator has been invited with write access. The invitation was pending on 5 December 2026.

## Decided

- Stack: a TypeScript web app (React, Vite), hosted on Cloudflare (Pages, Pages Functions, D1).
- Joining: a secret invite link is enough, with no accounts. The admin approves each new member.
- The first deliverable is the web app with the Party flow and the deal finder.

## Not decided yet

- How deals arrive. A study of 36 sites (SCRAPING.md, shared in the project) found most answer plain web requests, so a scheduled Cloudflare job could collect them into D1. WeSki, Ophir Tours and Booking.com need a real browser, Booking.com's terms ban scraping, and Expedia and Skyscanner offer partner APIs only. The owner also has a private script that reads Google Flights prices with a headless browser.
- How component prices that a package leaves out (gear, food) are estimated.
- The open Party questions in the table above.

## Suggested next steps

1. Deploy to Cloudflare once the owner approves (steps in the README).
2. Get the owner's answers to the open Party questions above.
3. Replace the sample deals with one real data source end to end (for example Club Med or Ski Deal, which answer plain requests, plus flights), then add more.
4. Keep budget picks on the server so only the admin and the member receive them.
