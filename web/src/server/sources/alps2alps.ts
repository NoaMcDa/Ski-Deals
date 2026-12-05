/**
 * Alps2Alps (alps2alps.com): private airport-to-resort transfers, with an official key-less
 * public API (https://www.alps2alps.com/developers/public-api/).
 * Price meaning: the API prices a whole vehicle, not a seat. For a return trip we take the
 * vehicle's outbound + return price (`total_price`) and divide by the number of adults, so
 * pricePerPerson is one person's share of a private minivan both ways, in EUR. Only vehicles
 * that seat all adults are offered; the cheapest two are returned.
 * Endpoint: GET https://booking.alps2alps.com/api/public/v1/transfer-options (one request).
 * Airport -> resort on the first day and back on the last day, both at 12:00.
 * Val Gardena is not covered: the API has no Verona airport (the app's airport for it).
 */
import { addDays } from '../../lib';
import { getJson } from './http';
import { RESORT_AIRPORT, SourceError, type Source, type SourceOffer } from './types';

const ID = 'alps2alps';
const API = 'https://booking.alps2alps.com/api/public/v1/transfer-options';

/** Airport codes from GET /locations/search, keyed by IATA code. */
const AIRPORT: Record<string, string> = {
  GVA: 'airport-1', BGY: 'airport-38', TRN: 'airport-25', INN: 'airport-19', BCN: 'airport-79',
};

/** Resort codes from GET /locations/search, keyed by app resort id. */
const RESORT: Record<string, string> = {
  'val-thorens': 'resort-80', 'les-menuires': 'resort-77', 'la-plagne': 'resort-62', tignes: 'resort-58',
  zermatt: 'resort-256', livigno: 'resort-240', cervinia: 'resort-247',
  ischgl: 'resort-168', soelden: 'resort-175', 'st-anton': 'resort-167', grandvalira: 'resort-750',
};

interface Vehicle { vehicle_type_id: number; name: string; price: number; max_passengers: number; total_price: number; booking_url?: string }
interface Answer { outbound?: { vehicles?: Vehicle[] }; error?: { code?: string; message?: string } }

const source: Source = {
  id: ID,
  name: 'Alps2Alps',
  website: 'alps2alps.com',
  resorts: Object.keys(RESORT),
  supplies: ['transfer'],
  async search(q, ctx) {
    const to = RESORT[q.resortId];
    const from = AIRPORT[RESORT_AIRPORT[q.resortId] ?? ''];
    if (!to || !from) return [];
    const params = new URLSearchParams({
      from, to, date: q.start, time: '12:00', adults: String(q.adults), luggage: String(q.adults),
      return_date: addDays(q.start, q.nights), return_time: '12:00', currency: 'EUR',
    });
    const url = `${API}?${params}`;
    const res = await getJson<Answer>(ctx, ID, url);
    if (res.error) {
      if (res.error.code === 'ROUTE_NOT_FOUND' || res.error.code === 'UNSUPPORTED_ROUTE') return [];
      throw new SourceError(ID, res.error.message ?? res.error.code ?? 'API error');
    }
    const vehicles = res.outbound?.vehicles;
    if (!Array.isArray(vehicles)) throw new SourceError(ID, 'unexpected answer shape');
    const offers: SourceOffer[] = [];
    for (const v of vehicles) {
      if (typeof v.total_price !== 'number' || !(v.total_price > 0)) throw new SourceError(ID, 'vehicle without a price');
      if (v.max_passengers < q.adults) continue;
      offers.push({
        source: ID, ref: `${from}-${to}-${v.vehicle_type_id}`, resortId: q.resortId, start: q.start, nights: q.nights,
        title: `Private transfer, ${v.name} (return)`,
        includes: ['transfer'],
        pricePerPerson: Math.round((v.total_price / q.adults) * 100) / 100, partyPrice: v.total_price,
        currency: 'EUR',
        url: v.booking_url ?? `https://booking.alps2alps.com/booking/quick-search?${params}`,
        note: `Private vehicle for the party, both ways; price is the vehicle split between ${q.adults}.`,
      });
    }
    return offers.sort((a, b) => a.pricePerPerson - b.pricePerPerson).slice(0, 2);
  },
};
export default source;
