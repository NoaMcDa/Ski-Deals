# Project handoff

Everything decided and designed so far for the vacation project, for whoever picks it up next.

Status: 5 December 2026. Nothing is built yet. The repository holds only the README, `CODEOWNERS` and this document. All work so far is research and design mockups.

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
| Joining | By invite link | A sign-in screen (Google, phone, email) |
| Availability input | Marking days in a calendar, inside a window the admin sets | Free date ranges |
| After locking | Search for deals inside the shared dates and budget | Stop at the coordination result |
| No overlap | Not designed | Show the option that fits most members |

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

## Not decided yet

- Tech stack and where the app runs. Nothing has been chosen.
- Whether deals arrive by scraping, partner feeds or manual entry. The owner has an existing private script that reads live flight prices from Google Flights with a headless browser; that approach worked there and could be reused for the flight component.
- Whether the first deliverable is the daily email, the web app, or the Party flow.
- How component prices that a package leaves out (gear, food) are estimated.
- The open Party questions in the table above.

## Suggested next steps

1. Get the owner's answers to the open Party questions.
2. Choose the first deliverable and the stack.
3. Define the deal data model around the six-component basket, since every design depends on it.
4. Build one real data source end to end (for example flights plus one package site) before adding more.
