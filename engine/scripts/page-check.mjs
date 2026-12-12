// The browser acceptance check (docs/11-music/p4a-module-split.md §7): opens the real served page — shell, stylesheets
// and module graph — on the dev server, at a desktop and a phone size, signed in. Fails on any page error, console error
// or failed request from this server; passes when Home is painted (the page's own "Muzic speed" record of an open) with
// tiles in it. Also opens every page once, and repeats a release landing mid-open to see the recovery reload.
//
// Playwright is a tool here, not a project dependency (owner, 2026-12-11). Once, anywhere outside the repo:
//   npm i --prefix <dir> playwright
// Then, with the dev server running (pnpm music dev) and a fresh dev sign-in link's token:
//   PLAYWRIGHT_DIR=<dir> node engine/scripts/page-check.mjs --invite=<token> [--base http://localhost:4174] [--headed]
// (`--invite=<token>` with the equals sign: a token can start with '-'.)
// It drives the installed Edge (channel msedge), so no browser download is needed; --chrome <exe> picks another.
import { createRequire } from 'node:module';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { base: { type: 'string', default: 'http://localhost:4174' }, invite: { type: 'string' }, headed: { type: 'boolean' }, chrome: { type: 'string' } } });
if (!values.invite) { console.log('usage: node engine/scripts/page-check.mjs --invite <dev sign-in token> [--base URL]'); process.exit(2); }
if (/:4173\b/.test(values.base)) { console.log('4173 is production: run the check against the dev server.'); process.exit(2); }
const dir = process.env.PLAYWRIGHT_DIR;
const { chromium } = dir ? createRequire(path.join(dir, 'package.json'))('playwright') : await import('playwright');
const BASE = values.base.replace(/\/$/, '');
const origin = new URL(BASE).origin;
const browser = await chromium.launch({ headless: !values.headed, ...(values.chrome ? { executablePath: values.chrome } : { channel: 'msedge' }) });

const SIZES = { desktop: { viewport: { width: 1440, height: 900 } }, phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } };
/** Every page once (§7), by its address: a full open each time, so each module's start-up runs from the cache. */
const PAGES = [['listen', '#/hindi/mixer/all/any'], ['search', '#/hindi/search'], ['albums', '#/hindi/albums'], ['artists', '#/hindi/artists'],
  ['charts', '#/hindi/charts'], ['history', '#/hindi/history'], ['health', '#/hindi/health'], ['people', '#/hindi/people']];
const failures = [], notes = [];
const fail = (where, what) => { failures.push(`${where}: ${what}`); console.log(`  ✗ ${what}`); };
const ok = (what) => console.log(`  ✓ ${what}`);

/** A page that records every problem from this server, and resolves `painted()` on the page's own open record. */
function watch(page, where, allow = () => false) {
  const problems = [];
  let paints = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    const url = m.location()?.url ?? '';
    if (m.type() === 'error' && (!url || url.startsWith(origin)) && !allow(m.text())) problems.push(`console error: ${m.text()}`);
    if (m.type() === 'info' && m.text().startsWith('Muzic speed')) { try { paints.push(JSON.parse(m.text().slice('Muzic speed '.length))); } catch { /* not ours */ } }
  });
  // ERR_ABORTED is a request cut off by leaving the page (the check navigates on); an answer >= 400 still fails below.
  page.on('requestfailed', (r) => { if (r.failure()?.errorText === 'net::ERR_ABORTED') return; if (r.url().startsWith(origin) && !allow(r.url())) problems.push(`request failed: ${r.url()} ${r.failure()?.errorText}`); else if (!r.url().startsWith(origin)) notes.push(`${where}: outside request failed: ${r.url().slice(0, 90)} ${r.failure()?.errorText}`); });
  page.on('response', (r) => { if (r.url().startsWith(origin) && r.status() >= 400 && !allow(r.url())) problems.push(`HTTP ${r.status()}: ${r.url()}`); });
  return {
    problems,
    reset() { paints = []; },
    async painted(ms = 20_000) {
      const end = Date.now() + ms;
      while (!paints.some((p) => p.kind === 'open')) { if (Date.now() > end) return null; await page.waitForTimeout(100); }
      return paints.find((p) => p.kind === 'open');
    },
  };
}
const report = (where, w) => { for (const p of w.problems.splice(0)) fail(where, p); };

