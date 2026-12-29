import { describe, expect, it } from 'vitest';
import source from './skideal';
import { SourceError } from './types';
import { replay } from './testing';
import body from './fixtures/skideal.json?raw';

// Recorded 5 Dec 2026 for Val Thorens (site 1715), trimmed to 3 hotels and their February rows.
const q = { resortId: 'val-thorens', start: '2027-02-07', nights: 7, adults: 2, from: 'TLV' };
const rec = { match: 'vacation-query-packages', body };

describe('skideal', () => {
  it('parses the nearest weekly departure per hotel, cheapest first', async () => {
    const ctx = replay([rec]);
    const offers = await source.search(q, ctx);
    expect(offers.map((o) => [o.title, o.pricePerPerson, o.start])).toEqual([
      ['SnowPick', 1699, '2027-02-06'],
      ['Kashmir', 2799, '2027-02-06'],
      ['Le Val Thorens', 2899, '2027-02-06'],
    ]);
    expect(offers[0]).toMatchObject({
      source: 'skideal', ref: '35897', nights: 7, currency: 'EUR', lodging: 'apartment',
      includes: ['flight', 'transfer', 'lodging', 'liftPass'], url: 'https://www.skideal.co.il/hotel/snowpick/',
    });
    expect(offers[0]!.note).toContain('3 sharing the apartment, not 2');
    expect(offers[1]).toMatchObject({ lodging: 'hotel, breakfast', includes: ['flight', 'transfer', 'lodging', 'liftPass'] });
    expect(offers[2]).toMatchObject({ lodging: 'hotel, half board', includes: ['flight', 'transfer', 'lodging', 'liftPass', 'food'] });
    expect(offers[2]!.note).toBe('"From" price per person, based on 2 sharing.');
    expect(ctx.calls).toHaveLength(1);
    const form = new URLSearchParams(ctx.calls[0]!.body);
    expect(form.get('sites')).toBe('1715');
    expect(JSON.parse(form.get('date')!)).toEqual({ start: '2027-02-04T22:00:00.000Z', end: '2027-02-08T22:00:00.000Z' });
  });

  it('asks for midnight in Israel after the clocks change too', async () => {
    const ctx = replay([rec]);
    await source.search({ ...q, start: '2027-04-10' }, ctx);
    const form = new URLSearchParams(ctx.calls[0]!.body);
    expect(JSON.parse(form.get('date')!)).toEqual({ start: '2027-04-07T21:00:00.000Z', end: '2027-04-11T21:00:00.000Z' });
  });

  it('returns [] when no departure is within a day, or for a resort it does not sell', async () => {
    expect(await source.search({ ...q, start: '2027-02-13' }, replay([rec]))).toEqual([]);
    expect(await source.search({ ...q, nights: 4 }, replay([rec]))).toEqual([]);
    expect(await source.search({ ...q, resortId: 'zermatt' }, replay([]))).toEqual([]);
  });

  it('throws SourceError on a broken response', async () => {
    await expect(source.search(q, replay([{ ...rec, body: '{"status":200,"data":{}}' }]))).rejects.toBeInstanceOf(SourceError);
    await expect(source.search(q, replay([{ ...rec, body: body.replace(/hotel-packages-modal-60/g, 'x') }]))).rejects.toBeInstanceOf(SourceError);
    await expect(source.search(q, replay([{ ...rec, body: 'x', status: 403 }]))).rejects.toBeInstanceOf(SourceError);
  });
});
