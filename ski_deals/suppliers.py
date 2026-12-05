"""Package suppliers a Party admin can choose from.

Taken from the project's list of booking sites (Israeli ski packages and
European lodging-plus-lift-pass packages). Sites were not re-checked when
this list was written.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class Supplier:
    id: str
    name: str
    website: str
    market: str  # "israel" (flies from Israel) or "europe" (lodging + lift pass)


PACKAGE_SUPPLIERS: tuple[Supplier, ...] = (
    Supplier("skideal", "SkiDeal", "skideal.co.il", "israel"),
    Supplier("pingwin", "Pingwin", "pingwin.co.il", "israel"),
    Supplier("issta", "Issta Ski", "issta.co.il/ski", "israel"),
    Supplier("ophir", "Ophir Tours", "ophirtours.co.il/ski", "israel"),
    Supplier("eshet", "Eshet Tours", "eshet.com/ski", "israel"),
    Supplier("mona", "Mona Tours", "monatours.co.il/ski", "israel"),
    Supplier("clubmed", "Club Med Israel", "clubmed.co.il", "israel"),
    Supplier("snowtrex", "SnowTrex", "snowtrex.co.uk", "europe"),
    Supplier("sunweb", "Sunweb", "sunweb.com", "europe"),
    Supplier("esquiades", "Esquiades", "esquiades.com", "europe"),
    Supplier("ucpa", "UCPA", "ucpa.com", "europe"),
    Supplier("skifrance", "Ski France", "skifrance.co.uk", "europe"),
    Supplier("pierrevacances", "Pierre & Vacances", "pierreetvacances.com", "europe"),
)

SUPPLIERS_BY_ID = {s.id: s for s in PACKAGE_SUPPLIERS}

# Trips can go to any European ski country; these three come first.
PREFERRED_COUNTRIES = ("France", "Italy", "Austria")
