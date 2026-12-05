import { describe, expect, it } from 'vitest';
import { airlineOf, bookingList, liftText, sortDeals, walkMinutes, type Deal, type Part } from './deals';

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

  it('gives an estimated lift pass no link: it is bought at the resort', () => {
    const d = deal({ isPackage: false, base: 0, parts: [part('Lodging', { price: 2000, source: 'Ski France', title: 'Chalet', url: 'https://x' }), part('Lift pass', { price: 1500, source: 'Estimate', estimate: true })] });
    expect(bookingList(d).map((b) => [b.label, b.url])).toEqual([['Lodging', 'https://x'], ['Lift pass', undefined]]);
  });

  it('says how close the stay is to the slopes, in metres, in the site’s words, or not at all', () => {
    expect(liftText(deal({ liftM: 0 }), 'uk.travelski.com')).toBe('On the slopes: ski-in, ski-out');
    expect(liftText(deal({ liftM: 200 }))).toBe('200 m from the slopes or lift, about 3 min on foot');
    expect(liftText(deal({ liftM: 1000 }))).toBe('1 km from the slopes or lift, about 14 min on foot');
    expect(liftText(deal({ slopeText: 'Directly by the slopes' }), 'sunweb.co.uk')).toBe('sunweb.co.uk says: “Directly by the slopes”');
    expect(liftText(deal(), 'clubmed.co.il')).toBe('Distance to the slopes is not stated by clubmed.co.il');
    expect(walkMinutes(20)).toBe(1);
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
});
