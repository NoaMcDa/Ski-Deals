from datetime import date, timedelta

import pytest

from ski_deals.party import (
    DateMode, Party, PartyError, PartySettings, PriceRange, TripOption, Vote,
)

D = lambda day: date(2027, 2, day)  # noqa: E731

RANGES = [PriceRange(3000, 4500), PriceRange(4500, 6000), PriceRange(6000, 8000)]


def settings(**kw):
    base = dict(
        title="Ski vacation",
        description="A week in the Alps",
        window_start=D(1),
        window_end=D(28),
        trip_nights=6,
        departure_airport="tlv",
        price_ranges=list(RANGES),
        package_suppliers=["skideal", "clubmed", "snowtrex"],
    )
    base.update(kw)
    return PartySettings(**base)


def option(oid, start_day, price, kind="package", supplier="skideal", country="France"):
    return TripOption(oid, f"Trip {oid}", "Val Thorens", country, D(start_day), 6, price,
                      kind, supplier if kind == "package" else None)


@pytest.fixture
def party():
    p = Party("admin", "Dana", settings())
    p.join("ben", "Ben")
    p.join("gal", "Gal")
    return p


# ----- settings -----

def test_settings_normalise_airport_and_reject_bad_values():
    s = settings()
    s.validate()
    assert s.departure_airport == "TLV"
    with pytest.raises(PartyError):
        settings(departure_airport="Tel Aviv").validate()
    with pytest.raises(PartyError):
        settings(package_suppliers=["nope"]).validate()
    with pytest.raises(PartyError):
        settings(price_ranges=[]).validate()
    with pytest.raises(PartyError):
        settings(package_suppliers=[], include_self_assembled=False).validate()
    with pytest.raises(PartyError):
        settings(window_end=D(4)).validate()


def test_only_admin_edits_settings_and_dropped_ranges_clear_picks(party):
    party.pick_price_ranges("ben", [0, 2])
    with pytest.raises(PartyError):
        party.update_settings("ben", settings())
    party.update_settings("admin", settings(price_ranges=[RANGES[2], RANGES[1]]))
    assert party.members["ben"].price_range_picks == {0}  # RANGES[2] is now index 0


def test_option_must_match_suppliers_length_and_window(party):
    party.add_option("admin", option("a", 3, 4000))
    with pytest.raises(PartyError):
        party.add_option("admin", option("b", 3, 4000, supplier="ucpa"))  # not chosen
    with pytest.raises(PartyError):
        party.add_option("admin", option("c", 25, 4000))  # runs past the window
    with pytest.raises(PartyError):
        party.add_option("ben", option("d", 3, 4000))
    party.add_option("admin", option("e", 3, 4000, kind="self-assembled", country="Austria"))


# ----- dates -----

def test_whitelist_and_blacklist_give_free_days(party):
    party.set_dates("ben", DateMode.WHITELIST, [D(d) for d in range(5, 15)])
    party.set_dates("gal", DateMode.BLACKLIST, [D(d) for d in range(1, 8)])
    assert party.free_days("ben") == {D(d) for d in range(5, 15)}
    assert party.free_days("gal") == {D(d) for d in range(8, 29)}


def test_dates_outside_window_rejected(party):
    with pytest.raises(PartyError):
        party.set_dates("ben", DateMode.WHITELIST, [date(2027, 3, 5)])


def test_possible_start_dates_need_whole_trip_free(party):
    for m in ("admin", "ben", "gal"):
        party.pick_price_ranges(m, [0])
    party.set_dates("admin", DateMode.BLACKLIST, [])
    party.set_dates("ben", DateMode.WHITELIST, [D(d) for d in range(5, 15)])
    party.set_dates("gal", DateMode.BLACKLIST, [D(d) for d in range(1, 8)])
    # Common free days are 8..14, a 6-night trip needs 7 days: only Feb 8 works.
    assert party.possible_start_dates() == [D(8)]


