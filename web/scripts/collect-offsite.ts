/**
 * Off-site collector: runs the sources that refuse Cloudflare's servers but answer an ordinary
 * computer (Pierre & Vacances). It asks the server which searches are wanted, runs the source's
 * own `search` here with plain `fetch`, and posts the offers back.
 *
 *   COLLECTOR_KEY=... npm run collect:offsite
 *
 * Settings (environment): API (default http://127.0.0.1:8788), COLLECTOR_KEY (required),
 * MAX_SEARCHES (default 40). A refusal from the site stops the run; the server then pauses the source.
 */
import { SOURCES } from '../src/server/sources';
import type { SearchQuery } from '../src/server/sources/types';

const API = process.env.API ?? 'http://127.0.0.1:8788';
const KEY = process.env.COLLECTOR_KEY ?? '';
const MAX = Number(process.env.MAX_SEARCHES ?? 40);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Next { job: { key: string; q: SearchQuery } | null; reason?: string; retryAt?: string }

async function post<T>(path: string, body: object): Promise<T> {
  const res = await fetch(`${API}/api/collect/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-collector-key': KEY }, body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(`server answered ${res.status}: ${data.error ?? ''}`);
  return data;
}

async function main() {
  if (!KEY) throw new Error('Set COLLECTOR_KEY to the secret the server expects.');
  for (const source of SOURCES.filter((s) => s.offsite)) {
    for (let n = 0; n < MAX; n++) {
      const next = await post<Next>('next', { source: source.id });
      if (!next.job) {
        if (next.reason === 'too soon after the last page' && next.retryAt) {
          await sleep(Math.max(0, Date.parse(next.retryAt) - Date.now()) + 500);
          n--;
          continue;
        }
        console.log(`${source.name}: nothing more to read (${next.reason ?? 'done'}${next.retryAt ? ` until ${next.retryAt}` : ''}).`);
        break;
      }
      const { key, q } = next.job;
      let result: object;
      let line: string;
      try {
        const offers = await source.search(q, { fetch: (input, init) => fetch(input, init) });
        result = { offers };
        line = `${offers.length} offers`;
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        // A 403 or 429 is the site refusing us: report it as blocked so the server pauses the source.
        const blocked = /answered (403|429)/.test(message);
        result = blocked ? { blocked: true } : { error: message };
        line = message;
        if (blocked) {
          await post('result', { source: source.id, key, ...result });
          console.log(`${source.name} ${q.resortId} ${q.start}: ${line}. Stopping; the server has paused this source.`);
          break;
        }
      }
      await post('result', { source: source.id, key, ...result });
      console.log(`${source.name} ${q.resortId} ${q.start}: ${line}`);
    }
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
