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
//
// Before/after capture (docs/11-music/p4b-tokens-sizes.md §7.1), for changes that must not move a pixel:
//   --session=<file>      save the signed-in state after an --invite sign-in, or reuse it without a token (keep it in a
//                         scratch folder: it holds a dev-server session cookie)
//   --capture=<dir>       write computed styles (every element and its ::before / ::after) and a screenshot per viewport
//                         and state, at five web and phone viewports and the two ?screen=tv ones (each step compares its
//                         own before and after, so the TV has a baseline too; p4c-shared-components.md §7.1). States
//                         that draw rows assert their rows (and Charts each row's grid class), so an empty list can't
//                         pass as an empty diff
//   --compare=<A>,<B>     print every differing property and exit non-zero if any differ (no browser)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { base: { type: 'string', default: 'http://localhost:4174' }, invite: { type: 'string' }, headed: { type: 'boolean' }, chrome: { type: 'string' },
  session: { type: 'string' }, capture: { type: 'string' }, compare: { type: 'string' }, shots: { type: 'boolean' } } });
if (values.compare) process.exit(compareCaptures(...values.compare.split(',')));
if (!values.invite && !(values.session && fs.existsSync(values.session))) { console.log('usage: node engine/scripts/page-check.mjs --invite=<dev sign-in token> [--session=<file>] [--base URL] [--capture=<dir>] | --compare=<dirA>,<dirB>'); process.exit(2); }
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
// Capture (p4c-shared-components.md §7.1):
/** A query that matches artists, albums and songs on the dev catalog (page-search-results asserts all three). */
const SEARCH_Q = 'dil';
/** Charts' row variants, in pairs where the data picks one: Top 25 with movement or plain; Top 10 albums with or without. */
const CHART_ROWS = [['.row.g-week', '.row.g-listen.chart'], ['.row.g-walb:not(.nomv)', '.row.g-walb.nomv'], ['.row.g-mile'], ['.row.g-cart']];
const chartSeen = new Set();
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

