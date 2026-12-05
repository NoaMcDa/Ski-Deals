/** Test helper: a fetch that answers from recorded responses instead of the network. */
import type { SourceContext } from './types';

export interface Recorded {
  /** Matches when the request URL contains this text. */
  match: string;
  /** Only match this HTTP method, when given. */
  method?: string;
  status?: number;
  headers?: Record<string, string>;
  /** Extra Set-Cookie lines. */
  setCookie?: string[];
  body: string;
}

/** Answers each request with the first recorded response whose `match` is in the URL; 404 otherwise. */
export function replay(recorded: Recorded[]): SourceContext & { calls: { url: string; method: string; body: string }[] } {
  const calls: { url: string; method: string; body: string }[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : '' });
    const r = recorded.find((x) => url.includes(x.match) && (!x.method || x.method.toUpperCase() === method));
    if (!r) return new Response('not recorded', { status: 404 });
    const headers = new Headers(r.headers ?? {});
    for (const c of r.setCookie ?? []) headers.append('set-cookie', c);
    return new Response(r.body, { status: r.status ?? 200, headers });
  }) as typeof fetch;
  return { fetch: fetchFn, calls };
}