def test_pending_members_are_not_counted(party):
    party.set_dates("ben", DateMode.WHITELIST, [D(10)])
    party.pick_price_ranges("ben", [1])
    assert set(party.pending_members()) == {"admin", "gal"}
    assert party.shared_price_ranges() == [RANGES[1]]


# ----- budget -----

def test_shared_price_ranges_are_those_everyone_picked(party):
    for m in ("admin", "ben", "gal"):
        party.set_dates(m, DateMode.BLACKLIST, [])
    party.pick_price_ranges("admin", [0, 1])
    party.pick_price_ranges("ben", [1, 2])
    party.pick_price_ranges("gal", [1])
    assert party.shared_price_ranges() == [RANGES[1]]
    with pytest.raises(PartyError):
        party.pick_price_ranges("gal", [7])
    with pytest.raises(PartyError):
        party.pick_price_ranges("gal", [])


# ----- votes and shortlist -----

def fill_everyone(party):
    party.set_dates("admin", DateMode.BLACKLIST, [])
    party.set_dates("ben", DateMode.WHITELIST, [D(d) for d in range(1, 15)])
    party.set_dates("gal", DateMode.BLACKLIST, [D(1), D(2)])
    party.pick_price_ranges("admin", [0, 1])
    party.pick_price_ranges("ben", [0, 1])
    party.pick_price_ranges("gal", [1])


def test_shortlist_keeps_options_that_fit_everyone_ranked_by_votes(party):
    fill_everyone(party)
    party.add_option("admin", option("cheap", 3, 4600))
    party.add_option("admin", option("liked", 4, 5500, supplier="clubmed"))
    party.add_option("admin", option("too-late", 10, 5000))  # Ben not free past the 14th
    party.add_option("admin", option("too-cheap", 3, 3500))  # below Gal's only range
    for m in ("admin", "ben", "gal"):
        party.vote(m, "liked", Vote.YES)
    party.vote("ben", "cheap", Vote.MAYBE)

    sl = party.shortlist()
    assert sl.fits_everyone
    assert [e.option.id for e in sl.entries] == ["liked", "cheap"]
    assert sl.entries[0].votes[Vote.YES] == 3


def test_a_no_vote_outranks_a_higher_score(party):
    fill_everyone(party)
    party.add_option("admin", option("a", 3, 5000))
    party.add_option("admin", option("b", 4, 5000))
    party.vote("admin", "a", Vote.YES)
    party.vote("ben", "a", Vote.YES)
    party.vote("gal", "a", Vote.NO)
    party.vote("admin", "b", Vote.MAYBE)
    assert [e.option.id for e in party.shortlist().entries] == ["b", "a"]


def test_no_overlap_falls_back_to_options_fitting_most_members(party):
    fill_everyone(party)
    party.add_option("admin", option("late", 10, 5000))   # fits admin and gal
    party.add_option("admin", option("cheap", 3, 3500))   # fits admin and ben
    party.add_option("admin", option("pricey", 10, 7500)) # fits nobody
    sl = party.shortlist()
    assert not sl.fits_everyone
    assert {e.option.id for e in sl.entries} == {"late", "cheap"}
    late = next(e for e in sl.entries if e.option.id == "late")
    assert late.date_conflicts == ["ben"] and late.budget_conflicts == []


def test_removing_option_clears_votes_and_lock_freezes_party(party):
    fill_everyone(party)
    party.add_option("admin", option("a", 3, 5000))
    party.vote("ben", "a", Vote.YES)
    party.remove_option("admin", "a")
    assert party.members["ben"].votes == {}
    with pytest.raises(PartyError):
        party.vote("ben", "a", Vote.YES)
    party.lock("admin")
    with pytest.raises(PartyError):
        party.set_dates("ben", DateMode.BLACKLIST, [])
    with pytest.raises(PartyError):
        party.lock("ben")
