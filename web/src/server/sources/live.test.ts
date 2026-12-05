/**
 * Runs one source against the real site. Skipped unless LIVE=1, so normal test runs stay offline.
 *   LIVE=1 SOURCE=clubmed npx vitest run src/server/sources/live.test.ts
 * Optional: RESORT=val-thorens START=2027-02-13 NIGHTS=7 ADULTS=2
 */
import { describe, expect, it } from 'vitest';
import type { Source } from './types';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const live = env.LIVE === '1' && !!env.SOURCE;

describe.skipIf(!live)('live source check', () => {
  it(`searches ${env.SOURCE}`, async () => {
    const mod = (await import(/* @vite-ignore */ `./${env.SOURCE}.ts`)) as { default: Source };
    const source = mod.default;
    const q = {
      resortId: env.RESORT ?? source.resorts[0] ?? 'val-thorens',
      start: env.START ?? '2027-02-13',
      nights: Number(env.NIGHTS ?? 7),
      adults: Number(env.ADULTS ?? 2),
      from: 'TLV',
    };
    const offers = await source.search(q, { fetch });
    console.log(`${source.id}: ${offers.length} offers for ${q.resortId} ${q.start} +${q.nights}`);
    for (const o of offers.slice(0, 8)) console.log(JSON.stringify(o));
    for (const o of offers) {
      expect(o.source).toBe(source.id);
      expect(o.pricePerPerson).toBeGreaterThan(0);
      expect(Number.isFinite(o.pricePerPerson)).toBe(true);
      expect(o.includes.length).toBeGreaterThan(0);
      expect(o.url).toMatch(/^https:\/\//);
      expect(o.start).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  }, 120_000);
});