// Sign in once, with the invite link; both sizes share the session.
let storageState;
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/i/${values.invite}`);
  await page.waitForURL(`${BASE}/`, { timeout: 20_000 }).catch(() => {});
  storageState = await ctx.storageState();
  await ctx.close();
  if (!storageState.cookies.some((c) => /session/.test(c.name))) { console.log('Sign-in failed: no session cookie (is the token fresh and for this server?)'); process.exit(2); }
}

for (const [size, opts] of Object.entries(SIZES)) {
  console.log(`\n${size} (${opts.viewport.width}×${opts.viewport.height})`);
  const ctx = await browser.newContext({ ...opts, storageState });
  const page = await ctx.newPage();
  const w = watch(page, size);

  // 1. A cold open: Home painted with tiles, no errors.
  await page.goto(`${BASE}/`);
  const rec = await w.painted();
  if (!rec) fail(size, 'Home never painted (no open record within 20 s)');
  else {
    const tiles = await page.evaluate(() => document.querySelectorAll('.hrow > *').length);
    if (tiles > 0) ok(`Home painted with ${tiles} tiles in ${rec.sinceStart} ms (script started at ${rec.page?.script ?? '?'} ms)`); else fail(size, 'Home painted but has no tiles');
    const place = await page.evaluate(() => document.body.dataset.place);
    if (place !== 'home') fail(size, `opened on "${place}", not Home`);
  }
  report(size, w);

  // 2. A second open: every file from the cache.
  w.reset();
  const fromNet = [];
  const onResp = async (r) => { if (r.url().includes('/assets/') && !(r.request().redirectedFrom()) && !(await r.request().response())?.fromServiceWorker?.()) { const t = r.request().timing(); fromNet.push([r.url(), r.status(), t.responseStart]); } };
  page.on('response', onResp);
  await page.reload();
  const rec2 = await w.painted();
  page.off('response', onResp);
  if (rec2) ok(`reopened in ${rec2.sinceStart} ms (${fromNet.length} asset answers seen)`); else fail(size, 'reopen never painted');
  report(size, w);

  // 3. Every page once.
  for (const [place, hash] of PAGES) {
    w.reset();
    await page.goto('about:blank'); // a hash change alone is no new open
    await page.goto(`${BASE}/${hash}`);
    const r = await w.painted();
    await page.waitForTimeout(400);
    const shown = await page.evaluate(() => document.body.dataset.place);
    // The phone's Search start is the search box over an empty screen, by design (renderSearchStart).
    const filled = await page.evaluate((p) => (p === 'search' && document.body.classList.contains('phone') ? document.getElementById('q')?.getClientRects().length ?? 0 : (document.getElementById('screen')?.textContent ?? '').trim().length), place);
    if (!r) fail(size, `${place}: never painted`);
    else if (shown !== place) fail(size, `${place}: opened "${shown}" instead`);
    else if (!filled) fail(size, `${place}: empty screen`);
    else ok(`${place} opened`);
    report(size, w);
  }

  // 4. A click path through the page-wide handlers: Home, then a Home tile's list, then Back.
  w.reset();
  await page.goto(`${BASE}/`);
  await w.painted();
  const tile = page.locator('.hrow > *').first();
  if (await tile.count()) {
    await tile.click();
    await page.waitForTimeout(600);
    const after = await page.evaluate(() => location.hash);
    if (after && after !== '#/hindi' && after !== '#/telugu') ok(`a Home tile opens its page (${after})`); else fail(size, `a Home tile click did nothing (${after})`);
    await page.goBack();
    await page.waitForTimeout(600);
  }
  report(size, w);
  await ctx.close();
}

// 5. A release between the shell and its files (§6): the first shell names a version the server no longer has.
console.log('\nrelease mid-open');
for (const persistent of [false, true]) {
  const ctx = await browser.newContext({ ...SIZES.desktop, storageState });
  const page = await ctx.newPage();
  const w = watch(page, 'release', (u) => u.includes('/assets/AAAAAAAAAAAA/') || /Failed to load resource/.test(u));
  let docs = 0;
  await page.route(`${BASE}/`, async (route) => {
    docs++;
    const res = await route.fetch();
    let body = await res.text();
    if (persistent || docs === 1) body = body.replace(/\/assets\/[\w-]{12}\//g, '/assets/AAAAAAAAAAAA/');
    await route.fulfill({ response: res, body });
  });
  await page.goto(`${BASE}/`);
  if (!persistent) {
    const r = await w.painted();
    if (r && docs === 2) ok('the old version 404s, the page reloads once by itself and paints'); else fail('release', `expected one reload then Home (documents: ${docs}, painted: ${!!r})`);
  } else {
    await page.waitForTimeout(4000);
    const btn = page.getByRole('button', { name: 'Reload' });
    if (docs === 2 && await btn.isVisible()) ok('a release that keeps failing: one reload, then the Reload button, no loop'); else fail('release', `expected 2 documents and a Reload button (documents: ${docs})`);
    if (await btn.isVisible()) {
      await page.unroute(`${BASE}/`);
      await btn.click();
      const r = await w.painted();
      if (r) ok('Reload opens the current release'); else fail('release', 'Reload did not bring the page back');
    }
  }
  report('release', w);
  await ctx.close();
}

// 6. Identity in the page (p2-instant-open.md slice 1): a signed-in open needs no /api/me; a signed-out page shows the
// gate with no API call; an "unknown" page falls back to /api/me and opens as before.
console.log('\nidentity in the page');
{
  const apiCalls = (page) => { const seen = []; page.on('request', (r) => { const u = new URL(r.url()); if (u.origin === origin && u.pathname.startsWith('/api/')) seen.push(u.pathname); }); return seen; };
  const cases = [
    ['signed in', storageState, null],
    ['signed out', undefined, null],
    ['unknown', storageState, (body) => body.replace(/<script id="mz-me" type="application\/json">[^<]*<\/script>/, '<script id="mz-me" type="application/json">{"unknown":true}</script>')],
  ];
  for (const [name, state, rewrite] of cases) {
    const ctx = await browser.newContext({ ...SIZES.desktop, ...(state ? { storageState: state } : {}) });
    const page = await ctx.newPage();
    const w = watch(page, `identity ${name}`);
    const seen = apiCalls(page);
    if (rewrite) await page.route(`${BASE}/`, async (route) => { const res = await route.fetch(); await route.fulfill({ response: res, body: rewrite(await res.text()) }); });
    await page.goto(`${BASE}/`);
    if (name === 'signed out') {
      await page.waitForTimeout(1500);
      const gate = await page.locator('#gate').isVisible();
      if (gate && seen.length === 0) ok('signed out: the gate at once, no API call'); else fail('identity', `signed out: gate ${gate}, API calls ${seen.join(', ') || 'none'}`);
    } else {
      const r = await w.painted();
      const me = seen.includes('/api/me'), state = seen.includes('/api/state');
      if (!r) fail('identity', `${name}: Home never painted`);
      else if (name === 'signed in' && !me && state) ok(`signed in: Home painted with no /api/me (${seen.join(', ')})`);
      else if (name === 'unknown' && me && state) ok('unknown: falls back to /api/me, then opens as before');
      else fail('identity', `${name}: API calls ${seen.join(', ')}`);
    }
    report(`identity ${name}`, w);
    await ctx.close();
  }
}

await browser.close();
if (notes.length) console.log(`\nnotes (outside this server, not failures):\n${[...new Set(notes)].slice(0, 10).map((n) => `  • ${n}`).join('\n')}`);
console.log(failures.length ? `\nFAIL: ${failures.length} problem(s)` : '\nPASS');
process.exit(failures.length ? 1 : 0);
