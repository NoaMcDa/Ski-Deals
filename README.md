# Ski-Deals

For cheap ski deals.

Finds ski deals in France and compares ready-made packages against trips you assemble yourself, at one full price per person.

## Contributing

- Work on a branch and open a pull request into `main`.
- Pull requests into `main` need an approval from @NoaMcDa (see `.github/CODEOWNERS`).

## Party: planning a trip as a group

`ski_deals/party.py` holds the group logic (plain Python, no dependencies yet):

- **Admin settings:** title, description, date window, trip length, departure airport (IATA code), which package suppliers to search (`ski_deals/suppliers.py`), whether self-assembled trips count, and the per-person price ranges.
- **Dates:** each member marks a whitelist (only these dates work) or a blacklist (every date in the window except these).
- **Budget:** each member picks one or more of the admin's price ranges.
- **Votes:** members vote yes, maybe or no on each trip option. Trips can be at any European resort, France, Italy and Austria first.
- **Shortlist:** options that fit every member's dates and budget, ranked by fewest "no" votes, then vote score, then price. If nothing fits everyone, it shows the options that fit the most members and who each one leaves out.

Run the tests with `python -m pytest`.
