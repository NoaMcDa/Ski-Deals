/**
 * Turns the prices the sources fetched into deals: one full per-person price in shekels for
 * each package or lodging offer, with every part of the trip accounted for.
 *
 * A package covers some parts (its `includes`). Each part it leaves out is filled from the
 * cheapest live price another source gave for the same resort and week. When no source
 * covers a part (or the site did not answer), a rule-of-thumb estimate is used and the part
 * is marked as an estimate, so a reader can always tell a fetched price from a guess.
 */
import { addDays, hasExactDates, SUPPLIERS_BY_ID, type IsoDate, type PartySettings } from '../lib';
import { orderDeals, PARTS, type Deal, type HiddenStay, type Part, type PartLabel, type Quote } from '../app/deals';
import { RESORTS_BY_ID } from '../app/resorts';
import { RESORT_AIRPORT, saysOnSlopes, type Currency, type PartKey, type SearchQuery, type SourceOffer } from './sources/types';

export interface SourceMeta {
  id: string;
  name: string;
  website: string;
  supplierId?: string;
}

/** What one search returned, with the query it answered. */
export interface Batch {
  q: SearchQuery;
  offers: SourceOffer[];
}

/** Shekels per one unit of each currency. */
export type Rates = Record<Currency, number>;

const KEY: Record<PartLabel, PartKey> = {
  Flight: 'flight', Lodging: 'lodging', Transfer: 'transfer', 'Lift pass': 'liftPass', Gear: 'gear', Food: 'food',
};

/**
 * What a private transfer costs for each resort, both ways, in euros for the whole vehicle: the airport,
 * the road distance one way (approximate), and the typical price of a vehicle for up to 4 people and
 * of a larger one for up to 8. The prices are the middle of what Alps2Alps quoted for February 2027
 * when asked on 5 December 2026; a resort it never answered for (marked `byKm`) is priced at about
 * 5 euros per kilometre, which is what the others work out to. The larger vehicle had few quotes, so
 * it is the cheaper quote seen plus 30%.
 */
const TRANSFER: Record<string, { airport: string; km: number; upTo4: number; upTo8: number; byKm?: true }> = {
  'val-thorens': { airport: 'Geneva', km: 200, upTo4: 870, upTo8: 1430 },
  'les-menuires': { airport: 'Geneva', km: 190, upTo4: 560, upTo8: 1250 },
  'la-plagne': { airport: 'Geneva', km: 195, upTo4: 720, upTo8: 1200 },
  tignes: { airport: 'Geneva', km: 220, upTo4: 800, upTo8: 1350 },
  livigno: { airport: 'Milan Bergamo', km: 190, upTo4: 1440, upTo8: 2200 },
  cervinia: { airport: 'Turin', km: 120, upTo4: 700, upTo8: 1150 },
  ischgl: { airport: 'Innsbruck', km: 100, upTo4: 450, upTo8: 900 },
  soelden: { airport: 'Innsbruck', km: 85, upTo4: 440, upTo8: 640 },
  'st-anton': { airport: 'Innsbruck', km: 100, upTo4: 450, upTo8: 610 },
  'val-gardena': { airport: 'Verona', km: 190, upTo4: 950, upTo8: 1240, byKm: true },
  zermatt: { airport: 'Geneva', km: 235, upTo4: 1180, upTo8: 1530, byKm: true },
  grandvalira: { airport: 'Barcelona', km: 200, upTo4: 1000, upTo8: 1300, byKm: true },
};

/** The transfer estimate for one person, in euros, and the words that say what it is based on. */
export function transferEstimate(resortId: string, group: number): { eur: number; basis: string } | null {
  const t = TRANSFER[resortId];
  if (!t) return null;
  const people = Math.max(1, group);
  const vehicle = people <= 4 ? t.upTo4 : t.upTo8;
  return {
    eur: vehicle / people,
    basis: `Private transfer both ways, about ${t.km} km each way from ${t.airport} airport. `
      + (t.byKm ? `About €${vehicle} for the vehicle, worked out from the distance` : `Typical Alps2Alps price for February: €${vehicle} for the vehicle`)
      + `, split by ${people}. Not a live quote.`,
  };
}

/** Rules of thumb in euros per person, used only when no source gave a price for the part. */
const ESTIMATE_EUR: Record<Exclude<PartKey, 'lodging'>, (nights: number) => number> = {
  flight: () => 330, // return Tel Aviv to the Alps in ski season; Google Flights showed 281 to 353 EUR for February 2027
  transfer: () => 250, // only for a resort missing from TRANSFER above
  liftPass: (n) => 62 * Math.max(1, n - 1),
  gear: (n) => 28 * Math.max(1, n - 1),
  food: (n) => 35 * n, // groceries and a few meals out
};

