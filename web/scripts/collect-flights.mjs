/**
 * Browser collector for sources that only show prices to a real browser (Google Flights).
 * Runs outside Cloudflare, on any computer with Microsoft Edge or Chrome installed.
 *
 * It asks the server for the next search, opens the ordinary search page in the installed
 * browser, reads the result rows off the page and posts them back. One page at a time, with a
 * pause between pages like a person browsing, never a retry, and it stops at once if the site
 * shows a robot check (the server then pauses the source for a day or more).
 *
 *   COLLECTOR_KEY=... node scripts/collect-flights.mjs
 *
 * Settings (environment):
 *   API            server address, default http://127.0.0.1:8788
 *   COLLECTOR_KEY  the secret the server expects (required)
 *   SOURCE         default google-flights
 *   MAX_PAGES      most pages in one run, default 6
 *   CHANNEL        msedge (default) or chrome; Google blocks Playwright's own Chromium
 *   HEADED=1       show the browser window
 */
import { chromium } from 'playwright-core';

const API = process.env.API ?? 'http://127.0.0.1:8788';
const KEY = process.env.COLLECTOR_KEY;
const SOURCE = process.env.SOURCE ?? 'google-flights';
const MAX_PAGES = Number(process.env.MAX_PAGES ?? 6);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';

if (!KEY) {
  console.error('Set COLLECTOR_KEY to the secret the server expects.');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(path, body) {
  const res = await fetch(`${API}/api/collect/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-collector-key': KEY },
    body: JSON.stringify({ source: SOURCE, ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`server answered ${res.status}: ${data.error ?? ''}`);
  return data;
}

/** Opens one search page and returns the rows it shows, or says the site is blocking. */
async function readPage(context, job) {
  const page = await context.newPage();
  try {
    await page.goto(job.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    // Poll the page text: the page's own script policy can refuse a waitForFunction string.
    let body = '';
    for (let i = 0; i < 45; i++) {
      await page.waitForTimeout(1000);
      body = await page.innerText('body').catch(() => '');
      if (page.url().includes('/sorry') || job.blockedText.some((t) => body.includes(t))) return { blocked: true };
      if (job.readyText.some((t) => body.includes(t))) break;
    }
    await page.waitForTimeout(2500);
    const rows = await page.evaluate(job.rowsScript);
    // Keep the post small: result rows are short, and a search has a few dozen at most.
    return { rows: (Array.isArray(rows) ? rows : []).filter((r) => typeof r === 'string' && r.length < 800).slice(0, 60) };
  } catch (e) {
    return { error: `${e.name}: ${e.message}`.slice(0, 120) };
  } finally {
    await page.close();
  }
}

let browser;
try {
  for (let n = 0; n < MAX_PAGES; n++) {
    const next = await post('next', {});
    if (!next.job) {
      console.log(`Nothing to read: ${next.reason}${next.retryAt ? ` (until ${next.retryAt})` : ''}.`);
      if (next.reason !== 'too soon after the last page') break;
      await sleep(Math.max(0, Date.parse(next.retryAt) - Date.now()) + 1000);
      n--;
      continue;
    }
    browser ??= await chromium.launch({
      channel: process.env.CHANNEL ?? 'msedge', headless: process.env.HEADED !== '1',
      args: ['--disable-blink-features=AutomationControlled'],
    });
    const context = await browser.newContext({ userAgent: UA, locale: 'en-US', viewport: { width: 1280, height: 900 } });
    const read = await readPage(context, next.job);
    await context.close();
    const saved = await post('result', { key: next.job.key, ...read });
    console.log(`${next.job.q.from} to ${next.job.q.resortId}, ${next.job.q.start}: ${read.blocked ? 'robot check' : read.error ?? `${saved.offers} flights`}`);
    if (read.blocked) {
      console.log('The site is checking for robots. Stopping; the server has paused this source.');
      break;
    }
    // Wait like a person would between searches: 25 to 45 seconds.
    if (n < MAX_PAGES - 1) await sleep(25_000 + Math.random() * 20_000);
  }
} finally {
  await browser?.close();
}