// Sign in once, with the invite link (or a saved session); both sizes share the session.
let storageState;
if (values.invite) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/i/${values.invite}`);
  await page.waitForURL(`${BASE}/muzic/`, { timeout: 20_000 }).catch(() => {});
  storageState = await ctx.storageState();
  await ctx.close();
  if (!storageState.cookies.some((c) => /session/.test(c.name))) { console.log('Sign-in failed: no session cookie (is the token fresh and for this server?)'); process.exit(2); }
  if (values.session) fs.writeFileSync(values.session, JSON.stringify(storageState));
} else storageState = JSON.parse(fs.readFileSync(values.session, 'utf8'));

if (values.capture) { await capture(values.capture); await browser.close(); process.exit(failures.length ? 1 : 0); }

for (const [size, opts] of Object.entries(SIZES)) {
  console.log(`\n${size} (${opts.viewport.width}×${opts.viewport.height})`);
  const ctx = await browser.newContext({ ...opts, storageState });
  const page = await ctx.newPage();
  const w = watch(page, size);

  // 1. A cold open: Home painted with tiles, no errors.
  await page.goto(`${BASE}/muzic/`);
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
    await page.goto(`${BASE}/muzic/${hash}`);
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
  await page.goto(`${BASE}/muzic/`);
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
  await page.route(`${BASE}/muzic/`, async (route) => {
    docs++;
    const res = await route.fetch();
    let body = await res.text();
    if (persistent || docs === 1) body = body.replace(/\/assets\/[\w-]{12}\//g, '/assets/AAAAAAAAAAAA/');
    await route.fulfill({ response: res, body });
  });
  await page.goto(`${BASE}/muzic/`);
  if (!persistent) {
    const r = await w.painted();
    if (r && docs === 2) ok('the old version 404s, the page reloads once by itself and paints'); else fail('release', `expected one reload then Home (documents: ${docs}, painted: ${!!r})`);
  } else {
    await page.waitForTimeout(4000);
    const btn = page.getByRole('button', { name: 'Reload' });
    if (docs === 2 && await btn.isVisible()) ok('a release that keeps failing: one reload, then the Reload button, no loop'); else fail('release', `expected 2 documents and a Reload button (documents: ${docs})`);
    if (await btn.isVisible()) {
      await page.unroute(`${BASE}/muzic/`);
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
    if (rewrite) await page.route(`${BASE}/muzic/`, async (route) => { const res = await route.fetch(); await route.fulfill({ response: res, body: rewrite(await res.text()) }); });
    await page.goto(`${BASE}/muzic/`);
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

// 7. The stored catalog copy (p2-instant-open.md slice 2, §6). Runs last: it signs this browser in as a new person,
// which removes the signed-in owner's device (the stored sign-in above stops working).
console.log('\nstored catalog copy');
{
  const where = 'copy';
  /** The copy as the page stored it: description, and the catalog's length and whether it holds personal data. */
  const stored = (page) => page.evaluate(() => new Promise((ok) => {
    const r = indexedDB.open('muzic', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('meta'); r.result.createObjectStore('body'); };
    r.onerror = () => ok(null);
    r.onsuccess = () => {
      const d = r.result, tx = d.transaction(['meta', 'body']);
      const m = tx.objectStore('meta').get('copy'), b = tx.objectStore('body').get('copy');
      tx.oncomplete = async () => {
        d.close();
        if (!m.result) { ok({ meta: null }); return; }
        const text = b.result instanceof Blob ? await b.result.text() : '';
        let user = false; try { user = 'user' in JSON.parse(text); } catch { /* not JSON */ }
        ok({ meta: m.result, length: text.length, user });
      };
    };
  }));
  const waitStored = async (page, test, ms = 8000) => { const end = Date.now() + ms; for (;;) { const s = await stored(page); if (test(s)) return s; if (Date.now() > end) return s; await page.waitForTimeout(200); } };
  const meOf = (page) => page.evaluate(() => JSON.parse(document.getElementById('mz-me')?.textContent ?? 'null')?.person ?? null);
  const apiCalls = (page) => { const seen = []; page.on('request', (r) => { const u = new URL(r.url()); if (u.origin === origin && u.pathname.startsWith('/api/')) seen.push(u.pathname); }); return seen; };
  const admin = (page, p, body) => page.evaluate(async ([p, body]) => { const r = await fetch(p, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); return { status: r.status, body: await r.json().catch(() => null) }; }, [p, body]);
  const tokenOf = (link) => /\/i\/([A-Za-z0-9_-]{43})/.exec(link ?? '')?.[1];

  const ctx = await browser.newContext({ ...SIZES.desktop, storageState });
  const page = await ctx.newPage();
  const w = watch(page, where);

  // a. An open stores the catalog after its first paint: this person, role and page version; no personal data in it.
  await page.goto(`${BASE}/muzic/`);
  await w.painted();
  const owner = await meOf(page);
  const s1 = await waitStored(page, (s) => s?.meta);
  if (s1?.meta?.person === owner?.id && s1.meta.role === owner.role && s1.meta.etag && s1.length > 1000 && !s1.user) ok(`stored after the first paint (${(s1.length / 1e6).toFixed(1)} MB, ${owner.role}, no personal data)`);
  else fail(where, `copy not stored as expected: ${JSON.stringify({ meta: s1?.meta, length: s1?.length, user: s1?.user })}`);
  report(where, w);

  // b. A reopen draws Home from it: no /api/catalog. /api/state is held 150 ms, about its round trip through Funnel
  //    on the phone: from localhost it answers in ~5 ms, before the copy is read back, and the page rightly downloads.
  w.reset();
  let seen = apiCalls(page);
  await page.route(`${BASE}/api/state`, async (route) => { await new Promise((r) => setTimeout(r, 150)); await route.continue(); });
  await page.reload();
  const hit = await w.painted();
  await page.unroute(`${BASE}/api/state`);
  if (hit?.copy === 'hit' && !seen.includes('/api/catalog')) ok(`reopen from the copy (state held 150 ms): no catalog download (${hit.sinceStart} ms; ${JSON.stringify(hit.steps)})`);
  else fail(where, `reopen: copy ${hit?.copy}, API calls ${seen.join(', ')}`);
  report(where, w);

  // c. A broken copy (matching description, catalog '{}') is replaced in the same open.
  await page.evaluate(() => new Promise((ok) => { const r = indexedDB.open('muzic', 1); r.onsuccess = () => { const d = r.result, tx = d.transaction('body', 'readwrite'); tx.objectStore('body').put(new Blob(['{}']), 'copy'); tx.oncomplete = () => { d.close(); ok(); }; }; }));
  w.reset();
  seen = apiCalls(page);
  await page.route(`${BASE}/api/state`, async (route) => { await new Promise((r) => setTimeout(r, 150)); await route.continue(); });
  await page.reload();
  const inv = await w.painted();
  await page.unroute(`${BASE}/api/state`);
  const s2 = await waitStored(page, (s) => s?.length > 1000);
  if (inv?.copy === 'invalid' && seen.includes('/api/catalog') && s2?.length > 1000) ok('a broken copy: Home from the network in the same open, copy replaced');
  else fail(where, `broken copy: copy ${inv?.copy}, API calls ${seen.join(', ')}, stored length ${s2?.length}`);
  report(where, w);

  // d. Stuck storage never makes an open slower than storage turned off (medians of 3, 100 ms allowance).
  const timed = async (patch) => {
    const out = [];
    for (let i = 0; i < 3; i++) {
      const p = await ctx.newPage();
      const pw = watch(p, `${where} ${patch}`);
      await p.addInitScript((patch) => { indexedDB.open = patch === 'stuck' ? () => ({}) : () => { throw new Error('storage off'); }; }, patch);
      await p.goto(`${BASE}/muzic/`);
      const r = await pw.painted();
      out.push(r);
      report(`${where} ${patch}`, pw);
      await p.close();
    }
    return out;
  };
  const med = (rs) => rs.map((r) => r?.sinceStart ?? Infinity).sort((a, b) => a - b)[1];
  const stuck = await timed('stuck'), off = await timed('off');
  if (stuck.every((r) => r?.copy === 'late') && off.every((r) => r?.copy === 'none') && med(stuck) <= med(off) + 100) ok(`stuck storage: Home from the network, ${med(stuck)} ms vs ${med(off)} ms with storage off`);
  else fail(where, `stuck storage: copies ${stuck.map((r) => r?.copy)} / ${off.map((r) => r?.copy)}, ${med(stuck)} ms vs ${med(off)} ms`);

  // e. B redeems an invite where the owner was signed in: the owner's copy is gone before B's first read; B's own
  //    (listener) copy follows. A second owner device first, to remove B's device in f.
  const ownerInv = await admin(page, '/api/admin/invites', { personId: owner.id });
  const bInv = await admin(page, '/api/admin/invites', { name: 'Check B' });
  const ctxO = await browser.newContext({ ...SIZES.desktop });
  const pageO = await ctxO.newPage();
  await pageO.goto(`${BASE}/i/${tokenOf(ownerInv.body?.link)}`);
  await pageO.waitForURL(`${BASE}/muzic/`, { timeout: 20_000 }).catch(() => {});
  w.reset();
  seen = apiCalls(page);
  await page.goto(`${BASE}/i/${tokenOf(bInv.body?.link)}`);
  await page.waitForURL(`${BASE}/muzic/`, { timeout: 20_000 }).catch(() => {});
  const bOpen = await w.painted();
  const b = await meOf(page);
  const s3 = await waitStored(page, (s) => s?.meta?.person === b?.id);
  if (b && b.id !== owner.id && b.role === 'listener' && bOpen?.copy === 'none' && s3?.meta?.person === b.id && s3.meta.role === 'listener') ok('B signs in where the owner was: the owner copy gone before B opened; B\'s listener copy stored');
  else fail(where, `B after the owner: me ${JSON.stringify(b)}, copy ${bOpen?.copy}, stored ${JSON.stringify(s3?.meta)}`);
  report(where, w);

  // f. The owner removes B's device: B's next open is signed out, makes no API call, and leaves storage empty.
  const list = await admin(pageO, '/api/admin/people');
  const person = list.body?.people?.find((p) => p.id === b?.id);
  const dev = person?.devices?.[0]?.id;
  const rm = dev ? await admin(pageO, `/api/admin/devices/${dev}/remove`, {}) : { status: 0 };
  w.reset();
  seen = apiCalls(page);
  await page.goto(`${BASE}/muzic/`);
  await page.waitForTimeout(1500);
  const gate = await page.locator('#gate').isVisible();
  const s4 = await stored(page);
  if (rm.status === 200 && gate && seen.length === 0 && s4?.meta === null) ok('a removed device: signed out, no API call, storage empty');
  else fail(where, `removed device: remove ${rm.status}, gate ${gate}, API calls ${seen.join(', ') || 'none'}, stored ${JSON.stringify(s4?.meta)}`);
  report(where, w);

  // Tidy the dev user.db: remove the check's person.
  if (person) await admin(pageO, `/api/admin/people/${person.id}/remove`, {});
  await ctxO.close();
  await ctx.close();
}

await browser.close();
if (notes.length) console.log(`\nnotes (outside this server, not failures):\n${[...new Set(notes)].slice(0, 10).map((n) => `  • ${n}`).join('\n')}`);
console.log(failures.length ? `\nFAIL: ${failures.length} problem(s)` : '\nPASS');
process.exit(failures.length ? 1 : 0);

// ---- Before/after capture (p4b-tokens-sizes.md §7) ------------------------------------------------------------------
// A steady capture: reduced motion, fonts loaded, thumbnails and the YouTube player blocked. Each viewport asserts its
// body class first. Paths are built from ids, classes and the child index, so the same element matches across runs.
function viewports() {
  const touch = { deviceScaleFactor: 3, isMobile: true, hasTouch: true };
  const v = [
    ['web-1440', { viewport: { width: 1440, height: 900 } }, ['web']],
    ['web-1920', { viewport: { width: 1920, height: 1080 } }, ['web']],
    ['web-900', { viewport: { width: 900, height: 800 } }, ['web']],
    ['phone-390', { viewport: { width: 390, height: 844 }, ...touch }, ['phone']],
    ['phone-land', { viewport: { width: 844, height: 390 }, ...touch }, ['phone', 'land']],
    ['tv-1920', { viewport: { width: 1920, height: 1080 } }, ['tv'], '?screen=tv'],
    ['tv-960', { viewport: { width: 960, height: 540 } }, ['tv'], '?screen=tv'],
  ];
  return v;
}
function capturedProps() { return ['display', 'position', 'visibility', 'width', 'height', 'min-width', 'max-width', 'min-height', 'max-height', 'top', 'right', 'bottom', 'left',
  'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-transform', 'text-align', 'white-space', 'text-decoration-line',
  'color', 'background-color', 'background-image', 'background-size', 'background-position',
  'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
  'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
  'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius',
  'box-shadow', 'text-shadow', 'outline-style', 'outline-width', 'outline-color', 'outline-offset', 'opacity', 'zoom', 'transform', 'filter', 'backdrop-filter',
  'transition-property', 'transition-duration', 'transition-timing-function', 'transition-delay', 'animation-name', 'animation-duration',
  'flex-direction', 'flex-wrap', 'flex-grow', 'flex-shrink', 'flex-basis', 'align-items', 'justify-content', 'gap', 'row-gap', 'column-gap',
  'grid-template-columns', 'grid-template-rows', 'grid-auto-columns', 'grid-auto-rows', 'overflow-x', 'overflow-y', 'z-index', 'aspect-ratio', 'object-fit',
  'fill', 'stroke', 'stroke-width', 'content', 'mask-image', 'caret-color', 'accent-color']; }

/** Every element under body and its ::before / ::after: computed styles (deduplicated) and the box on screen. */
function snapshot(props) {
  const sigs = [], sigOf = new Map(), els = {};
  const keep = (st) => { const v = props.map((p) => st.getPropertyValue(p)); const k = v.join('\u0001'); let i = sigOf.get(k); if (i === undefined) { i = sigs.length; sigs.push(v); sigOf.set(k, i); } return i; };
  const seg = (e) => {
    if (e.id) return `#${e.id}`;
    const sib = e.parentElement ? [...e.parentElement.children].indexOf(e) : 0;
    // The first class only: later ones are often states that come and go with timing (an artist bubble's "pop").
    const cls = (e.getAttribute('class') ?? '').trim().split(/\s+/)[0];
    return `${e.tagName.toLowerCase()}${cls ? '.' + cls : ''}:${sib}`;
  };
  const r1 = (n) => Math.round(n * 10) / 10;
  const walk = (e, path) => {
    const p = e.id ? `#${e.id}` : path ? `${path} > ${seg(e)}` : seg(e);
    const b = e.getBoundingClientRect();
    els[p] = [keep(getComputedStyle(e)), `${r1(b.x)},${r1(b.y)},${r1(b.width)},${r1(b.height)}`, e.getAttribute('style') ?? ''];
    for (const pe of ['::before', '::after']) { const st = getComputedStyle(e, pe); if (st.content && st.content !== 'none' && st.content !== 'normal') els[p + pe] = [keep(st), '', '']; }
    for (const c of e.children) walk(c, p);
  };
  for (const c of document.body.children) walk(c, '');
  const b = getComputedStyle(document.body);
  els.body = [keep(b), '', ''];
  return { sigs, els, place: document.body.dataset.place ?? '', hash: location.hash };
}

