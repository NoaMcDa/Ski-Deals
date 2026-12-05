/** Exchange rates to shekels, from the European Central Bank's daily rates (frankfurter.dev, free, no key). */
import { getJson } from './http';
import { SourceError, type Currency, type SourceContext } from './types';

export interface RatesInfo {
  /** The day the rates are from. */
  date: string;
  /** Shekels per one unit of each currency. */
  perUnit: Record<Currency, number>;
  /** True when the live rates could not be fetched and the built-in ones were used. */
  fallback: boolean;
}

/** Used only if the rate service is down. ECB rates of 4 December 2026. */
export const FALLBACK_RATES: RatesInfo = {
  date: '2026-12-04',
  perUnit: { ILS: 1, EUR: 3.5488, GBP: 4.2545, USD: 3.2856, CHF: 3.8478 },
  fallback: true,
};

export async function fetchRates(ctx: SourceContext): Promise<RatesInfo> {
  const d = await getJson<{ date?: string; rates?: Record<string, number> }>(
    ctx, 'fx', 'https://api.frankfurter.dev/v1/latest?base=EUR&symbols=ILS,GBP,USD,CHF');
  const r = d.rates;
  const ils = r?.ILS;
  if (!r || !ils || !r.GBP || !r.USD || !r.CHF || !d.date) throw new SourceError('fx', 'rates missing from the answer');
  // The service quotes each currency per euro; turn that into shekels per unit.
  return { date: d.date, perUnit: { ILS: 1, EUR: ils, GBP: ils / r.GBP, USD: ils / r.USD, CHF: ils / r.CHF }, fallback: false };
}
