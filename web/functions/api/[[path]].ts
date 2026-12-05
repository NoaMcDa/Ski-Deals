/** Cloudflare Pages Function: every /api/* request goes to the shared Party API, stored in D1. */
import { handle } from '../../src/server/api';
import { D1Store, type D1Like } from '../../src/server/d1';

interface Env {
  DB: D1Like;
}

export const onRequest = async (ctx: { request: Request; env: Env }): Promise<Response> => {
  const store = new D1Store(ctx.env.DB);
  await store.ready();
  return handle(ctx.request, store);
};
