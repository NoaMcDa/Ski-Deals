/**
 * How to order a deal: one link for a package (plus a link for each add-on it leaves out),
 * or one link for each part of a self-assembled trip. The app doesn't take payment; each
 * link opens the supplier's own site, with the dates, resort and group size filled in
 * where the site's address supports it.
 */
import type { Deal, Part } from './deals';
import { ils } from './format';

export interface OrderStep {
  key: string;
  label: string;
  /** What this booking covers. */
  covers: string;
  /** Price per person in shekels; an estimate for add-ons and self-assembled parts. */
  price: number;
  site: string;
  url: string;
}

/** The airport each resort's transfers leave from (IATA code). */
const AIRPORT: Record<string, string> = {
  'val-thorens': 'GVA', 'les-menuires': 'GVA', 'la-plagne': 'GVA', tignes: 'GVA', zermatt: 'GVA',
  livigno: 'BGY', cervinia: 'TRN', 'val-gardena': 'VRN',
  ischgl: 'INN', soelden: 'INN', 'st-anton': 'INN', grandvalira: 'BCN',
};

/** The resort's own site, where lift passes are sold. */
const RESORT_SITE: Record<string, string> = {
  'val-thorens': 'valthorens.com', 'les-menuires': 'lesmenuires.com', 'la-plagne': 'la-plagne.com', tignes: 'tignes.net',
  livigno: 'livigno.eu', cervinia: 'cervinia.it', 'val-gardena': 'valgardena.it', ischgl: 'ischgl.com',
  soelden: 'soelden.com', 'st-anton': 'stantonamarlberg.com', zermatt: 'zermatt.ch', grandvalira: 'grandvalira.com',
};

const q = encodeURIComponent;

function partStep(d: Deal, p: Part, from: string, people: number): OrderStep | null {
  const resort = d.resort;
  const airport = AIRPORT[resort.id] ?? '';
  const base = { key: p.label, price: p.price };
  switch (p.label) {
    case 'Flight':
      return {
        ...base, label: 'Flight', site: 'Google Flights',
        covers: `Return flight ${from}–${airport} for ${people}`,
        url: `https://www.google.com/travel/flights?q=${q(`Flights from ${from} to ${airport} on ${d.start} through ${d.end} for ${people} adults`)}`,
      };
    case 'Lodging':
      return {
        ...base, label: 'Lodging', site: 'Booking.com',
        covers: `${d.nights} nights in ${resort.name}, ${d.offer.lodging}`,
        url: `https://www.booking.com/searchresults.html?ss=${q(resort.name)}&checkin=${d.start}&checkout=${d.end}&group_adults=${people}&no_rooms=1`,
      };
    case 'Transfer':
      if (resort.country === 'Andorra') {
        return {
          ...base, label: 'Transfer', site: 'Google',
          covers: `Shared transfer ${airport}–${resort.name} and back`,
          url: `https://www.google.com/search?q=${q(`shared transfer Barcelona airport to ${resort.name}`)}`,
        };
      }
      return {
        ...base, label: 'Transfer', site: 'Alps2Alps',
        covers: `Shared transfer ${airport}–${resort.name} and back`,
        url: 'https://www.alps2alps.com/',
      };
    case 'Lift pass':
      return {
        ...base, label: 'Lift pass', site: RESORT_SITE[resort.id] ?? 'Resort site',
        covers: `${Math.max(1, d.nights - 1)}-day pass for ${resort.name}`,
        url: `https://www.${RESORT_SITE[resort.id] ?? ''}/`,
      };
    case 'Gear':
      return {
        ...base, label: 'Gear rental', site: 'Skiset',
        covers: `Skis, boots and helmet in ${resort.name}`,
        url: 'https://www.skiset.com/',
      };
    default:
      // Food isn't booked ahead.
      return null;
  }
}

/** What to book, in order, to take this deal. */
export function orderSteps(d: Deal, people: number, from = 'TLV'): OrderStep[] {
  const n = Math.max(1, people);
  const steps: OrderStep[] = [];
  if (d.isPackage) {
    const included = d.parts.filter((p) => p.included).map((p) => p.label.toLowerCase());
    steps.push({
      key: 'package',
      label: `${d.name} package`,
      covers: `${included.join(', ')} for ${n}`,
      price: d.base,
      site: d.website ?? d.name,
      url: `https://${d.website ?? ''}`,
    });
  }
  for (const p of d.parts) {
    if (p.included) continue;
    const s = partStep(d, p, from, n);
    if (s) steps.push(s);
  }
  return steps;
}

/** The parts nobody books ahead, like food, to mention under the links. */
export function notBooked(d: Deal): string | null {
  const food = d.parts.find((p) => p.label === 'Food' && !p.included);
  return food ? `Food isn’t booked ahead. Plan on about ${ils(food.price)} per person.` : null;
}
