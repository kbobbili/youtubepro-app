import { box, titleBand } from '../ui/box.js';
import { BADGE } from '../ui/icons.js';
import { appSwitch, rememberApp } from '../ui/apps.js';
import { applyScreen, PHONE_MQ } from '../ui/screen.js';
import { myIdentity, signedOut, signinHooks, startSignin } from '../ui/signin.js';

// Moviez's frame (docs/kapps-paths.md §4): built from shared parts only. Its own small rail (web) or tabs (phone) with
// the shared look, the switch, and one Home box outline. No catalog, no player, no API beyond sign-in. Films: step 3.

const $ = (id) => document.getElementById(id);
const NAME = 'Movie<span class="z">z</span>';
const HOME = (n) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/></svg>`;

rememberApp('moviez');
signinHooks({ name: 'Moviez', home: '/moviez/' });
$('app').innerHTML = `<nav id="rail" aria-label="Main">
  <div class="brand">${BADGE(38, 'mk1')}<span class="lbl">${NAME}</span></div>
  <div class="apps" id="apps" role="group" aria-label="Apps">${appSwitch('moviez')}</div>
  <div class="places"><button data-place="home" aria-label="Home" aria-current="page">${HOME(20)}<span class="lbl">Home</span></button></div>
</nav>
<main id="main"><div class="wrap">
  <header class="pbar">${BADGE(37, 'mk2')}<span class="pname">${NAME}</span><div class="papps" role="group" aria-label="Apps">${appSwitch('moviez', true)}</div></header>
  <div id="screen"></div>
</div></main>
<nav id="tabs" aria-label="Main"><button data-tab="home" aria-current="page">${HOME(22)}Home</button></nav>`;

applyScreen();
PHONE_MQ.addEventListener('change', applyScreen);
// The rail opens while keyboard or D-pad focus is in it, or on a click on the strip itself (as Muzic's: no hover).
const rail = $('rail');
rail.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) document.body.classList.add('rail-open'); });
rail.addEventListener('focusout', () => setTimeout(() => { if (!rail.contains(document.activeElement)) document.body.classList.remove('rail-open'); }, 0));
rail.addEventListener('click', (e) => { if (!e.target.closest('button, a')) document.body.classList.toggle('rail-open'); });

startSignin(async () => {
  let id = myIdentity();
  if (id.kind === 'unknown') {
    try { const r = await fetch('/api/me', { cache: 'no-store' }); if (r.status === 401) id = { kind: 'signed-out' }; } catch { /* offline: the frame anyway */ }
  }
  if (id.kind === 'signed-out') { signedOut(); return; }
  $('screen').innerHTML = box({ sec: 'home', label: 'Home', head: titleBand({ t: 'Films' }) });
});
