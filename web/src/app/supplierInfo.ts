/** Short descriptions for the supplier picker, and which airports Israeli packages fly from. */
import { PACKAGE_SUPPLIERS, type Supplier } from '../lib';

export const SUPPLIER_DESCRIPTIONS: Record<string, string> = {
  skideal: 'Israeli ski packages with a flight',
  issta: 'Ski desk at a travel agency, with a flight',
  clubmed: 'All-inclusive with a flight: lodging, food, lift pass',
  sunweb: 'Lodging with lift pass, no flight',
  ucpa: 'All-inclusive with gear and instructors, no flight',
  travelski: 'Lodging with lift pass in French resorts, no flight',
};

/** Only Tel Aviv for now; more departure airports later. */
export const AIRPORTS = [{ code: 'TLV', city: 'Tel Aviv', name: 'Ben Gurion' }] as const;
export const COUNTRIES = ['France', 'Italy', 'Austria', 'Switzerland', 'Andorra'] as const;

/** Every European supplier, and the Israeli ones that fly from this airport (all of them fly from TLV). */
export function suppliersFor(airport: string): Supplier[] {
  return PACKAGE_SUPPLIERS.filter((s) => s.market === 'europe' || airport === 'TLV');
}
