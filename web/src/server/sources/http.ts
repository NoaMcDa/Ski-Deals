/** Shared HTTP helpers for sources: browser-like headers, timeouts, and a small cookie jar. */
import { SourceError, type SourceContext } from './types';

export const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** Headers a desktop browser sends. Pass `origin` (e.g. "https://www.site.com") for API calls that check it. */
export function browserHeaders(opts: { origin?: string; lang?: string; accept?: string } = {}): Record<string, string> {
  return {
    'user-agent': USER_AGENT,
    accept: opts.accept ?? 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
    'accept-language': opts.lang ?? 'en-GB,en;q=0.9',
    ...(opts.origin ? { origin: opts.origin, referer: `${opts.origin}/` } : {}),
  };
}

const TIMEOUT_MS = 20_000;

export interface Req {
  method?: string;
  headers?: Record<string, string>;
  /** A string is sent as is; an object is sent as JSON; URLSearchParams as a form. */
  body?: string | URLSearchParams | object;
}

function build(req: Req): RequestInit {
  const headers: Record<string, string> = { ...browserHeaders(), ...(req.headers ?? {}) };
  let body: string | undefined;
  if (req.body instanceof URLSearchParams) {
    body = req.body.toString();
    headers['content-type'] ??= 'application/x-www-form-urlencoded';
  } else if (typeof req.body === 'string') {
    body = req.body;
  } else if (req.body !== undefined) {
    body = JSON.stringify(req.body);
    headers['content-type'] ??= 'application/json';
  }
  return { method: req.method ?? (body === undefined ? 'GET' : 'POST'), headers, body };
}

/** One request with a timeout. Throws SourceError on a network failure or a non-2xx answer. */
export async function request(ctx: SourceContext, source: string, url: string, req: Req = {}): Promise<Response> {
  let res: Response;
  try {
    res = await ctx.fetch(url, { ...build(req), signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    throw new SourceError(source, `no answer from ${new URL(url).host} (${e instanceof Error ? e.name : 'error'})`);
  }
  if (!res.ok) throw new SourceError(source, `${new URL(url).host} answered ${res.status}`);
  return res;
}

export async function getText(ctx: SourceContext, source: string, url: string, req: Req = {}): Promise<string> {
  return (await request(ctx, source, url, req)).text();
}

export async function getJson<T = unknown>(ctx: SourceContext, source: string, url: string, req: Req = {}): Promise<T> {
  return parseJson<T>(source, url, await getJsonText(ctx, source, url, req));
}

/** The text of a JSON answer, for a source that needs only a part of it. */
export async function getJsonText(ctx: SourceContext, source: string, url: string, req: Req = {}): Promise<string> {
  return getText(ctx, source, url, { ...req, headers: { accept: 'application/json, text/plain, */*', ...(req.headers ?? {}) } });
}

export function parseJson<T = unknown>(source: string, url: string, text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new SourceError(source, `${new URL(url).host} did not answer JSON`);
  }
}

/**
 * One array out of a large JSON text, without parsing the rest: reading a megabyte of JSON takes longer
 * than Cloudflare's free plan lets a whole request compute. Null when the key is not there exactly once
 * with an array after it; the caller then parses the whole text.
 */
export function arrayIn(text: string, key: string): unknown[] | null {
  const name = `"${key}"`;
  const at = text.indexOf(name);
  if (at < 0 || text.lastIndexOf(name) !== at) return null;
  const open = /^\s*:\s*\[/.exec(text.slice(at + name.length, at + name.length + 40));
  if (!open) return null;
  const from = at + name.length + open[0].length - 1;
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 34) { // a string: skip to its closing quote
      for (i++; i < text.length && text.charCodeAt(i) !== 34; i++) if (text.charCodeAt(i) === 92) i++;
    } else if (c === 91) depth++;
    else if (c === 93 && --depth === 0) {
      try {
        return JSON.parse(text.slice(from, i + 1)) as unknown[];
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Keeps cookies across requests and follows redirects by hand, for sites that hold the search in a session. */
export class CookieJar {
  private cookies = new Map<string, string>();
  constructor(private ctx: SourceContext, private source: string) {}

  private header(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  private store(res: Response) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const line of list) {
      const pair = line.split(';')[0] ?? '';
      const i = pair.indexOf('=');
      if (i > 0) this.cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
  }

  /** Sends the request with the jar's cookies and follows up to 5 redirects. Returns the final response. */
  async fetch(url: string, req: Req = {}): Promise<Response> {
    let next = url;
    let init = build(req);
    for (let hop = 0; hop < 6; hop++) {
      const headers = { ...(init.headers as Record<string, string>) };
      if (this.cookies.size) headers.cookie = this.header();
      let res: Response;
      try {
        res = await this.ctx.fetch(next, { ...init, headers, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch (e) {
        throw new SourceError(this.source, `no answer from ${new URL(next).host} (${e instanceof Error ? e.name : 'error'})`);
      }
      this.store(res);
      const loc = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        next = new URL(loc, next).toString();
        // After a redirect the browser re-requests with GET and no body.
        const h = { ...(init.headers as Record<string, string>) };
        delete h['content-type'];
        init = { method: 'GET', headers: h };
        continue;
      }
      if (!res.ok) throw new SourceError(this.source, `${new URL(next).host} answered ${res.status}`);
      return res;
    }
    throw new SourceError(this.source, 'too many redirects');
  }

  async text(url: string, req: Req = {}): Promise<string> {
    return (await this.fetch(url, req)).text();
  }
}

/** Parses "1 234,50", "1,234.50", "£1,234" or "₪5,400" into a number; NaN when there is none. */
export function parsePrice(raw: string): number {
  const s = raw.replace(/[^\d.,]/g, '');
  if (!s) return NaN;
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  const dec = Math.max(lastDot, lastComma);
  // A separator followed by exactly 1 or 2 digits is a decimal point; otherwise it groups thousands.
  if (dec >= 0 && s.length - dec - 1 <= 2) {
    return Number(s.slice(0, dec).replace(/[.,]/g, '') + '.' + s.slice(dec + 1));
  }
  return Number(s.replace(/[.,]/g, ''));
}
