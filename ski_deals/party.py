"""Group coordination for a trip: free dates, budget picks, votes and a shared shortlist.

A Party has an admin who sets the title, description, date window, trip
length, departure airport, package suppliers and a list of price ranges.
Each member then:

* marks dates as a whitelist (only these dates work) or a blacklist
  (every date in the window works except these),
* picks one or more of the admin's price ranges,
* votes on trip options.

The shortlist keeps the trip options that fit every member's dates and
budget, ranked by votes and then price. When nothing fits everyone, the
options that fit the most members are shown instead, so the group still
gets an answer.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from enum import Enum

from .suppliers import SUPPLIERS_BY_ID


class PartyError(ValueError):
    """Raised when an action breaks a Party rule."""


class DateMode(Enum):
    WHITELIST = "whitelist"  # the listed dates are the ones the member can do
    BLACKLIST = "blacklist"  # the listed dates are the ones the member cannot do


class Vote(Enum):
    YES = 2
    MAYBE = 1
    NO = 0


@dataclass(frozen=True)
class PriceRange:
    """A per-person budget range in shekels, inclusive at both ends."""

    min_ils: int
    max_ils: int

    def __post_init__(self) -> None:
        if self.min_ils < 0 or self.max_ils < self.min_ils:
            raise PartyError(f"Invalid price range {self.min_ils}-{self.max_ils}")

    def contains(self, price_ils: float) -> bool:
        return self.min_ils <= price_ils <= self.max_ils

    def label(self) -> str:
        return f"₪{self.min_ils:,}–₪{self.max_ils:,}"


@dataclass(frozen=True)
class TripOption:
    """A trip the group can vote on: a package or a self-assembled trip."""

    id: str
    title: str
    resort: str
    country: str
    start: date
    nights: int
    price_per_person_ils: float
    kind: str = "package"  # "package" or "self-assembled"
    supplier_id: str | None = None

    @property
    def end(self) -> date:
        return self.start + timedelta(days=self.nights)

    def days(self) -> set[date]:
        """Every calendar day the trip touches, departure and return included."""
        return {self.start + timedelta(days=i) for i in range(self.nights + 1)}


@dataclass
class PartySettings:
    title: str
    description: str
    window_start: date
    window_end: date
    trip_nights: int
    departure_airport: str  # IATA code, e.g. "TLV"
    price_ranges: list[PriceRange]
    package_suppliers: list[str] = field(default_factory=list)  # supplier ids
    include_self_assembled: bool = True

    def validate(self) -> None:
        if not self.title.strip():
            raise PartyError("A Party needs a title")
        if self.window_end < self.window_start:
            raise PartyError("The date window ends before it starts")
        if self.trip_nights < 1:
            raise PartyError("A trip needs at least one night")
        if (self.window_end - self.window_start).days < self.trip_nights:
            raise PartyError("The date window is shorter than the trip")
        code = self.departure_airport.strip().upper()
        if len(code) != 3 or not code.isalpha():
            raise PartyError(f"Departure airport must be a 3-letter IATA code, got {self.departure_airport!r}")
        self.departure_airport = code
        if not self.price_ranges:
            raise PartyError("The admin must set at least one price range")
        unknown = [s for s in self.package_suppliers if s not in SUPPLIERS_BY_ID]
        if unknown:
            raise PartyError(f"Unknown package suppliers: {', '.join(unknown)}")
        if not self.package_suppliers and not self.include_self_assembled:
            raise PartyError("Pick at least one package supplier or allow self-assembled trips")

    def window_days(self) -> set[date]:
        n = (self.window_end - self.window_start).days
        return {self.window_start + timedelta(days=i) for i in range(n + 1)}


@dataclass
class Member:
    id: str
    name: str
    date_mode: DateMode | None = None
    marked_dates: set[date] = field(default_factory=set)
    price_range_picks: set[int] = field(default_factory=set)  # indexes into settings.price_ranges
    votes: dict[str, Vote] = field(default_factory=dict)  # option id -> vote

    @property
    def has_dates(self) -> bool:
        return self.date_mode is not None

    @property
    def has_budget(self) -> bool:
        return bool(self.price_range_picks)

    @property
    def is_complete(self) -> bool:
        return self.has_dates and self.has_budget


@dataclass
class ShortlistEntry:
    option: TripOption
    fits: list[str]  # member ids whose dates and budget both fit
    date_conflicts: list[str]  # member ids not free on every trip day
    budget_conflicts: list[str]  # member ids whose picked ranges exclude the price
    votes: dict[Vote, int]
    score: int

    @property
    def fits_everyone(self) -> bool:
        return not self.date_conflicts and not self.budget_conflicts


@dataclass
class Shortlist:
    entries: list[ShortlistEntry]
    fits_everyone: bool  # False when no option fits all members and entries are the closest ones
    counted_members: list[str]  # members who filled in dates and budget
    pending_members: list[str]


class Party:
    def __init__(self, admin_id: str, admin_name: str, settings: PartySettings) -> None:
        settings.validate()
        self.settings = settings
        self.admin_id = admin_id
        self.members: dict[str, Member] = {admin_id: Member(admin_id, admin_name)}
        self.options: dict[str, TripOption] = {}
        self.locked = False

    # ----- admin actions -----

    def _require_admin(self, actor_id: str) -> None:
        if actor_id != self.admin_id:
            raise PartyError("Only the admin can do this")

    def _require_open(self) -> None:
        if self.locked:
            raise PartyError("The Party is locked")

    def update_settings(self, actor_id: str, settings: PartySettings) -> None:
        """Replace the settings. Price picks that no longer exist are dropped."""
        self._require_admin(actor_id)
        self._require_open()
        settings.validate()
        old_ranges = self.settings.price_ranges
        self.settings = settings
        for m in self.members.values():
            m.price_range_picks = {
                settings.price_ranges.index(old_ranges[i])
                for i in m.price_range_picks
                if old_ranges[i] in settings.price_ranges
            }

    def add_option(self, actor_id: str, option: TripOption) -> None:
        self._require_admin(actor_id)
        self._require_open()
        if option.id in self.options:
            raise PartyError(f"Option {option.id} already exists")
        if option.kind == "package":
            if option.supplier_id not in self.settings.package_suppliers:
                raise PartyError(f"Supplier {option.supplier_id!r} is not chosen for this Party")
        elif option.kind == "self-assembled":
            if not self.settings.include_self_assembled:
                raise PartyError("This Party does not include self-assembled trips")
        else:
            raise PartyError(f"Unknown option kind {option.kind!r}")
        if option.nights != self.settings.trip_nights:
            raise PartyError(f"Option is {option.nights} nights, the Party wants {self.settings.trip_nights}")
        if not option.days() <= self.settings.window_days():
            raise PartyError("Option dates fall outside the Party's date window")
        self.options[option.id] = option

    def remove_option(self, actor_id: str, option_id: str) -> None:
        self._require_admin(actor_id)
        self._require_open()
        self.options.pop(option_id, None)
        for m in self.members.values():
            m.votes.pop(option_id, None)

    def lock(self, actor_id: str) -> None:
        self._require_admin(actor_id)
        self.locked = True

    def unlock(self, actor_id: str) -> None:
        self._require_admin(actor_id)
        self.locked = False

    # ----- member actions -----

    def join(self, member_id: str, name: str) -> Member:
        self._require_open()
        if member_id in self.members:
            return self.members[member_id]
        m = Member(member_id, name)
        self.members[member_id] = m
        return m

    def _member(self, member_id: str) -> Member:
        try:
            return self.members[member_id]
        except KeyError:
            raise PartyError(f"{member_id} is not in this Party") from None

    def set_dates(self, member_id: str, mode: DateMode, dates: set[date] | list[date]) -> None:
        self._require_open()
        m = self._member(member_id)
        dates = set(dates)
        outside = dates - self.settings.window_days()
        if outside:
            raise PartyError(f"Dates outside the window: {', '.join(sorted(d.isoformat() for d in outside))}")
        m.date_mode = mode
        m.marked_dates = dates

    def pick_price_ranges(self, member_id: str, indexes: set[int] | list[int]) -> None:
        self._require_open()
        m = self._member(member_id)
        indexes = set(indexes)
        if not indexes:
            raise PartyError("Pick at least one price range")
        bad = [i for i in indexes if not 0 <= i < len(self.settings.price_ranges)]
        if bad:
            raise PartyError(f"No such price range: {bad}")
        m.price_range_picks = indexes

    def vote(self, member_id: str, option_id: str, vote: Vote) -> None:
        self._require_open()
        m = self._member(member_id)
        if option_id not in self.options:
            raise PartyError(f"No such option {option_id}")
        m.votes[option_id] = vote

    # ----- results -----

    def free_days(self, member_id: str) -> set[date]:
        """The days in the window a member can travel, from their whitelist or blacklist."""
        m = self._member(member_id)
        window = self.settings.window_days()
        if m.date_mode is DateMode.WHITELIST:
            return m.marked_dates & window
        if m.date_mode is DateMode.BLACKLIST:
            return window - m.marked_dates
        return set()

    def _complete_members(self) -> list[Member]:
        return [m for m in self.members.values() if m.is_complete]

    def pending_members(self) -> list[str]:
        return [m.id for m in self.members.values() if not m.is_complete]

    def common_free_days(self) -> set[date]:
        members = self._complete_members()
        if not members:
            return set()
        days = self.settings.window_days()
        for m in members:
            days &= self.free_days(m.id)
        return days

    def possible_start_dates(self) -> list[date]:
        """Start dates where every member who filled in is free for the whole trip."""
        free = self.common_free_days()
        n = self.settings.trip_nights
        return sorted(
            d for d in free
            if all(d + timedelta(days=i) in free for i in range(n + 1))
        )

    def shared_price_ranges(self) -> list[PriceRange]:
        """Price ranges every member who filled in has picked."""
        members = self._complete_members()
        if not members:
            return []
        common = set.intersection(*(m.price_range_picks for m in members))
        return [self.settings.price_ranges[i] for i in sorted(common)]

    def _price_fits(self, m: Member, price: float) -> bool:
        return any(self.settings.price_ranges[i].contains(price) for i in m.price_range_picks)

    def shortlist(self, limit: int = 5) -> Shortlist:
        members = self._complete_members()
        entries = []
        for opt in self.options.values():
            days = opt.days()
            date_conf = [m.id for m in members if not days <= self.free_days(m.id)]
            budget_conf = [m.id for m in members if not self._price_fits(m, opt.price_per_person_ils)]
            fits = [m.id for m in members if m.id not in date_conf and m.id not in budget_conf]
            tally = {v: 0 for v in Vote}
            for m in self.members.values():
                if opt.id in m.votes:
                    tally[m.votes[opt.id]] += 1
            score = sum(v.value * c for v, c in tally.items())
            entries.append(ShortlistEntry(opt, fits, date_conf, budget_conf, tally, score))

        def rank(e: ShortlistEntry):
            # Most members fitting, then fewest NO votes, then vote score, then cheapest, then earliest.
            return (-len(e.fits), e.votes[Vote.NO], -e.score, e.option.price_per_person_ils, e.option.start)

        entries.sort(key=rank)
        everyone = [e for e in entries if e.fits_everyone]
        if everyone:
            chosen, all_fit = everyone, True
        else:
            # Nobody-fits-everyone fallback: the options that fit the most members.
            best = len(entries[0].fits) if entries else 0
            chosen = [e for e in entries if len(e.fits) == best and best > 0]
            all_fit = False
        return Shortlist(
            entries=chosen[:limit],
            fits_everyone=all_fit and bool(members),
            counted_members=[m.id for m in members],
            pending_members=self.pending_members(),
        )
