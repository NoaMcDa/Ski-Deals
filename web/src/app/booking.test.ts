import { describe, expect, it } from 'vitest';
import { makeDeal, OFFERS } from './deals';
import { notBooked, orderSteps } from './booking';

const offer = (id: string) => OFFERS.find((o) => o.id === id)!;

describe('ordering a deal', () => {
  it('orders an Israeli package in one booking, plus the gear it leaves out', () => {
    const d = makeDeal(offer('skideal-vt'), '2027-02-14', 7);
    const steps = orderSteps(d, 5);
    expect(steps.map((s) => s.label)).toEqual(['SkiDeal package', 'Gear rental']);
    expect(steps[0]!.url).toBe('https://skideal.co.il');
    expect(steps[0]!.price).toBe(d.base);
    expect(notBooked(d)).toMatch(/Food/);
  });

  it('adds the flight and transfer a European package leaves out', () => {
    const d = makeDeal(offer('snowtrex-lp'), '2027-02-14', 7);
    expect(orderSteps(d, 4).map((s) => s.label)).toEqual(['SnowTrex package', 'Flight', 'Transfer', 'Gear rental']);
  });

  it('gives each part of a self-assembled trip its own link with the dates filled in', () => {
    const d = makeDeal(offer('self-lp'), '2027-02-14', 7);
    const steps = orderSteps(d, 4);
    expect(steps.map((s) => s.label)).toEqual(['Flight', 'Lodging', 'Transfer', 'Lift pass', 'Gear rental']);
    const lodging = steps.find((s) => s.label === 'Lodging')!;
    expect(lodging.url).toContain('checkin=2027-02-14');
    expect(lodging.url).toContain('checkout=2027-02-21');
    expect(lodging.url).toContain('group_adults=4');
    expect(decodeURIComponent(steps[0]!.url)).toContain('from TLV to GVA on 2027-02-14 through 2027-02-21');
    // The parts add up to the trip, apart from food, which isn't booked ahead.
    const food = d.parts.find((p) => p.label === 'Food')!.price;
    expect(steps.reduce((n, s) => n + s.price, 0) + food).toBe(d.total);
  });

  it('has a link for every resort in the catalog', () => {
    for (const o of OFFERS) {
      for (const s of orderSteps(makeDeal(o, '2027-02-14', 7), 2)) expect(s.url).toMatch(/^https:\/\/[a-z]/);
    }
  });
});