const round10 = (x: number) => Math.round(x / 10) * 10;
const safeId = (s: string) => s.replace(/[^A-Za-z0-9_.-]+/g, '_').slice(0, 60);

/** `nights` is given for a trip that is not the Party's usual length, so the same stay for more or fewer nights is another deal. */
export function dealId(o: SourceOffer, nights?: number): string {
  return `${safeId(o.source)}~${safeId(o.ref)}~${nights ? `${nights}n~` : ''}${o.start.replaceAll('-', '')}`;
}

interface Priced {
  offer: SourceOffer;
  ils: number;
}

/** The stays a site showed to have no room for the group, each once, with the reason. */
export function hiddenStays(settings: PartySettings, batches: Batch[], meta: Record<string, SourceMeta>): HiddenStay[] {
  const out = new Map<string, HiddenStay>();
  for (const b of batches) {
    for (const o of b.offers) {
      const resort = RESORTS_BY_ID[o.resortId];
      const m = meta[o.source];
      if (!o.noRoom || !resort || !m || out.has(dealId(o))) continue;
      if (settings.destinationCountries.length && !settings.destinationCountries.includes(resort.country)) continue;
      if (m.supplierId ? !settings.packageSuppliers.includes(m.supplierId) : !settings.includeSelfAssembled) continue;
      out.set(dealId(o), { id: dealId(o), title: o.title, resort: resort.name, site: m.name, start: o.start, end: addDays(o.start, o.nights), why: o.noRoom });
    }
  }
  return [...out.values()].sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
}

