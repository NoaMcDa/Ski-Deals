import { describe, expect, it } from 'vitest';
import type { Party } from '../lib';
import { RESORTS } from './resorts';
import { airlineOf, bookingList, candidateStarts, dealFileName, dealMarkdown, groupStays, includedText, liftText, MAX_STARTS, money, quoteText, sortDeals, walkMinutes, type Deal, type Part } from './deals';

const part = (label: Part['label'], over: Partial<Part> = {}): Part =>
  ({ label, included: false, price: 0, source: '', estimate: false, ...over });

function deal(over: Partial<Deal> & { liftM?: number | null; slopeText?: string } = {}): Deal {
  const { liftM = null, slopeText, ...rest } = over;
  return {
    id: 'd1',
    offer: {
      id: 'd1', source: 'travelski', supplierId: 'travelski', resortId: 'les-menuires', title: 'Résidence Le Hameau',
      lodging: 'Résidence Le Hameau, apartment', liftM, cancelDays: null, cancelText: '', url: 'https://uk.travelski.com/x',
      ...(slopeText ? { slopeText } : {}),
    },
    resort: { name: 'Les Menuires', country: 'France' } as Deal['resort'],
    start: '2027-02-13', end: '2027-02-20', nights: 7, base: 3200,
    parts: [
      part('Flight', { price: 1020, source: 'Kiwi.com', title: 'LOT / Wizz Air, 1 stop out, direct back', url: 'https://www.kiwi.com/r' }),
      part('Lodging', { included: true }),
      part('Transfer', { price: 320, source: 'Estimate', estimate: true }),
      part('Lift pass', { included: true }),
      part('Gear', { included: true }),
      part('Food', { price: 700, source: 'Estimate', estimate: true }),
    ],
    total: 5240, isPackage: true, kind: 'package', name: 'Travelski', website: 'uk.travelski.com', bookings: 3, badges: [],
    ...rest,
  };
}

