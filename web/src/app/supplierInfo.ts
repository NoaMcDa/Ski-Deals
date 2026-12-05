/** Short descriptions for the supplier picker, and which airports Israeli packages fly from. */
import { PACKAGE_SUPPLIERS, type Supplier } from '../lib';

export const SUPPLIER_DESCRIPTIONS: Record<string, string> = {
  skideal: 'Israeli ski packages',
  pingwin: 'Israeli ski packages',
  issta: 'Ski desk at a travel agency',
  ophir: 'Ski desk at a travel agency',
  eshet: 'Ski desk at a travel agency',
  mona: 'Ski desk at a travel agency',
  clubmed: 'All-inclusive: lodging, food, lift pass, lessons',
  snowtrex: 'Lodging with lift pass across the Alps',
  sunweb: 'Lodging, lift pass almost always included',
  esquiades: 'Lodging with lift pass',
  ucpa: 'All-inclusive with gear and instructors, budget',
  skifrance: 'Apartments and chalets in French resorts',
  pierrevacances: 'Apartments in resort residences',
};

/** Only Tel Aviv for now; more departure airports later. */
export const AIRPORTS = [{ code: 'TLV', city: 'Tel Aviv', name: 'Ben Gurion' }] as const;
export const COUNTRIES = ['France', 'Italy', 'Austria', 'Switzerland', 'Andorra'] as const;

/** Every European supplier, and the Israeli ones that fly from this airport (all of them fly from TLV). */
export function suppliersFor(airport: string): Supplier[] {
  return PACKAGE_SUPPLIERS.filter((s) => s.market === 'europe' || airport === 'TLV');
}
