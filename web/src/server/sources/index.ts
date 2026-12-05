/** Every site the app searches for deals. Add a source here once its adapter and tests exist. */
import alps2alps from './alps2alps';
import clubmed from './clubmed';
import googleFlights from './google-flights';
import issta from './issta';
import liftpass3Vallees from './liftpass-3vallees';
import liftpassParadiski from './liftpass-paradiski';
import pierreVacances from './pierre-vacances';
import skiFrance from './ski-france';
import skideal from './skideal';
import skiset from './skiset';
import sunweb from './sunweb';
import travelski from './travelski';
import ucpa from './ucpa';
import type { Source } from './types';

export const SOURCES: readonly Source[] = [
  clubmed,
  skideal,
  issta,
  sunweb,
  ucpa,
  travelski,
  pierreVacances,
  skiFrance,
  googleFlights,
  alps2alps,
  liftpass3Vallees,
  liftpassParadiski,
  skiset,
];