async function capture(out) {
  fs.mkdirSync(out, { recursive: true });
  const blocked = /^https:\/\/(i\.ytimg\.com|www\.youtube\.com|www\.youtube-nocookie\.com|i9\.ytimg\.com)\//;
  const runOne = async ([name, opts, want, query = '']) => {
    const ctx = await browser.newContext({ ...opts, storageState, reducedMotion: 'reduce' });
    await ctx.route(blocked, (r) => r.abort());
    const page = await ctx.newPage();
    const w = watch(page, name, (u) => blocked.test(u) || /Failed to load resource/.test(u));
    const states = {};
    const settle = async () => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(700); };
    const open = async (hash) => {
      w.reset();
      await page.goto('about:blank');
      await page.goto(`${BASE}/muzic/${query}${hash}`);
      if (!(await w.painted())) fail(name, `${hash || 'Home'}: never painted`);
      await settle();
    };
    const take = async (state) => {
      const cls = await page.evaluate(() => [...document.body.classList]);
      const screens = ['web', 'phone', 'tv', 'land'].filter((c) => cls.includes(c));
      // Before slice 1 there is no body.web: "web" there means "not phone".
      const got = screens.length ? screens : cls.includes('phone') ? ['phone'] : ['web'];
      if (want.join() !== got.join()) fail(name, `${state}: body class ${got.join('+')}, expected ${want.join('+')}`);
      states[state] = await page.evaluate(snapshot, capturedProps());
      if (values.shots) await page.screenshot({ path: path.join(out, `${name}--${state}.png`) }); // pictures only on request: the compare never reads them
    };
    const PAGES_ALL = [['home', ''], ['mixer', '#/hindi/mixer/all/any'], ['search', '#/hindi/search'], ['albums', '#/hindi/albums'], ['artists', '#/hindi/artists'],
      ['charts', '#/hindi/charts'], ['history', '#/hindi/history'], ['health', '#/hindi/health'], ['people', '#/hindi/people']];
    const rowsIn = (sel) => page.evaluate((sel) => document.querySelectorAll(sel).length, sel);
    const needRows = async (state, sels) => { for (const sel of sels) if (!(await rowsIn(sel))) fail(name, `${state}: no rows match ${sel}`); };
    // Charts draws one of two rows for Top 25 and for Top 10 albums, by the data (weekly movement or not): each state
    // must draw one of each pair, and the run reports which (a variant no state reaches is proven by reading its diff).
    const chartRows = async (state) => {
      const got = await page.evaluate((pairs) => pairs.map((p) => p.filter((sel) => document.querySelector(`#screen ${sel}`))), CHART_ROWS);
      got.forEach((g, i) => { if (!g.length) fail(name, `${state}: none of ${CHART_ROWS[i].join(', ')}`); else for (const sel of g) chartSeen.add(sel); });
    };
    let album = null, artist = null;
    for (const [state, hash] of PAGES_ALL) {
      await open(hash);
      if (state === 'charts') await chartRows('page-charts');
      await take(`page-${state}`);
      if (state === 'albums') album = await page.evaluate(() => document.querySelector('#screen [data-album]')?.dataset.album ?? null);
      if (state === 'artists') artist = await page.evaluate(() => { const b = document.querySelector('#screen [data-artist]'); return b ? [b.dataset.role, b.dataset.artist] : null; });
    }
    if (album) { const i = album.indexOf('|'); await open(`#/hindi/album/${album.slice(0, i)}/${encodeURIComponent(album.slice(i + 1))}`); await take('page-album'); } else fail(name, 'no album to open');
    if (artist) { await open(`#/hindi/artist/${artist[0]}/${encodeURIComponent(artist[1])}`); await take('page-artist'); } else fail(name, 'no artist to open');
    // Rows the pages above don't draw (p4c-shared-components.md §7.1): each state asserts its rows first.
    await open(`#/hindi/search/${encodeURIComponent(SEARCH_Q)}`);
    await needRows('page-search-results', ['[data-sec="search:artists"] .row.g-artists', '[data-sec="search:albums"] .row.g-albums', '#rows .row.g-search']);
    await take('page-search-results');
    await open('#/hindi/favorites');
    await needRows('page-favorites', ['#rows .row.g-favs']);
    await take('page-favorites');
    await open('#/hindi/daily-mix');
    await needRows('page-mix', ['#rows .row.g-mix']);
    await take('page-mix');
    // D-pad focus: a key press first, so the page shows rings as it does for the remote.
    const focus = async (state, hash, sel) => {
      await open(hash);
      await page.keyboard.press('Shift');
      const ok = await page.evaluate((sel) => { const el = document.querySelector(sel); if (!el) return false; el.focus({ focusVisible: true }); return true; }, sel);
      if (!ok) { fail(name, `${state}: nothing matches ${sel}`); return; }
      await page.waitForTimeout(300);
      await take(state);
    };
    await focus('focus-row', '#/hindi/mixer/all/any', '#screen .row .play');
    await focus('focus-chip', '#/hindi/mixer/all/any', '#screen .chip');
    await focus('focus-button', '#/hindi/mixer/all/any', '#screen .acts button');
    await focus('focus-tile', '', '#screen .hrow > *');
    // The ⋯ menu on a song row.
    await open('#/hindi/mixer/all/any');
    // On the web the ⋯ shows on hover; on the phone a favourite row shows a heart instead, so take the first one shown.
    if (!want.includes('phone')) await page.locator('#screen .row').first().hover();
    const more = page.locator('#screen .row .more:visible').first();
    if (await more.count()) { await more.click(); await page.waitForTimeout(500); await take('menu'); } else fail(name, 'menu: no ⋯ button');
    // The open player: a song plays (minimised on the phone; its mini bar opens it).
    await open('#/hindi/mixer/all/any');
    await page.locator('#screen .row .play').first().click();
    await page.waitForTimeout(700);
    if (await page.evaluate(() => document.body.classList.contains('phone') && document.getElementById('player').classList.contains('off'))) { await page.locator('#mini').click(); await page.waitForTimeout(700); }
    // The film's synopsis arrives on its own (/api/film); with every viewport at once it can come after the settle time.
    await page.waitForFunction(() => document.getElementById('sOverview')?.textContent, null, { timeout: 5000 }).catch(() => {});
    await take('player');
    // Its list shown: the pulled-up playlist (web, TV, phone landscape); a portrait phone has the queue under the video.
    // The web plays into the mini bar: open the player first.
    if (await page.evaluate(() => document.getElementById('player').classList.contains('off'))) { await page.evaluate(() => document.getElementById('mExpand').click()); await page.waitForTimeout(700); }
    await page.evaluate(() => document.getElementById('pChip').click());
    await page.waitForTimeout(500);
    if (!(await page.evaluate(() => [...document.querySelectorAll('#lRows .row.g-list')].some((r) => r.getClientRects().length)))) fail(name, 'player-queue: no queue rows shown');
    await take('player-queue');
    // The phone's More sheet.
    if (want.includes('phone') && !want.includes('land')) {
      await open('');
      await page.locator('#tabs [data-tab=more]').click();
      await page.waitForTimeout(500);
      await take('more');
    }
    // Charts' other views, last: a chip choice is saved for the rest of the run.
    for (const [state, sel] of [['charts-top-q', '[data-ctop="q"]'], ['charts-alb-q', '[data-calb="q"]'], ['charts-club', '[data-cmile="club"]']]) {
      await open('#/hindi/charts');
      const chip = page.locator(`#screen ${sel}`);
      if (!(await chip.count())) { fail(name, `${state}: no ${sel} chip`); continue; }
      await chip.click();
      await page.waitForTimeout(500);
      await chartRows(state);
      await take(state);
    }
    report(name, w);
    fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify({ props: capturedProps(), states }));
    console.log(`  ${name}: ${Object.keys(states).length} states`);
    await ctx.close();
  };
  const all = viewports();
  await Promise.all(all.map(runOne)); // every viewport at once: the compare reads styles and boxes, not timings
  const unseen = CHART_ROWS.flat().filter((sel) => !chartSeen.has(sel));
  console.log(`  Charts rows drawn: ${[...chartSeen].join(', ')}${unseen.length ? `; not reached on this data (prove by reading the diff): ${unseen.join(', ')}` : ''}`);
  console.log(failures.length ? `\nCAPTURE PROBLEMS: ${failures.length}` : `\ncaptured into ${out}`);
}

