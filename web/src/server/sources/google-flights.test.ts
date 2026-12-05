import { describe, expect, it } from 'vitest';
import source, { parseRows, searchUrl } from './google-flights';
import { SourceError } from './types';

const q = { resortId: 'val-thorens', start: '2027-02-13', nights: 7, adults: 2, from: 'TLV' };

// Rows as Google Flights renders them (short form split by newlines, plus the long run-together
// form of the same result). Same shapes as the owner's price watcher tests, on the Geneva route.
const ROWS = [
  '9:45 PM\n – \n1:05 AM+1\nWizz Air\n5 hr 20 min\nTLV–GVA\nNonstop\n216 kg CO2e\n-24% emissions\n$508\nround trip',
  '7:00 AM\n – \n12:50 PM\nLufthansa\n7 hr 50 min\nTLV–GVA\n1 stop\n1 hr 35 min MUC\n283 kg CO2e\nAvg emissions\n$1,073\nround trip',
  '4:50 AM\n – \n11:40 AM\nSWISSOperated by Helvetic\n8 hr 50 min\nTLV–GVA\n1 stop\n2 hr 50 min ZRH\n361 kg CO2e\n$636\nround trip',
  "9:45 PM9:45 PM on Sat, Feb 13 – 1:05 AM+11:05 AM on Sun, Feb 14Wizz Air5 hr 20 minTLVBen Gurion Airport–GVAGeneva AirportNonstopThis price for this flight doesn't include overhead bin access.$508round trip",
  '9:45 PM\n – \n1:05 AM+1\nWizz Air\n5 hr 20 min\nTLV–GVA\nNonstop\n216 kg CO2e\n$508\nround trip', // duplicate
  '6:10 AM\n – \n9:30 AM\neasyJet\n4 hr 20 min\nTLV–LYS\nNonstop\n200 kg CO2e\n$300\nround trip', // another airport
];

describe('google-flights', () => {
  it('builds the ordinary search page address', () => {
    expect(searchUrl(q)).toBe('https://www.google.com/travel/flights?q=Flights%20to%20GVA%20from%20TLV%20on%202027-02-13%20through%202027-02-20&hl=en&curr=USD');
  });

  it('reads the rows off the page: cheapest first, duplicates and other airports dropped', () => {
    const offers = parseRows(ROWS, q);
    expect(offers.map((o) => [o.title, o.pricePerPerson, o.currency])).toEqual([
      ['Wizz Air, direct', 508, 'USD'], ['SWISS, 1 stop via ZRH', 636, 'USD'], ['Lufthansa, 1 stop via MUC', 1073, 'USD']]);
    expect(offers[0]).toMatchObject({ source: 'google-flights', resortId: 'val-thorens', start: '2027-02-13', nights: 7, includes: ['flight'] });
    expect(offers[0]!.note).toContain('no cabin bag');
    expect(offers[2]!.note).not.toContain('no cabin bag');
  });

  it('ignores list items that are not results, and unknown resorts', () => {
    expect(parseRows(['Round trip', '$500 round trip', ''], q)).toEqual([]);
    expect(parseRows(ROWS, { ...q, resortId: 'nowhere' })).toEqual([]);
  });

  it('is never called from the server', async () => {
    expect(source.browser).toBeDefined();
    await expect(source.search(q, { fetch })).rejects.toBeInstanceOf(SourceError);
  });
});
