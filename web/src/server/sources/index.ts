/**
 * Every site the app searches for deals. Add a source here once its adapter and tests exist.
 *
 * google-flights.ts carries `limits`: Google flags a network address after a few dozen plain
 * requests, so the server asks it a few times a day at most and pauses it after any refusal.
 * Kiwi.com answers every flight search, so deals never wait for Google.
 *
 * Not listed: pierre-vacances.ts. It works from Node, but the site's bot protection (Akamai)
 * answers 403 to every request from the Cloudflare Workers runtime, whatever the headers, so
 * it can only be used from a job that runs outside Workers.
 */
import alps2alps from './alps2alps';
import clubmed from './clubmed';
import googleFlights from './google-flights';
import issta from './issta';
import kiwi from './kiwi';
import liftpass3Vallees from './liftpass-3vallees';
import liftpassParadiski from './liftpass-paradiski';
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
  skiFrance,
  kiwi,
  googleFlights,
  alps2alps,
  liftpass3Vallees,
  liftpassParadiski,
  skiset,
];