/** Equal, or the same apart from numbers less than 0.5 apart (text widths wobble by a tenth between runs, adding up along a row of chips). */
function same(x, y) {
  if (x === y) return true;
  const num = /-?\d*\.?\d+(?:e-?\d+)?/g;
  if (typeof x !== 'string' || typeof y !== 'string' || x.replace(num, '#') !== y.replace(num, '#')) return false;
  const nx = x.match(num) ?? [], ny = y.match(num) ?? [];
  return nx.every((n, i) => Math.abs(Number(n) - Number(ny[i])) < 0.5);
}
/** An artist bubble's float offset (--dl) comes from the clock, so it differs on every render. */
function clockless(style) { return style.replace(/--dl:[^;]*;?/g, ''); }
function compareCaptures(a, b) {
  const GEOMETRY = ['width', 'height', 'top', 'right', 'bottom', 'left', 'grid-template-rows', 'grid-template-columns'];
  if (!a || !b) { console.log('usage: --compare=<dirA>,<dirB>'); return 2; }
  const lines = [], groups = new Map();
  let n = 0;
  const say = (l) => {
    n++;
    if (lines.length < 400) lines.push(l);
    const g = l.split(' · ').slice(0, 2).join(' · ');
    groups.set(g, (groups.get(g) ?? 0) + 1);
  };
  const files = fs.readdirSync(a).filter((f) => f.endsWith('.json'));
  if (!files.length) { console.log(`no capture in ${a}`); return 2; }
  for (const f of files) {
    const vp = f.slice(0, -5);
    if (!fs.existsSync(path.join(b, f))) { say(`${vp}: missing in ${b}`); continue; }
    const A = JSON.parse(fs.readFileSync(path.join(a, f), 'utf8')), B = JSON.parse(fs.readFileSync(path.join(b, f), 'utf8'));
    for (const [st, sa] of Object.entries(A.states)) {
      const sb = B.states[st];
      if (!sb) { say(`${vp} · ${st}: missing in ${b}`); continue; }
      if (sa.hash !== sb.hash) say(`${vp} · ${st}: address ${sa.hash} → ${sb.hash}`);
      // Health shows live server data (each capture adds its own speed records), so its boxes grow and its tables gain or
      // lose rows between runs: there only the styles of what both runs show count, not the geometry.
      const live = st === 'page-health';
      for (const [p, ea] of Object.entries(sa.els)) {
        const eb = sb.els[p];
        if (!eb) { if (!live) say(`${vp} · ${st} · ${p}: gone`); continue; }
        const va = sa.sigs[ea[0]], vb = sb.sigs[eb[0]];
        A.props.forEach((prop, i) => { if (live && GEOMETRY.includes(prop)) return; if (!same(va[i], vb[B.props.indexOf(prop)])) say(`${vp} · ${st} · ${p} · ${prop}: ${va[i]} → ${vb[B.props.indexOf(prop)]}`); });
        if (!live && !same(ea[1], eb[1])) say(`${vp} · ${st} · ${p} · box: ${ea[1]} → ${eb[1]}`);
        if (clockless(ea[2]) !== clockless(eb[2])) say(`${vp} · ${st} · ${p} · style="": ${ea[2]} → ${eb[2]}`);
      }
      if (!live) for (const p of Object.keys(sb.els)) if (!sa.els[p]) say(`${vp} · ${st} · ${p}: new`);
    }
  }
  for (const l of lines) console.log(l);
  if (n > lines.length) console.log(`… and ${n - lines.length} more`);
  if (n) console.log(`\nby viewport and state:\n${[...groups].map(([g, c]) => `  ${String(c).padStart(5)}  ${g}`).join('\n')}`);
  console.log(n ? `\nDIFFER: ${n} difference(s)` : `\nSAME: ${files.length} viewport(s), no difference`);
  return n ? 1 : 0;
}
