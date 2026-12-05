/**
 * Les 3 Vallees and Val Thorens-Orelle adult lift passes, from the official Val Thorens shop
 * (ski.valthorens.com, SETAM). Les 3 Vallees itself has no shop.
 * Price: one adult, whole pass for (nights - 1) consecutive ski days starting the day after
 * the first night, in EUR. It covers the lift pass only. Not scaled by q.adults: it is per person.
 * Endpoint: POST alpiservice.valthorens.com/WebServices/rest/wcfSelecteur.svc/GetSelecteurResults,
 * one request, JSON. The token "toto" and the module ids are the shop widget's own public config.
 * The API host checks the Origin header, so it is sent. Les Menuires' own local pass is sold
 * from a bot-protected single-page shop, so only the 3 Vallees pass is returned for it.
 */
import type { IsoDate } from '../../lib';
import { getJson, browserHeaders } from './http';
import { SourceError, type Source, type SourceOffer } from './types';

const ID = 'liftpass-3vallees';
const ORIGIN = 'https://ski.valthorens.com';
const ENDPOINT = 'https://alpiservice.valthorens.com/WebServices/rest/wcfSelecteur.svc/GetSelecteurResults';
const AGE = 35; // adult band 18-74

/** Result names the shop uses, and which app resorts each pass is offered for. */
const PASSES: Record<string, { title: string; resorts: string[] }> = {
  '3 VALLEES': { title: 'Les 3 Vallees lift pass', resorts: ['val-thorens', 'les-menuires'] },
  'VAL THORENS': { title: 'Val Thorens-Orelle lift pass', resorts: ['val-thorens'] },
};

interface Result {
  strSelecteurResultName?: string;
  decPrixMax?: number;
  ostPanier?: { decTotalPrice?: number };
}

function addDays(iso: string, n: number): { iso: IsoDate; dmy: string } {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return { iso: `${y}-${m}-${day}` as IsoDate, dmy: `${day}/${m}/${y}` };
}

const source: Source = {
  id: ID,
  name: 'Les 3 Vallees lift pass',
  website: 'ski.valthorens.com',
  resorts: ['val-thorens', 'les-menuires'],
  supplies: ['liftPass'],
  async search(q, ctx) {
    if (!this.resorts.includes(q.resortId)) return [];
    const days = q.nights - 1;
    if (days < 1) return [];
    const first = addDays(q.start, 1);
    const body = {
      objSelecteurConfiguration: {
        intModule_id: 68, strModule_identif: 'selecteurrecherchesetam', strToken: 'toto',
        bytModeDeVente: 1, intPortail_id: 22, strLangue: 'EN',
      },
      objSelecteurSelection: {
        lstOstAgeSelectionByProductCategoryType: [{
          lstAgeSelection: [{ lstAges: [AGE], bytConsumerCategory_typage: 0 }],
          isDisplayEditSelection: false, intProductCategoryType_id: 0,
        }],
        booAddAssurance: false, booAddKeycard: false, booAddOtherOptionnal: false, booAddPiscine: false,
        bytValidityCategory_TypageDuree: 2, intValidityCategory_typageQte: days,
        intSelecteurOngletFiltre_id: 150, strOrderItem_ValidFrom: first.dmy,
      },
    };
    const json = await getJson<{ GetSelecteurResultsResult?: { booActionOk?: boolean; lstOstSelecteurResult?: Result[] } }>(
      ctx, ID, ENDPOINT, { method: 'POST', headers: browserHeaders({ origin: ORIGIN, accept: 'application/json' }), body },
    );
    const res = json.GetSelecteurResultsResult;
    if (!res || !Array.isArray(res.lstOstSelecteurResult)) throw new SourceError(ID, 'unexpected response shape');
    const offers: SourceOffer[] = [];
    for (const r of res.lstOstSelecteurResult) {
      const pass = PASSES[(r.strSelecteurResultName ?? '').trim().toUpperCase()];
      if (!pass || !pass.resorts.includes(q.resortId)) continue;
      const price = r.ostPanier?.decTotalPrice || r.decPrixMax;
      if (!price || !(price > 0)) continue;
      offers.push({
        source: ID,
        ref: `${r.strSelecteurResultName}-${days}d-${first.iso}`,
        resortId: q.resortId,
        start: q.start,
        nights: q.nights,
        title: `${pass.title}, ${days} days, adult`,
        includes: ['liftPass'],
        pricePerPerson: price,
        currency: 'EUR',
        url: `${ORIGIN}/en/find-your-lift-pass`,
        note: `Adult 18-74, ${days} consecutive ski days from ${first.iso}`,
      });
    }
    return offers.sort((a, b) => a.pricePerPerson - b.pricePerPerson).slice(0, 12);
  },
};

export default source;
