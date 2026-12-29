import { addDays, type IsoDate } from '../lib';

/**
 * Sample resort facts for the voting screen and the deal finder. Rounded, approximate
 * figures for a demo, not checked against the resorts' own sites. The snow outlook is a
 * 1-5 rating for February from typical past seasons.
 */
export interface Resort {
  id: string;
  name: string;
  area: string;
  country: string;
  villageM: number;
  topM: number;
  slopesKm: number;
  transfer: string;
  snow: 1 | 2 | 3 | 4 | 5;
  snowDetail: string;
  /** Sky colour for the illustration on each card. */
  color: string;
}

export const SNOW_LABELS = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];

const r = (id: string, name: string, area: string, country: string, villageM: number, topM: number, slopesKm: number,
  transfer: string, snow: Resort['snow'], snowDetail: string, color: string): Resort =>
  ({ id, name, area, country, villageM, topM, slopesKm, transfer, snow, snowDetail, color });

export const RESORTS: readonly Resort[] = [
  r('val-thorens', 'Val Thorens', 'Three Valleys, France', 'France', 2300, 3230, 600, 'About 2.5 h from Geneva airport', 5, 'Usually 160–220 cm at the top in February.', '#3F6E9C'),
  r('les-menuires', 'Les Menuires', 'Three Valleys, France', 'France', 1850, 2850, 600, 'About 2.5 h from Geneva airport', 4, 'Usually 120–180 cm at the top in February.', '#4A7AA6'),
  r('la-plagne', 'La Plagne', 'Paradiski, France', 'France', 1970, 3250, 425, 'About 2.5 h from Geneva airport', 4, 'Usually 130–190 cm at the top in February.', '#56789B'),
  r('tignes', 'Tignes', 'Espace Killy, France', 'France', 2100, 3456, 300, 'About 3 h from Geneva airport', 5, 'Usually 150–210 cm at the top in February.', '#36648F'),
  r('livigno', 'Livigno', 'Lombardy, Italy', 'Italy', 1816, 2797, 115, 'About 3.5 h from Milan Bergamo airport', 4, 'Usually 90–150 cm at the top in February.', '#5A6FA0'),
  r('cervinia', 'Cervinia', 'Aosta Valley, Italy', 'Italy', 2050, 3480, 360, 'About 2.5 h from Turin airport', 4, 'Usually 110–170 cm at the top in February.', '#4C6E95'),
  r('val-gardena', 'Val Gardena', 'Dolomites, Italy', 'Italy', 1236, 2518, 175, 'About 2.5 h from Verona airport', 3, 'Usually 60–110 cm at the top in February.', '#6A7FA8'),
  r('ischgl', 'Ischgl', 'Silvretta Arena, Austria', 'Austria', 1377, 2872, 239, 'About 1.5 h from Innsbruck, 2.5 h from Zurich airport', 4, 'Usually 100–170 cm at the top in February.', '#3D6A8A'),
  r('soelden', 'Sölden', 'Ötztal, Austria', 'Austria', 1377, 3340, 144, 'About 1.5 h from Innsbruck airport', 4, 'Usually 110–180 cm at the top in February.', '#46708F'),
  r('st-anton', 'St. Anton', 'Arlberg, Austria', 'Austria', 1304, 2811, 300, 'About 1.5 h from Innsbruck airport', 4, 'Usually 120–190 cm at the top in February.', '#3B5F86'),
  r('zermatt', 'Zermatt', 'Valais, Switzerland', 'Switzerland', 1620, 3883, 360, 'About 3.5 h from Geneva airport', 5, 'Usually 150–230 cm at the top in February.', '#355A80'),
  r('grandvalira', 'Grandvalira', 'Andorra', 'Andorra', 1710, 2640, 210, 'About 3 h from Barcelona airport', 3, 'Usually 70–130 cm at the top in February.', '#5F7896'),
];

export const RESORTS_BY_ID: Record<string, Resort> = Object.fromEntries(RESORTS.map((x) => [x.id, x]));
export function resortById(id: string): Resort {
  const x = RESORTS_BY_ID[id];
  if (!x) throw new Error(`Unknown resort ${id}`);
  return x;
}

/**
 * The planned last day of skiing in the 2026/27 season, as published by 29 December 2026 (resort sites,
 * Austria's tourist board, Peak Retreats, Andorran press). Resorts can move it with the snow. Not listed:
 * Zermatt, open all year, and Sölden, which only says "end of April".
 */
const LAST_SKI_DAY: Record<string, IsoDate> = {
  'val-thorens': '2027-05-02',
  'les-menuires': '2027-04-18',
  'la-plagne': '2027-04-24',
  tignes: '2027-05-02',
  livigno: '2027-05-02',
  cervinia: '2027-05-02',
  'val-gardena': '2027-04-04',
  ischgl: '2027-05-02',
  'st-anton': '2027-04-18',
  grandvalira: '2027-04-04',
};
/** From here on it is another season, whose dates are not known yet. */
const NEXT_SEASON: IsoDate = '2027-11-01';

/** Whether the resort's lifts are planned to run on every ski day of the trip, the last being the day before it ends. */
export function liftsRun(resortId: string, start: IsoDate, nights: number): boolean {
  const closes = LAST_SKI_DAY[resortId];
  const last = addDays(start, nights - 1);
  return !closes || last <= closes || last >= NEXT_SEASON;
}

export const RESORTS_BY_NAME: Record<string, Resort> = Object.fromEntries(RESORTS.map((x) => [x.name, x]));

export const altitudeText = (x: Resort) => `Village at ${x.villageM.toLocaleString('en-US')} m, slopes up to ${x.topM.toLocaleString('en-US')} m`;
export const slopesText = (x: Resort) => `About ${x.slopesKm} km of slopes`;
