/**
 * Package suppliers a Party admin can choose from.
 *
 * Only suppliers the app can search live are listed (see server/sources): Israeli ski
 * packages with a flight from Tel Aviv, and European lodging-plus-lift-pass packages.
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
  { id: "skideal", name: "Ski Deal", website: "skideal.co.il", market: "israel" },
  { id: "issta", name: "Issta Ski", website: "issta.co.il/ski", market: "israel" },
  { id: "clubmed", name: "Club Med Israel", website: "clubmed.co.il", market: "israel" },
  { id: "sunweb", name: "Sunweb", website: "sunweb.co.uk", market: "europe" },
  { id: "ucpa", name: "UCPA", website: "ucpa.com", market: "europe" },
  { id: "travelski", name: "Travelski", website: "uk.travelski.com", market: "europe" },
];

export const SUPPLIERS_BY_ID: ReadonlyMap<string, Supplier> = new Map(
  PACKAGE_SUPPLIERS.map((s) => [s.id, s]),
);

/** Trips can go to any European ski country; these three come first. */
export const PREFERRED_COUNTRIES = ["France", "Italy", "Austria"] as const;
