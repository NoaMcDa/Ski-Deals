/** Cloudflare Pages Function: every /api/* request goes to the shared Party API, stored in D1. */
import { handle } from '../../src/server/api';
import { D1Cache, D1Store, type D1Like } from '../../src/server/d1';
import { SOURCES } from '../../src/server/sources';

interface Env {
  DB: D1Like;
  /** Secret for the browser collector (set with `wrangler pages secret put COLLECTOR_KEY`, or in .dev.vars locally). */
  COLLECTOR_KEY?: string;
}

export const onRequest = async (ctx: { request: Request; env: Env }): Promise<Response> => {
  const store = new D1Store(ctx.env.DB);
  await store.ready();
  // The deal sources search the travel sites with this Worker's own fetch and cache answers in D1.
  return handle(ctx.request, store, { cache: new D1Cache(ctx.env.DB), sources: SOURCES, ctx: { fetch: (input, init) => fetch(input, init) },
    ...(ctx.env.COLLECTOR_KEY ? { collectorKey: ctx.env.COLLECTOR_KEY } : {}) });
};
