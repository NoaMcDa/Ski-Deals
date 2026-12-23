# Project handoff

Everything decided and designed so far for the vacation project, for whoever picks it up next.

Status: 24 December 2026. The web app is built and live at https://ski-deals-1xe.pages.dev, with real prices fetched from travel sites. How it works, how to run it and how to release it are in the [README](../README.md); this document keeps the decisions, the research behind them and what is still open.

## What the project is

Two connected ideas:

1. **Deal finder.** Find cheap ski trips to France and compare ready-made packages against trips you assemble yourself, at one full price per person.
2. **Party.** A group coordinates a vacation: an admin opens a Party, members join and enter when they are available and what they can spend, and the app finds the dates and budget that fit everyone. Ski is the first example, but a Party can be any vacation.

The two are joined: the deal finder searches the dates that fit the members who filled in, prices stays for that many people, and the admin adds deals to the group's vote.

## What is built

| Area | What it does |
|---|---|
| Party | Create and edit a Party, join by invite link with the admin's approval, mark dates and budget ranges, see who fits when, share the admin role, leave or delete |
| Trip dates | A flexible window with a usual length, or exact dates. Anyone can also look at any start and end date inside the window |
| Deal finder | Packages and self-assembled trips at one full price per person, with filters, badges, the price breakdown and a comparison of up to three deals |
| Booking | One link per separate booking, on the supplier's own site. The app takes no payment |
| Vote | The admin picks options from the deals and opens the vote; members vote for as many as they like |
| Collectors | Scripts for Google Flights and Pierre & Vacances, which cannot be read from Cloudflare's servers |

## Deal finder

### Where deals come from

This is the research from before the build. The sites the app searches today are listed in the README under "Live deals".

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

These mockups came before the app. The list and the comparison are built; the daily email and the flyer are not.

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

### How the open questions were settled in the app

| Topic | In the app today |
|---|---|
| Joining | By secret invite link, with no accounts. The admin approves each person |
| Availability | Marking days in a calendar, as a list of days that work or days that don't |
| No common date | Shows the dates the most members can make and who would miss each. The admin can limit the search to those |
| Budget privacy | The screens show each member's ranges only to the admin and to that member (see "Known gaps") |
| Locking | The rules support a locked Party, but no screen offers it yet |

## Look and feel

The app is in English and reads left to right. Its colors, type and spacing are defined at the top of `web/src/styles.css`, which is the reference for new screens. The canvases use an earlier Hebrew, right-to-left look.

## Repository setup

- Default branch `main`, protected: changes go through a pull request with one approval from the code owner, stale approvals are dismissed on new commits, force pushes and branch deletion are blocked.
- `.github/CODEOWNERS` makes the repository owner the owner of every file.
- The rule is not enforced on repository admins, on purpose: GitHub does not let an author approve their own pull request, so enforcing it would block the owner's own pull requests. She can turn enforcement on if a second approver joins.
- One collaborator has been invited with write access. The invitation was pending on 5 December 2026.
- Cloudflare Pages builds every push. A merge into `main` goes live, and a pull request gets its own preview address.
- The "Workers Builds: ski-deals" check fails on every commit. It belongs to a second Cloudflare project connected to this repository and does not affect the site.

## Decided

- Stack: React and TypeScript with Vite, on Cloudflare Pages, Pages Functions and D1.
- Deals come from the travel sites live, through one adapter per site, with answers cached and shared by all Parties.
- Parts that no site prices use a marked estimate: a typical vehicle price per resort for the transfer, and a rule of thumb for the rest.
- First deliverable: the web app with the Party flow and the deal finder.

## Known gaps

- Every approved member's browser receives everyone's budget picks, although the screens show them only to the admin and the member.
- The snow outlook and other resort facts are approximate sample figures.
- The site endpoints are mostly undocumented and can change without notice.
- Trips of different lengths can be voted on together but not compared side by side.

## Not decided yet

- Whether to ask the travel sites for permission or a partnership, which the README advises before opening the app to the public.
- Whether to build the daily email.

## Suggested next steps

1. Keep budget picks on the server, so only the admin and the member receive them.
2. Replace the sample snow figures with a real source.
3. Disconnect the unused Cloudflare Workers project, so a red check always means a real problem.
