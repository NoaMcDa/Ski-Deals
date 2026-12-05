import { describe, expect, it } from 'vitest';
import source from './skiset';
import { replay } from './testing';
import { SourceError } from './types';
import booking from './fixtures/skiset.html?raw';

const q = { resortId: 'val-thorens', start: '2027-02-14', nights: 7, adults: 2, from: 'TLV' };
const ok = '{"data":{"responsecode":200,"url":"/booking"},"success":true}';
const recorded = (page: string, set = ok) => [
  { match: '/ajaxmotor/checkmotor', body: set },
  { match: '/booking', body: page },
  { match: '/station-ski/', body: '<html></html>', setCookie: ['PHPSESSID_1=abc; path=/'] },
];

describe('skiset', () => {
  it('returns per-person adult packs for the ski days', async () => {
    const ctx = replay(recorded(booking));
    const offers = await source.search(q, ctx);
    expect(offers.map((o) => [o.title.split(':')[0], o.pricePerPerson])).toEqual([
      ['Ski rental Eco', 120], ['Ski rental Découverte', 148], ['Ski rental Sensation', 176], ['Ski rental Excellence', 208],
    ]);
    expect(offers[0]).toMatchObject({ includes: ['gear'], currency: 'EUR', start: '2027-02-14', nights: 7 });
    const post = ctx.calls.find((c) => c.method === 'POST');
    expect(post).toBeTruthy();
  });
  it('returns [] for an unsupported resort', async () => {
    expect(await source.search({ ...q, resortId: 'nowhere' }, replay([]))).toEqual([]);
  });
  it('throws SourceError when the booking page changed or the search is refused', async () => {
    await expect(source.search(q, replay(recorded('<html>nothing</html>')))).rejects.toBeInstanceOf(SourceError);
    await expect(source.search(q, replay(recorded(booking, '{"data":{"responsecode":300,"message":"motor_error_shop"}}')))).rejects.toBeInstanceOf(SourceError);
  });
});