/** Every deal for the Party's settings from the fetched batches, sorted for the deal finder. */
export function assembleDeals(
  settings: PartySettings, starts: IsoDate[], batches: Batch[], rates: Rates, meta: Record<string, SourceMeta>,
  /** How many people share the transfer vehicle. */
  group = 2,
  /** The Party's own trip length, when the deals are for a trip of another length. */
  usualNights = settings.tripNights,
): Deal[] {
  const idNights = settings.tripNights === usualNights ? undefined : settings.tripNights;
  // With a set start and end date, a stay on a neighbouring changeover day is not the trip that was asked for.
  const exact = hasExactDates(settings);
  const ils = (o: SourceOffer) => o.pricePerPerson * (rates[o.currency] ?? NaN);
  const eur = rates.EUR;
  // How many people each offer was priced for, so a card can show "total ÷ people = each".
  const sharedBy = new Map<SourceOffer, number>();
  for (const b of batches) for (const o of b.offers) sharedBy.set(o, b.q.adults);
  const quoteOf = (o: SourceOffer): Quote => {
    const n = sharedBy.get(o);
    return { currency: o.currency, perPerson: o.pricePerPerson, ...(o.partyPrice && n ? { total: o.partyPrice, sharedBy: n } : {}) };
  };
  const out: Deal[] = [];
  const seen = new Set<string>();

  for (const start of starts) {
    const week = batches.filter((b) => b.q.start === start && b.q.nights === settings.tripNights);
    for (const resort of Object.values(RESORTS_BY_ID)) {
      if (settings.destinationCountries.length && !settings.destinationCountries.includes(resort.country)) continue;
      const airport = RESORT_AIRPORT[resort.id];
      // Flights are searched once per airport, so match them by airport; everything else by resort.
      const here = week.flatMap((b) => b.offers.filter((o) =>
        o.includes.length === 1 && o.includes[0] === 'flight' ? RESORT_AIRPORT[o.resortId] === airport : o.resortId === resort.id));
      const weekEnd = addDays(start, settings.tripNights);
      // The cheapest live price for each single part.
      const cheapest = new Map<PartKey, Priced>();
      for (const o of here) {
        if (o.includes.length !== 1 || o.includes[0] === 'lodging' || meta[o.source]?.supplierId) continue;
        const p = { offer: o, ils: ils(o) };
        if (!Number.isFinite(p.ils) || p.ils <= 0) continue;
        const k = o.includes[0]!;
        const cur = cheapest.get(k);
        if (!cur || p.ils < cur.ils) cheapest.set(k, p);
      }

      // The offers a deal is built around: packages from chosen suppliers, and lodging to self-assemble.
      const perSource = new Map<string, Priced[]>();
      for (const o of here) {
        const m = meta[o.source];
        if (!m || !o.includes.includes('lodging') || o.noRoom) continue;
        // Keep stays of the Party's length, and stays one night shorter that end inside the week (some sites sell Sunday to Saturday, or Friday to Thursday).
        const shorter = o.nights === settings.tripNights - 1 && o.start >= addDays(start, -1) && addDays(o.start, o.nights) <= weekEnd;
        if (o.nights !== settings.tripNights && !shorter) continue;
        // A site asked about one day may answer with a stay starting the day before or after. When that
        // day is searched too, the stay belongs there, with that week's flight and transfer.
        if (o.start !== start && starts.includes(o.start)) continue;
        if (exact && (o.start < settings.windowStart || addDays(o.start, o.nights) > settings.windowEnd)) continue;
        if (m.supplierId ? !settings.packageSuppliers.includes(m.supplierId) : !settings.includeSelfAssembled) continue;
        const p = { offer: o, ils: ils(o) };
        if (!Number.isFinite(p.ils) || p.ils <= 0) continue;
        perSource.set(o.source, [...(perSource.get(o.source) ?? []), p]);
      }

      for (const [sourceId, list] of perSource) {
        const m = meta[sourceId]!;
        const isPackage = !!m.supplierId;
        for (const { offer: o, ils: price } of list.sort((a, b) => a.ils - b.ils)) {
          const id = dealId(o, idNights);
          if (seen.has(id)) continue;
          let complete = true;
          const parts: Part[] = PARTS.map((label) => {
            const k = KEY[label];
            if (o.includes.includes(k)) {
              // A package's parts are inside its price; self-assembled lodging carries its own price.
              return isPackage
                ? { label, included: true, price: 0, source: '', estimate: false }
                : { label, included: false, price: round10(price), source: m.name, estimate: false, title: o.title, url: o.url, quote: quoteOf(o) };
            }
            const live = cheapest.get(k);
            if (live) {
              return { label, included: false, price: round10(live.ils), source: meta[live.offer.source]?.name ?? live.offer.source,
                estimate: false, title: live.offer.title, url: live.offer.url, quote: quoteOf(live.offer) };
            }
            if (k === 'lodging' || !Number.isFinite(eur)) {
              complete = false;
              return { label, included: false, price: 0, source: '', estimate: true };
            }
            const transfer = k === 'transfer' ? transferEstimate(resort.id, group) : null;
            if (transfer) return { label, included: false, price: round10(transfer.eur * eur), source: 'Estimate', estimate: true, basis: transfer.basis };
            return { label, included: false, price: round10(ESTIMATE_EUR[k](settings.tripNights) * eur), source: 'Estimate', estimate: true };
          });
          if (!complete) continue;
          seen.add(id);
          const base = isPackage ? round10(price) : 0;
          // A shorter stay is shown on the Party's own week, with a note saying which nights it covers.
          const short = o.nights !== settings.tripNights;
          const dealStart = short ? start : o.start;
          const note = [o.note, short ? `The stay is ${o.nights} nights from ${o.start}; the other night is not in the price.` : '']
            .filter(Boolean).join(' ');
          const supplier = m.supplierId ? SUPPLIERS_BY_ID.get(m.supplierId) : undefined;
          out.push({
            id,
            offer: {
              id, source: sourceId, supplierId: m.supplierId ?? null, resortId: resort.id, title: o.title,
              lodging: o.lodging ? `${o.title}, ${o.lodging}` : o.title,
              // Answers saved before the sites' "on the slopes" wording counted still carry only the words.
              liftM: o.liftM ?? (saysOnSlopes(o.slopeText) ? 0 : null), cancelDays: null, cancelText: o.cancelText ?? 'Cancellation terms are on the site',
              url: o.url, quote: quoteOf(o), ...(note ? { note } : {}), ...(o.slopeText ? { slopeText: o.slopeText } : {}), ...(o.image ? { image: o.image } : {}), ...(o.room ? { room: o.room } : {}),
            },
            resort,
            start: dealStart,
            end: addDays(dealStart, settings.tripNights),
            nights: settings.tripNights,
            base,
            parts,
            total: base + parts.reduce((s, p) => s + p.price, 0),
            isPackage,
            kind: isPackage ? 'package' : 'self-assembled',
            name: isPackage ? (supplier?.name ?? m.name) : 'Build it yourself',
            website: isPackage ? (supplier?.website ?? m.website) : m.website,
            // The package or lodging itself plus every part booked on its own; food is not a booking.
            bookings: parts.filter((p) => !p.included && p.label !== 'Food').length + (isPackage ? 1 : 0),
            badges: [],
          });
        }
      }
    }
  }

  // With the ski-in, ski-out preference on (the default), those deals come first.
  return orderDeals(out, settings.skiInSkiOut !== false);
}