describe('deal details', () => {
  it('names the airline of a live flight, and nothing for an estimate or another part', () => {
    const d = deal();
    expect(airlineOf(d.parts[0]!)).toBe('LOT / Wizz Air');
    expect(airlineOf(part('Flight', { estimate: true, source: 'Estimate' }))).toBe('');
    expect(airlineOf(part('Transfer', { title: 'Private transfer, Geneva' }))).toBe('');
  });

  it('lists one booking per separate purchase, each with where to book it', () => {
    const d = deal();
    const list = bookingList(d);
    expect(list).toHaveLength(d.bookings);
    expect(list.map((b) => [b.label, b.site, b.url, b.estimate])).toEqual([
      ['Package', 'Travelski', 'https://uk.travelski.com/x', false],
      ['Flight', 'Kiwi.com', 'https://www.kiwi.com/r', false],
      ['Transfer', 'Alps2Alps', 'https://www.alps2alps.com', true],
    ]);
  });

  it('sends an estimated lift pass to the resort’s own shop, for every resort', () => {
    const d = deal({ isPackage: false, base: 0, parts: [part('Lodging', { price: 2000, source: 'Ski France', title: 'Chalet', url: 'https://x' }), part('Lift pass', { price: 1500, source: 'Estimate', estimate: true })] });
    const pass = (id: string) => bookingList({ ...d, resort: { ...d.resort, id } })[1]!;
    expect(pass('zermatt')).toMatchObject({ label: 'Lift pass', site: 'matterhornparadise.ch', estimate: true });
    for (const r of RESORTS) expect([r.id, pass(r.id).url]).toEqual([r.id, expect.stringMatching(/^https:\/\//)]);
    // A resort without a known shop gets no link: its pass is bought there.
    expect(pass('elsewhere').url).toBeUndefined();
  });

  it('says how close the stay is to the slopes, in metres, in the site’s words, or not at all', () => {
    expect(liftText(deal({ liftM: 0 }), 'uk.travelski.com')).toBe('On the slopes: ski-in, ski-out');
    expect(liftText(deal({ liftM: 200 }))).toBe('200 m from the slopes or lift, about 3 min on foot');
    expect(liftText(deal({ liftM: 1000 }))).toBe('1 km from the slopes or lift, about 14 min on foot');
    expect(liftText(deal({ slopeText: 'Directly by the slopes' }), 'sunweb.co.uk')).toBe('sunweb.co.uk says: “Directly by the slopes”');
    expect(liftText(deal(), 'clubmed.co.il')).toBe('Distance to the slopes is not stated by clubmed.co.il');
    expect(walkMinutes(20)).toBe(1);
  });

  it('shows the sum behind a per-person price: the total quoted, who shares it, the rate', () => {
    expect(quoteText({ currency: 'GBP', perPerson: 556, total: 1112, sharedBy: 2 }, 4.6934)).toBe('£1,112 for 2 people ÷ 2 = £556 each, at £1 = ₪4.69');
    expect(quoteText({ currency: 'EUR', perPerson: 40.5, total: 243, sharedBy: 6 }, 3.97)).toBe('€243 for 6 people ÷ 6 = €40.50 each, at €1 = ₪3.97');
    expect(quoteText({ currency: 'EUR', perPerson: 1490 }, 3.97)).toBe('€1,490 per person, at €1 = ₪3.97');
    expect(quoteText({ currency: 'ILS', perPerson: 5200 }, 1)).toBe('₪5,200 per person');
    expect(quoteText({ currency: 'GBP', perPerson: 556 }, undefined)).toBe('£556 per person');
    expect(money(1234.5, 'EUR')).toBe('€1,234.50');
    expect(includedText(deal())).toBe('lodging, lift pass, gear');
  });

  it('sorts by price, or by distance with unknown distances last', () => {
    const a = deal({ id: 'a', total: 5000 });
    const b = deal({ id: 'b', total: 6000, liftM: 300 });
    const c = deal({ id: 'c', total: 7000, liftM: 0 });
    const e = deal({ id: 'e', total: 5500, slopeText: 'Close to the slopes' });
    const ids = (s: Parameters<typeof sortDeals>[1]) => sortDeals([b, a, c, e], s).map((d) => d.id);
    expect(ids('recommended')).toEqual(['b', 'a', 'c', 'e']);
    expect(ids('price')).toEqual(['a', 'e', 'b', 'c']);
    expect(ids('lift')).toEqual(['c', 'b', 'e', 'a']);
  });

  it('exports a deal as a Markdown file with its price table, booking links and small print', () => {
    const d = deal({
      liftM: 0,
      parts: deal().parts.map((p) => (p.label === 'Transfer' ? { ...p, basis: 'Private transfer both ways, about 190 km each way from Geneva airport.' } : p)),
    });
    d.resort = { ...d.resort, id: 'les-menuires' } as Deal['resort'];
    d.offer.quote = { currency: 'GBP', perPerson: 640, total: 1280, sharedBy: 2 };
    d.base = 3200;
    expect(dealFileName(d)).toBe('ski-deal-les-menuires-travelski-2027-02-13.md');
    const md = dealMarkdown(d, { rates: { date: '2026-12-04', perUnit: { GBP: 5, EUR: 4 } }, people: 2, group: 2 });
    expect(md.split('\n').slice(0, 3)).toEqual([
      '# Résidence Le Hameau, Les Menuires', '',
      '**₪5,240 per person, all in** · 2027-02-13 to 2027-02-20 (7 nights) · Package from Travelski']);
    expect(md).toContain('- **Slopes:** On the slopes: ski-in, ski-out');
    expect(md).toContain('| Package (lodging, lift pass, gear) | ₪3,200 | Travelski | £1,280 for 2 people ÷ 2 = £640 each, at £1 = ₪5.00 |');
    expect(md).toContain('| Flight | ₪1,020 | Kiwi.com | LOT / Wizz Air, 1 stop out, direct back |');
    expect(md).toContain('| Transfer | ₪320 est. | Estimate | Private transfer both ways, about 190 km each way from Geneva airport. |');
    expect(md).toContain('| **Total** | **₪5,240** | | |');
    expect(md).toContain('1. **Package**: [Travelski](https://uk.travelski.com/x) (Résidence Le Hameau), ₪3,200 per person');
    expect(md).toContain('3. **Transfer**: no live price yet; look on [Alps2Alps](https://www.alps2alps.com), ₪320 est. per person');
    expect(md).toContain('at the rates of 2026-12-04');
  });

  it('groups the same stay on different dates into one card with date choices', () => {
    const a13 = deal({ id: 'a13', start: '2027-02-13', total: 5200 });
    const a14 = deal({ id: 'a14', start: '2027-02-14', total: 4900 });
    const a14again = deal({ id: 'a14b', start: '2027-02-14', total: 5100 });
    const other = deal({ id: 'b13', start: '2027-02-13', total: 5000, offer: { ...deal().offer, lodging: 'Résidence Other, studio' } });
    const withFlight = deal({ id: 'c13', start: '2027-02-13', parts: deal().parts.map((p) => (p.label === 'Flight' ? { ...p, included: true, price: 0 } : p)) });
    const stays = groupStays([a14, other, a13, a14again, withFlight]);
    expect(stays.map((s) => [s.best.id, s.options.map((o) => o.id)])).toEqual([
      ['a14', ['a13', 'a14']],
      ['b13', ['b13']],
      ['c13', ['c13']],
    ]);
  });
});

describe('start dates to search', () => {
  const party = (starts: string[], settings = {}) =>
    ({ possibleStartDates: () => [...starts], settings: { windowStart: '2027-02-01', windowEnd: '2027-02-28', tripNights: 7, ...settings } }) as unknown as Party;

  it('takes every day the group can start on, any weekday, Saturdays first', () => {
    // 13 and 20 February 2027 are Saturdays.
    const days = ['2027-02-13', '2027-02-14', '2027-02-15', '2027-02-16', '2027-02-17', '2027-02-18', '2027-02-19', '2027-02-20'];
    expect(candidateStarts(party(days))).toEqual(['2027-02-13', '2027-02-20', '2027-02-14', '2027-02-15', '2027-02-16', '2027-02-17', '2027-02-18', '2027-02-19']);
    expect(candidateStarts(party(['2027-02-15', '2027-02-16']))).toEqual(['2027-02-15', '2027-02-16']);
  });

  it('searches the whole window while nobody has filled in, up to the ceiling', () => {
    const starts = candidateStarts(party([]));
    expect(starts).toHaveLength(MAX_STARTS);
    expect(starts.slice(0, 3)).toEqual(['2027-02-06', '2027-02-13', '2027-02-20']);
    expect(starts[3]).toBe('2027-02-01');
  });
  it('searches only the dates the most people can make, when the admin chose that and no date fits all', () => {
    const best = [{ start: '2027-02-15', free: ['a', 'b'], busy: ['c'] }, { start: '2027-02-20', free: ['a', 'b'], busy: ['c'] }];
    const p = (mostPeopleDates: boolean) => ({
      possibleStartDates: () => [], bestStartDates: () => best,
      settings: { windowStart: '2027-02-01', windowEnd: '2027-02-28', tripNights: 7, mostPeopleDates },
    }) as unknown as Party;
    expect(candidateStarts(p(true))).toEqual(['2027-02-20', '2027-02-15']);
    expect(candidateStarts(p(false))).toHaveLength(MAX_STARTS);
  });
});
