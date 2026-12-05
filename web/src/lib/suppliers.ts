/**
 * Package suppliers a Party admin can choose from.
 *
 * Taken from the project's list of booking sites (Israeli ski packages and
 * European lodging-plus-lift-pass packages). Sites were not re-checked when
 * this list was written.
 */

export type SupplierMarket = "israel" | "europe";

export interface Supplier {
  id: string;
  name: string;
  website: string;
  /** "israel": sells packages with flights from Israel. "europe": lodging + lift pass. */
  market: SupplierMarket;
}

export const PACKAGE_SUPPLIERS: readonly Supplier[] = [
  { id: "skideal", name: "SkiDeal", website: "skideal.co.il", market: "israel" },
  { id: "pingwin", name: "Pingwin", website: "pingwin.co.il", market: "israel" },
  { id: "issta", name: "Issta Ski", website: "issta.co.il/ski", market: "israel" },
  { id: "ophir", name: "Ophir Tours", website: "ophirtours.co.il/ski", market: "israel" },
  { id: "eshet", name: "Eshet Tours", website: "eshet.com/ski", market: "israel" },
  { id: "mona", name: "Mona Tours", website: "monatours.co.il/ski", market: "israel" },
  { id: "clubmed", name: "Club Med Israel", website: "clubmed.co.il", market: "israel" },
  { id: "snowtrex", name: "SnowTrex", website: "snowtrex.co.uk", market: "europe" },
  { id: "sunweb", name: "Sunweb", website: "sunweb.com", market: "europe" },
  { id: "esquiades", name: "Esquiades", website: "esquiades.com", market: "europe" },
  { id: "ucpa", name: "UCPA", website: "ucpa.com", market: "europe" },
  { id: "skifrance", name: "Ski France", website: "skifrance.co.uk", market: "europe" },
  { id: "pierrevacances", name: "Pierre & Vacances", website: "pierreetvacances.com", market: "europe" },
];

export const SUPPLIERS_BY_ID: ReadonlyMap<string, Supplier> = new Map(
  PACKAGE_SUPPLIERS.map((s) => [s.id, s]),
);

/** Trips can go to any European ski country; these three come first. */
export const PREFERRED_COUNTRIES = ["France", "Italy", "Austria"] as const;
