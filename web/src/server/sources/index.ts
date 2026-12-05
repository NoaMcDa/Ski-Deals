/**
 * Every site the app searches for deals. Add a source here once its adapter and tests exist.
 *
 * Not listed: google-flights.ts. Google answers a few dozen plain requests and then flags the
 * whole network address as "unusual traffic", which also blocks ordinary browser use of Google
 * Flights from that address for a while. Do not turn it on without a plan for that; Kiwi.com
 * supplies flights instead.
 *
 * Not listed: pierre-vacances.ts. It works from Node, but the site's bot protection (Akamai)
 * answers 403 to every request from the Cloudflare Workers runtime, whatever the headers, so
 * it can only be used from a job that runs outside Workers.
 */
import alps2alps from './alps2alps';
import clubmed from './clubmed';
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
  alps2alps,
  liftpass3Vallees,
  liftpassParadiski,
  skiset,
];
