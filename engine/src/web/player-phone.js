import { $ } from './util.js';
import { P, Q } from './state.js';
import { viewOf } from './lists.js';
import { closeMenu, openMenu } from './menu.js';
import { RM_MQ, closePlayer, growPlayer, openPlayer, runMotion, showMini } from './player.js';
import { closeMore, isPhone, portraitPlayer } from './layout.js';

// ---- Phone portrait: drag to minimise (dashboard-phone-drag.md). One value p, 0 full screen, 1 the mini bar, drives the
// video (it shrinks into the mini bar's thumbnail), the details, the background, the mini bar and the tabs. The player's
// state (P.open, its history layer) always matches the motion's target and changes only at a commit (§4.3). ----
export const M = { on: false, p: 0, v: 0, target: 0, raf: 0, paint: 0, g: null, d: null };
const M_K = 380, M_Z = 0.82; // spring stiffness and damping ratio ("Balanced" on the canvas)
const mSeg = (p, a, b) => Math.max(0, Math.min(1, (p - a) / (b - a)));
const mEase = (t) => t * t * (3 - 2 * t);
/** The full video box (layout, transforms ignored) and the mini bar thumbnail it lands on. The mini bar must show. */
function mMeasure() {
  const v = $('pVideo'), t = $('mThumb').getBoundingClientRect();
  const F = { left: v.offsetLeft, top: v.offsetTop, width: v.offsetWidth, height: v.offsetHeight };
  M.g = F.width && t.width ? { F, T: t, travel: Math.max(1, t.top - F.top), tabs: $('tabs').offsetHeight || 72 } : null; // the tabs slide by their own height
  return M.g;
}
/** Start moving from `p` (or carry on from where a running motion is). False when there is nothing to move into. */
function mBegin(p) {
  if (M.on) return true;
  $('mini').hidden = false;
  if (!mMeasure()) { showMini(!P.open && !!Q.items.length); return false; }
  Object.assign(M, { on: true, p, v: 0, target: P.open ? 0 : 1 });
  $('player').classList.add('moving');
  return true;
}
function mPaint() {
  const g = M.g;
  if (!g) return;
  const p = Math.max(-0.06, Math.min(1.04, M.p)), q = Math.max(0, Math.min(1, p)), e = Math.max(0, p);
  const { F, T, travel } = g, s = 1 + (T.width / F.width - 1) * e;
  const tx = (T.left - F.left) * e, ty = travel * p, lift = Math.sin(Math.PI * q);
  const v = $('pVideo').style;
  v.transformOrigin = '0 0';
  v.transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${s.toFixed(4)})`;
  v.borderRadius = `${(8 * q / s).toFixed(1)}px`; // 8 px on screen once scaled
  v.boxShadow = lift > 0.01 ? `0 ${(10 * lift / s).toFixed(1)}px ${(30 * lift / s).toFixed(1)}px rgba(0,0,0,${(0.45 * lift).toFixed(2)})` : '';
  v.opacity = String(1 - mSeg(p, 0.95, 1)); // hands over to the mini bar's own thumbnail
  $('pLine').style.opacity = String(1 - mSeg(p, 0, 0.25));
  const l = $('pList').style;
  l.transform = `translateY(${(ty + F.height * (s - 1) + 40 * mEase(mSeg(p, 0, 0.5))).toFixed(2)}px)`;
  l.opacity = String(1 - mEase(mSeg(p, 0, 0.38)));
  $('pBg').style.opacity = String(1 - mEase(mSeg(p, 0.08, 0.8)));
  if ($('mini').hidden) $('mini').hidden = false; // openPlayer hides it; it stays while moving
  $('mini').style.opacity = String(mEase(mSeg(p, 0.62, 0.97)));
  $('tabs').style.transform = `translateY(${(g.tabs * (1 - mEase(mSeg(p, 0.55, 1)))).toFixed(1)}px)`;
}
function mPaintSoon() { if (!M.paint) M.paint = requestAnimationFrame(() => { M.paint = 0; mPaint(); }); }
/** At rest, or abandoned (rotation): clear every temporary style; the state already matches the target. */
export function mRest() {
  cancelAnimationFrame(M.raf); cancelAnimationFrame(M.paint);
  mDropFinger();
  Object.assign(M, { on: false, raf: 0, paint: 0, g: null, v: 0 });
  for (const id of ['pVideo', 'pLine', 'pList', 'pBg', 'mini', 'tabs']) {
    const st = $(id).style;
    for (const k of ['transform', 'transformOrigin', 'opacity', 'borderRadius', 'boxShadow']) st[k] = '';
  }
  const pl = $('player');
  pl.classList.remove('moving');
  if (P.open) { clearTimeout(P.idleT); pl.classList.add('idle'); showMini(false); } // controls wait for a tap
  else showMini(!!Q.items.length);
}
/** Spring to `target` from where p is, starting at velocity `v0` (p per second). */
function mSpring(target, v0 = M.v) {
  M.target = target;
  cancelAnimationFrame(M.raf);
  if (RM_MQ.matches) { mRest(); if (target === 0) runMotion([{ opacity: 0 }, { opacity: 1 }], { duration: 120 }); return; }
  M.v = v0;
  const c = 2 * Math.sqrt(M_K) * M_Z;
  let last = performance.now();
  const step = (now) => {
    const dt = Math.min(0.032, (now - last) / 1000);
    last = now;
    for (let i = 0; i < 4; i++) { const h = dt / 4, a = -M_K * (M.p - target) - c * M.v; M.v += a * h; M.p += M.v * h; }
    if (Math.abs(M.p - target) < 0.0006 && Math.abs(M.v) < 0.01) { M.p = target; mRest(); return; }
    mPaint();
    M.raf = requestAnimationFrame(step);
  };
  M.raf = requestAnimationFrame(step);
}
/** Commit: the state follows the target at once (history layer, scroll lock, focus); the picture follows the spring. */
function mCommit(target) {
  M.target = target;
  if (target === 0 && !P.open) openPlayer({ motion: false });
  else if (target === 1 && P.open) closePlayer({ motion: false });
}
/** openPlayer (tap on the mini bar, a row, Back's opposite) has committed: spring up from the mini bar. */
export function motionOpen(fromMini) {
  mDropFinger();
  if ((!M.on && (!fromMini || RM_MQ.matches)) || !mBegin(1)) { growPlayer(null); return; } // nothing to grow from: fade
  mPaint();
  mSpring(0);
}
/** closePlayer (⌄, Back, a page change) has committed: spring down into the mini bar. */
export function motionClose() {
  mDropFinger();
  if (RM_MQ.matches) { if (M.on) mRest(); return; }
  if (!mBegin(0)) return;
  mPaint();
  mSpring(1);
}
function mDropFinger() {
  const d = M.d;
  M.d = null;
  if (d?.active) { try { d.src.releasePointerCapture(d.id); } catch { /* already released */ } }
}

// ---- Phones: gestures, the mini bar, full screen, the More sheet ----
export let swipedAt = 0;
/** Swipe down (touch or pen): more than ~10 px of movement makes it a swipe, never also a tap; 60 px down closes. */
function onSwipeDown(el, fn) {
  let st = null;
  el.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') st = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
  el.addEventListener('pointermove', (e) => { if (st && e.pointerId === st.id && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 10) swipedAt = Date.now(); });
  el.addEventListener('pointerup', (e) => {
    if (!st || e.pointerId !== st.id) return;
    const dx = e.clientX - st.x, dy = e.clientY - st.y;
    st = null;
    if (dy > 60 && Math.abs(dx) < dy) { swipedAt = Date.now(); fn(); }
  });
  el.addEventListener('pointercancel', () => { st = null; });
}
export function start1() {
onSwipeDown($('pShield'), () => { if (isPhone() && !portraitPlayer()) closePlayer(); }); // portrait: drag to minimise, below
onSwipeDown($('moreSheet'), () => closeMore(true));
}
// Drag to minimise, input (dashboard-phone-drag.md §4.4): touch and pen only; nothing moves until 8 px of mostly
// vertical movement; controls, the scrubber and buttons never start a drag. Landscape keeps the swipe above.
const M_SKIP = 'button, a, input, select, textarea, [role=slider], [data-prog]';
function mCanDrag(src) {
  if (!portraitPlayer() || document.fullscreenElement || !Q.items.length) return false;
  return src === $('mini') ? !P.open || M.on : P.open || M.on;
}
function mDown(e) {
  if (e.pointerType === 'mouse' || M.d || e.target.closest(M_SKIP) || !mCanDrag(e.currentTarget)) return;
  M.d = { id: e.pointerId, src: e.currentTarget, x0: e.clientX, y0: e.clientY, active: false, samples: [] };
}
function mMove(e) {
  const d = M.d;
  if (!d || e.pointerId !== d.id) return;
  if (!d.active) {
    const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
    if (Math.hypot(dx, dy) < 8) return;
    const fromMiniAtRest = d.src === $('mini') && !M.on;
    if (Math.abs(dy) <= Math.abs(dx) || (fromMiniAtRest && dy > 0) || !mBegin(P.open ? 0 : 1)) { M.d = null; return; }
    cancelAnimationFrame(M.raf); M.raf = 0; // a re-grab stops the spring where it is
    Object.assign(d, { active: true, p0: M.p, y0: e.clientY, samples: [{ y: e.clientY, t: e.timeStamp }] });
    swipedAt = Date.now();
    clearTimeout(P.idleT);
    try { d.src.setPointerCapture(d.id); } catch { /* the pointer is gone */ }
    return;
  }
  d.samples.push({ y: e.clientY, t: e.timeStamp });
  while (d.samples.length > 2 && e.timeStamp - d.samples[0].t > 90) d.samples.shift();
  let p = d.p0 + (e.clientY - d.y0) / M.g.travel;
  if (p < 0) p = -0.06 * (1 - Math.exp(p / 0.12)); // rubber band above full screen
  if (p > 1) p = 1 + 0.04 * (1 - Math.exp(-(p - 1) / 0.08)); // and below the mini bar
  M.p = p;
  mPaintSoon();
}
/** Release: a flick decides (0.35 px/ms), else halfway; commit, then spring on at the finger's speed. */
function mRelease(v) {
  mDropFinger();
  swipedAt = Date.now();
  const target = v > 0.35 ? 1 : v < -0.35 ? 0 : M.p > 0.5 ? 1 : 0;
  const pv = M.g ? (v * 1000) / M.g.travel : 0;
  mCommit(target);
  mSpring(target, pv);
}
function mUp(e) {
  const d = M.d;
  if (!d || e.pointerId !== d.id) return;
  if (!d.active) { M.d = null; return; } // a tap: the click handlers take it
  // Speed over the last ~90 ms up to the release: a finger that stopped before lifting releases at rest.
  const recent = d.samples.filter((x) => e.timeStamp - x.t <= 90);
  const a = recent[0], b = recent[recent.length - 1];
  mRelease(recent.length > 1 && b.t > a.t && e.timeStamp - b.t < 50 ? (b.y - a.y) / (b.t - a.t) : 0);
}
/** Cancelled, capture lost, a second finger, the page hidden: settle by the halfway rule; never a tap. */
function mLost(e) {
  const d = M.d;
  if (!d || (e && e.pointerId !== d.id)) return;
  if (e?.type === 'lostpointercapture' && e.target !== d.src) return; // a child's touch capture moving to the source
  if (d.active) mRelease(0); else M.d = null;
}
export function start2() {
for (const el of [$('pShield'), $('pTop'), $('pBottom'), $('pInfo'), $('mini')]) {
  el.addEventListener('pointerdown', mDown);
  el.addEventListener('pointermove', mMove);
  el.addEventListener('pointerup', mUp);
  el.addEventListener('pointercancel', mLost);
  el.addEventListener('lostpointercapture', mLost);
}
document.addEventListener('pointerdown', (e) => { if (M.d?.active && e.pointerId !== M.d.id) mLost(); }, true);
document.addEventListener('visibilitychange', () => { if (document.hidden) mLost(); });
}
// A click right after a drag is not a tap.
// ---- Phones: press and hold a song row opens its ⋯ menu (dashboard-mobile.md §3.9), on every list and the player's
// queue. A move past 10 px (a scroll) or an early release cancels it; the click that follows a hold is swallowed, so
// the song does not also play. ----
const HOLD_MS = 500;
let hold = null, holdFired = false;
function holdEnd() { if (!hold) return; clearTimeout(hold.t); hold.row.classList.remove('holding'); hold = null; }
function holdSong(row) {
  if (row.dataset.qi !== undefined) return Q.items[Number(row.dataset.qi)];
  return viewOf(row).list?.[Number(row.dataset.i)] ?? null;
}
export function start3() {
document.addEventListener('pointerdown', (e) => {
  holdEnd();
  holdFired = false;
  if (!isPhone() || e.button > 0) return;
  const row = e.target.closest?.('.row[data-i], .row[data-qi]');
  if (!row || e.target.closest('.more, .moodb, #menu')) return;
  const h = { row, x: e.clientX, y: e.clientY, id: e.pointerId };
  h.t = setTimeout(() => {
    if (hold !== h) return;
    holdEnd();
    const s = holdSong(row);
    if (!s) return;
    holdFired = true;
    navigator.vibrate?.(10);
    closeMenu();
    openMenu(row, s);
  }, HOLD_MS);
  hold = h;
  row.classList.add('holding');
}, true);
document.addEventListener('pointermove', (e) => { if (hold && e.pointerId === hold.id && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 10) holdEnd(); }, true);
['pointerup', 'pointercancel'].forEach((ev) => document.addEventListener(ev, holdEnd, true));
addEventListener('scroll', holdEnd, true);
addEventListener('click', (e) => { if (holdFired) { holdFired = false; e.stopPropagation(); e.preventDefault(); } }, true);
document.addEventListener('contextmenu', (e) => { if (isPhone() && e.target.closest?.('.row')) e.preventDefault(); });
addEventListener('click', (e) => { if (Date.now() - swipedAt < 400 && e.target.closest?.('#player, #mini')) { e.stopPropagation(); e.preventDefault(); } }, true);
// Back during an opening drag that has not committed: the player owns no history entry, so Back does its usual job
// below; the drag ends and the player goes back into the mini bar (§4.3).
addEventListener('popstate', () => { if (M.d?.active && !P.open) { mDropFinger(); mSpring(1, 0); } });
// The address bar showing or hiding moves the mini bar: re-measure and carry on.
addEventListener('resize', () => { if (M.on && mMeasure()) mPaint(); });
$('mini').addEventListener('click', (e) => {
  if (e.target.closest('button, .mvol') || (!isPhone() && e.target.closest('.mprog'))) return;
  openPlayer();
});
}
