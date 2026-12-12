import { $, ACCENT, MOODC, TAGC, compact, esc, fmtT, moodColor, thumb, thumbUrl, yearSpan } from './util.js';
import { LS, ME, P, Q, S, SECS, V, isOwner, lang, vidIndex } from './state.js';
import { queueKeyOf } from './core/person.js';
import { albumKey, credit, filmYear, moodCell, moodName, remember } from './lists.js';
import { COUNTER, LISTEN, favBtn, isFav, paintHearts } from './favorites.js';
import { closeMenu, moodBusy, moodK, moodNotSaved } from './menu.js';
import { M, motionClose, motionOpen, swipedAt } from './player-phone.js';
import { closeMore, dropLayer, isPhone, portraitPlayer, pushLayer } from './layout.js';
import { byKey, fkey, focusEl, focusPage, focusQuiet, keyNav } from './remote.js';
import { ICON_HEART_FILL } from './ui/icons.js';
import { groupHead, row } from './ui/row.js';

export function start1() {

// =====================================================================================================================
// Player: YouTube IFrame API, full window; Q is the queue snapshot, saved in localStorage
// =====================================================================================================================
window.onYouTubeIframeAPIReady = () => { if (P.want && !P.yt) createPlayer(); };
}
function createPlayer() {
  P.yt = new YT.Player('ytHost', {
    width: '100%', height: '100%', host: 'https://www.youtube-nocookie.com',
    playerVars: { autoplay: 0, controls: 0, rel: 0, playsinline: 1, iv_load_policy: 3, disablekb: 1, fs: 0, cc_load_policy: 0, origin: location.origin },
    events: {
      onReady: () => { P.ytReady = true; applyVol(); applyWant(); },
      onStateChange: (e) => {
        const st = e.data;
        
        syncIndex();
        COUNTER.state(st, P.yt.getCurrentTime?.() || 0, P.yt.getDuration?.() || 0, P.yt.getVideoData?.()?.video_id);
        P.playing = st === 1 || st === 3;
        if (st === 1) { P.started = true; P.fails = 0; $('pMsg').hidden = true; noCaptions(); applyVol(true); }
        document.body.classList.toggle('playing', P.playing);
        // Cover YouTube's big play button before a song starts (unstarted, ended, cued, buffering before it starts). Never
        // while paused: the paused frame stays (user, 2026-12-06).
        document.body.classList.toggle('vcover', st === -1 || st === 0 || st === 5 || (st === 3 && !P.started));
        if ('mediaSession' in navigator) navigator.mediaSession.playbackState = P.playing ? 'playing' : st === 2 ? 'paused' : navigator.mediaSession.playbackState;
        if (st === 0) onEnded();
      },
      onApiChange: noCaptions,
      onError: (e) => onPlayError(e.data),
      onAutoplayBlocked: () => { P.playing = false; document.body.classList.remove('playing'); },
    },
  });
}
/** No captions: the cropped frame (see #ytHost) cuts them off at the window's bottom edge, and these songs don't need them.
 *  unloadModule is undocumented; if YouTube drops it, captions come back but nothing breaks. */
function noCaptions() { try { P.yt.unloadModule('captions'); P.yt.unloadModule('cc'); } catch { /* best-effort */ } }
// ---- Phones: the queue lives in the player as its own playlist (background playback, dashboard-mobile.md §3.8) ----
// The player moves to the next song by itself, so playback continues with the phone locked or the browser in the
// background, where the page's own scripts are throttled and may not start a video. A queue of up to WIN songs is held
// whole and loops in the player; a longer one is held WIN songs at a time, from BACK songs before the playing one, and
// the page loads the next window when the last song of one ends. P.win maps player index k to queue index
// (start + k) mod n; P.pend ignores the player's index until it reaches the song just asked for.
const WIN = 200, BACK = 10;
// Phones and tablets only: a laptop browser keeps a background tab playing anyway, and a playlist makes YouTube draw its
// own play / previous / next over the video on every play or pause (2026-12-06, user), so laptops load one song at a time.
const BG_QUEUE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
function loadAt(i, start, autoplay) {
  P.want = { i, start, autoplay };
  if (!window.YT?.Player) return; // the API calls onYouTubeIframeAPIReady when it arrives
  if (!P.yt) createPlayer(); else if (P.ytReady) applyWant();
}
function applyWant() {
  const w = P.want;
  P.want = null;
  const n = Q.items.length;
  if (!w || !n) return;
  const i = Math.min(w.i, n - 1);
  if (!BG_QUEUE) { // one song at a time; the page starts the next one (onEnded)
    P.win = null; P.pend = null;
    const one = { videoId: Q.items[i].videoId, startSeconds: w.start || 0 };
    if (w.autoplay) P.yt.loadVideoById(one); else P.yt.cueVideoById(one);
    return;
  }
  const win = n <= WIN ? { start: 0, len: n } : { start: (i - BACK + n) % n, len: WIN };
  P.win = { ...win, items: Q.items };
  const k = (i - win.start + n) % n;
  P.pend = { k, t: Date.now() };
  const arg = { playlist: Array.from({ length: win.len }, (_, j) => Q.items[(win.start + j) % n].videoId), index: k, startSeconds: w.start || 0 };
  P.yt.setLoop(n <= WIN);
  if (w.autoplay) P.yt.loadPlaylist(arg); else P.yt.cuePlaylist(arg);
}
/** The player's playlist index for queue index i, or -1 when i is not in the loaded window (or near its far edge). */
function winIndex(i) {
  const w = P.win, n = Q.items.length;
  if (!w || w.items !== Q.items || !P.ytReady) return -1;
  const k = (i - w.start + n) % n;
  if (w.len === n) return k;
  return k >= 1 && k < w.len - 1 ? k : -1;
}
/** Follow the player when it moves on by itself (song ended, skipped a blocked video, lock-screen Next). */
function syncIndex() {
  const w = P.win, n = Q.items.length;
  if (!w || w.items !== Q.items || !n) return;
  const k = P.yt.getPlaylistIndex?.();
  if (!(k >= 0) || k >= w.len) return;
  if (P.pend) {
    if (k !== P.pend.k && Date.now() - P.pend.t < 8000) return; // still the previous song's events
    P.pend = null;
  }
  const qi = (w.start + k) % n;
  if (qi === Q.index) return;
  const vid = P.yt.getVideoData?.()?.video_id;
  if (vid && vid !== Q.items[qi].videoId) return;
  
  COUNTER.moved(Q.items[qi], qi, n, Date.now(), P.yt.getCurrentTime?.() || 0, P.yt.getDuration?.() || 0, P.yt.getPlayerState?.() === 1);
  Q.index = qi;
  P.started = false; P.savedPos = 0;
  renderNow();
  saveQueue();
}
/** A song ended. The player continues on its own except after the last song of a window; the timer catches a player
 *  that stalls instead of moving on. */
let endT = 0;
function onEnded() {
  const w = P.win;
  if (!w) { step(1); return; } // one song at a time (laptops)
  if (w.items === Q.items && w.len < Q.items.length && P.yt.getPlaylistIndex?.() === w.len - 1) { step(1); return; }
  clearTimeout(endT);
  const at = Q.index;
  endT = setTimeout(() => { if (Q.index === at && P.yt.getPlayerState?.() === 0) step(1); }, 4000);
}
/** 101/150: the owner refused embedding; 100: removed; 2/5: bad ID or HTML5 error. Skip, but stop after one full failed pass. */
function onPlayError(code) {
  const s = Q.items[Q.index];
  if (!s) return;
  P.fails++;
  if (P.fails >= Q.items.length) {
    P.playing = false; document.body.classList.remove('playing');
    $('pMsg').textContent = 'Nothing in this list can play here';
    $('pMsg').hidden = false;
    toast('Nothing in this list can play here');
    return;
  }
  toast(`Skipped: ${s.song}, can't play here`);
  const at = Q.index;
  syncIndex(); // the player may already have moved past the blocked song
  if (Q.index === at) playAt(at + 1, true, !portraitPlayer());
}
export function startQueue(list, i, o) {
  if (!list.length) return;
  if (o.recipe) remember(o.recipe, o.label, o.color, o.shuffle);
  Object.assign(Q, { items: list.slice(), index: Math.max(0, i), label: o.label, color: o.color ?? ACCENT, shuffle: !!o.shuffle, grouped: !!o.grouped && !o.shuffle, recipe: o.recipe ?? null });
  P.fails = 0;
  $('pMsg').hidden = true;
  renderQueueList();
  playAt(Q.index, true);
  // Every screen plays in place: the full player opens only on request (phones: a tap on the mini bar; audio first,
  // user 2026-12-08). An open player stays open. Recent gaining this queue redraws Home's root only, through
  // LISTEN.startRecent's own redraw request (favorites.js): no page draw here (p5-lighter-drawing.md slice 4).
}
/** `wake`: show the video controls (not for a pick from the portrait queue, dashboard-mobile.md §3.6). */
export function playAt(i, autoplay = true, wake = true) {
  const n = Q.items.length;
  if (!n) return;
  
  Q.index = ((i % n) + n) % n;
  COUNTER.start(Q.items[Q.index], Q.index, n); // the song that was playing settles
  P.started = false; P.savedPos = 0;
  const k = autoplay ? winIndex(Q.index) : -1;
  if (k >= 0) { P.want = null; P.pend = { k, t: Date.now() }; P.yt.playVideoAt(k); } // already in the player's playlist
  else loadAt(Q.index, 0, autoplay);
  renderNow();
  saveQueue();
  if (wake) activity();
}
export const step = (d) => { if (Q.items.length) { P.fails = 0; playAt(Q.index + d, true); } };
export function toggle() {
  if (!P.yt || !P.ytReady || !Q.items.length) return;
  if (!$('pMsg').hidden) { P.fails = 0; $('pMsg').hidden = true; }
  if (P.playing) P.yt.pauseVideo(); else P.yt.playVideo();
}
// ---- Volume (laptops and monitors; phones use their side buttons): level and mute remembered in mc.vol ----
const VOL = (() => {
  try { const v = JSON.parse(localStorage.getItem(LS.vol) || 'null'); if (v && Number.isFinite(v.v)) return { v: Math.max(0, Math.min(100, v.v)), m: !!v.m }; } catch { /* default */ }
  return { v: 100, m: false };
})();
/** Push VOL to the player and the controls. `check`: only if the player drifted (a new video can reset it). */
function applyVol(check = false) {
  const off = VOL.m || VOL.v === 0;
  document.querySelectorAll('.vrange').forEach((r) => { r.value = String(VOL.v); r.style.setProperty('--v', `${off ? 0 : VOL.v}%`); });
  document.querySelectorAll('.vmute').forEach((b) => {
    b.classList.toggle('off', off);
    b.classList.toggle('lo', !off && VOL.v < 50);
    b.setAttribute('aria-label', off ? 'Unmute' : 'Mute');
  });
  if (isPhone() || !P.ytReady || !P.yt.setVolume) return; // phones: the side buttons
  if (check && P.yt.getVolume?.() === VOL.v && P.yt.isMuted?.() === off) return;
  P.yt.setVolume(VOL.v);
  if (off) P.yt.mute(); else P.yt.unMute();
}
function setVol(v, m) {
  VOL.v = Math.max(0, Math.min(100, Math.round(v)));
  VOL.m = m;
  if (!m && VOL.v === 0) VOL.v = 50; // unmuting at zero brings the sound back
  try { localStorage.setItem(LS.vol, JSON.stringify(VOL)); } catch { /* best-effort */ }
  applyVol();
}
export const muteToggle = () => setVol(VOL.v, !(VOL.m || VOL.v === 0));
export const volBy = (d) => { const v = VOL.v + d; setVol(v, v <= 0); };
export function seekBy(sec) { if (P.ytReady && P.yt.getDuration) P.yt.seekTo(Math.max(0, P.yt.getCurrentTime() + sec), true); }

// ---- Lock screen, notification, headphone and car controls (Media Session) ----
// The sound comes from YouTube's frame, so a browser may show that frame's own controls instead of these; either way
// Next and Previous here move through our queue.
const MS = 'mediaSession' in navigator ? navigator.mediaSession : null;
export function start2() {
if (MS) {
  const on = (a, f) => { try { MS.setActionHandler(a, f); } catch { /* action not supported by this browser */ } };
  on('play', () => { if (P.ytReady && Q.items.length) P.yt.playVideo(); });
  on('pause', () => { if (P.ytReady) P.yt.pauseVideo(); });
  on('nexttrack', () => { step(1); });
  on('previoustrack', () => { step(-1); });
  on('seekto', (d) => { if (P.ytReady && d.seekTime != null) P.yt.seekTo(d.seekTime, true); });
  on('seekbackward', (d) => seekBy(-(d.seekOffset || 10)));
  on('seekforward', (d) => seekBy(d.seekOffset || 10));
}
}

function mediaMeta(s) {
  if (!MS || !window.MediaMetadata) return;
  const art = (q, size) => ({ src: `https://i.ytimg.com/vi/${encodeURIComponent(s.videoId)}/${q}.jpg`, sizes: size, type: 'image/jpeg' });
  MS.metadata = new MediaMetadata({ title: s.song, artist: s.singers.join(', '), album: `${s.film} · ${s.year}`, artwork: [art('mqdefault', '320x180'), art('hqdefault', '480x360')] });
}
function mediaPosition(cur, dur) {
  if (!MS?.setPositionState || !dur) return;
  try { MS.setPositionState({ duration: dur, position: Math.min(cur, dur), playbackRate: 1 }); } catch { /* bad values mid-load */ }
}

let playerReturn = null; // focus key to restore when the player closes
// ---- Open / minimise motion: grow from and shrink into the docked video, the preview, or the bar (phone: slide) ----
export const RM_MQ = matchMedia('(prefers-reduced-motion: reduce)');
const GROW = 'cubic-bezier(.2, .8, .2, 1)', SHRINK = 'cubic-bezier(.6, 0, .8, .2)', MOTION_MS = 250;
let playerAnim = null;
/** The player's small place on screen: the docked or floating video if it shows, else the bar's thumbnail (phone: the
 *  bar). Null when there is none to grow from or shrink into. */
function playerHome() {
  const pl = $('player');
  if (pl.classList.contains('off') && getComputedStyle(pl).visibility === 'visible') return pl.getBoundingClientRect();
  if ($('mini').hidden) return null;
  const r = (isPhone() ? $('mini') : $('mThumb')).getBoundingClientRect();
  return r.width && r.height ? r : null;
}
const boxAt = (r, F) => (isPhone()
  ? `translate(0, ${r.top - F.top}px)`
  : `translate(${r.left - F.left}px, ${r.top - F.top}px) scale(${r.width / F.width}, ${r.height / F.height})`);
export function runMotion(frames, o, done) {
  playerAnim?.cancel();
  const a = $('player').animate(frames, o);
  playerAnim = a;
  const end = () => { if (playerAnim === a) playerAnim = null; done?.(); };
  a.onfinish = end;
  a.oncancel = end;
}
/** After the player became full window: grow it from `home` (measured before), controls fading in once it lands. */
export function growPlayer(home) {
  const pl = $('player');
  if (RM_MQ.matches || !home) { runMotion([{ opacity: 0 }, { opacity: 1 }], { duration: 120 }); return; }
  const F = pl.getBoundingClientRect();
  pl.classList.add('anim');
  const from = isPhone() ? [{ transform: boxAt(home, F), opacity: .6 }, { transform: 'none', opacity: 1 }]
    : [{ transform: boxAt(home, F) }, { transform: 'none' }];
  runMotion(from, { duration: MOTION_MS, easing: GROW }, () => { pl.classList.remove('anim'); activity(); });
}
/** After the player closed: shrink it from full window (`F`, measured before) into its small place. */
function shrinkPlayer(F) {
  const pl = $('player'), home = playerHome();
  const docked = pl.classList.contains('off') && getComputedStyle(pl).visibility === 'visible';
  pl.classList.add('closing');
  const done = () => pl.classList.remove('closing');
  if (RM_MQ.matches || !home) {
    if (docked) done(); else runMotion([{ opacity: 1 }, { opacity: 0 }], { duration: 120 }, done);
    return;
  }
  if (docked) { // the box already sits in the column or the preview: start it looking full window
    const r = home, inv = `translate(${F.left - r.left}px, ${F.top - r.top}px) scale(${F.width / r.width}, ${F.height / r.height})`;
    runMotion([{ transform: inv }, { transform: 'none' }], { duration: MOTION_MS, easing: SHRINK }, done);
    return;
  }
  const to = isPhone() ? [{ transform: 'none', opacity: 1 }, { transform: boxAt(home, F), opacity: .3 }]
    : [{ transform: 'none', opacity: 1 }, { transform: boxAt(home, F), opacity: .4 }];
  runMotion(to, { duration: MOTION_MS, easing: SHRINK }, done);
}
/** `motion: false`: the drag controller (above) runs the state change and owns the motion itself. */
export function openPlayer(o = {}) {
  const was = P.open, portrait = portraitPlayer();
  const home = was || portrait ? null : playerHome();
  const fromMini = portrait && (M.on || !$('mini').hidden); // phone portrait grows out of the mini bar
  if (!was) {
    const a = document.activeElement;
    playerReturn = a && ($('main').contains(a) || a === $('mini')) ? fkey(a) : null;
    if (a && a !== document.body) a.blur(); // OK must not re-trigger the button under the player
  }
  closeMenu();
  closeMore(false);
  P.open = true;
  $('player').classList.remove('off');
  $('player').setAttribute('aria-hidden', 'false');
  document.body.classList.add('noscroll');
  showMini(false);
  if (!was && isPhone()) {
    document.documentElement.classList.add('lock'); // no pull-to-refresh while the player is open
    pushLayer('player');
    scrollListToCurrent();
    if (!keyNav) $('pBack').focus({ preventScroll: true, focusVisible: false });
  }
  if (!was && !isPhone() && keyNav) $('pPlay').focus({ preventScroll: true, focusVisible: true }); // OK pauses straight away
  activity();
  if (!was && o.motion !== false) { if (portrait) motionOpen(fromMini); else growPlayer(home); }
}
export function closePlayer(o = {}) {
  if (!P.open) return;
  P.open = false;
  const full = $('player').getBoundingClientRect();
  closeList(false);
  $('player').classList.add('off', 'idle');
  $('player').setAttribute('aria-hidden', 'true');
  document.body.classList.remove('noscroll');
  if ($('moreSheet').hidden) document.documentElement.classList.remove('lock');
  clearTimeout(P.idleT);
  dropLayer('player');
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  if (document.activeElement && $('player').contains(document.activeElement)) document.activeElement.blur();
  showMini(!!Q.items.length);
  if (o.motion === false) { /* the drag controller springs it */ } else if (portraitPlayer() && Q.items.length) motionClose(); else shrinkPlayer(full);
  const el = playerReturn && byKey(playerReturn, $('main'));
  playerReturn = null;
  if (el) focusQuiet(el); else focusPage('memo', true); // the page stays where it was (dashboard-scroll-return.md C4)
}
export function openList() {
  if (!P.open || P.list || portraitPlayer()) return; // portrait phones show the queue under the video instead
  P.list = true;
  if (isPhone()) pushLayer('list');
  $('player').classList.add('list');
  setSub();
  scrollListToCurrent();
  activity();
}
export function closeList(arm = true) {
  if (!P.list) return;
  P.list = false;
  dropLayer('list');
  $('player').classList.remove('list');
  setSub();
  if (arm) activity();
}

// ---- Auto-hide: ~3 s for the controls and strip; ~8 s closes the pulled-up list. Paused while held. ----
const ZONES = () => [$('pTop'), $('pBottom'), $('pList')];
function holding() {
  const a = document.activeElement;
  // Focus resting on Play / Pause (where the deck opens) lets the deck hide; anywhere else in the controls holds it.
  const keyboardFocus = a && a !== document.body && a !== $('pPlay') && a.matches(':focus-visible') && ZONES().some((z) => z.contains(a));
  if (isPhone()) return keyboardFocus; // touch leaves :hover stuck on the last tapped control
  return keyboardFocus || ZONES().some((z) => z.matches(':hover') && getComputedStyle(z).opacity !== '0' && !(z.id === 'pBottom' && P.list));
}
export function activity() {
  if (!P.open) return;
  $('player').classList.remove('idle');
  clearTimeout(P.idleT);
  P.idleT = setTimeout(onIdle, P.list ? 8000 : 3000);
}
function onIdle() {
  if (!P.open || holding()) return; // restarts on focusout / pointerleave
  if (P.list) closeList(true);
  else $('player').classList.add('idle');
}

// ---- Now playing: mini bar, player fades, strip, list ----
/** The queue's own colour (dashboard-phone-compact.md §4.1), for the phone player's list chips: a queue of one mood (or
 *  one JioSaavn tag) takes that colour; every other queue is grey (Daily Mix, History, search, Any mood, no recipe).
 *  Not Q.color, which is always set, and not --qc, which follows the playing song. */
function queueTone(r) {
  if (!r || ['mix', 'history', 'search'].includes(r.kind)) return 'var(--neutral)';
  const m = r.kind === 'home' ? String(r.key ?? '').split(':')[1] : r.mood;
  return (m !== 'this_year' && MOODC[m]) || TAGC[m] || 'var(--neutral)';
}
export function renderNow() {
  paintHearts();
  const s = Q.items[Q.index];
  if (!s) return;
  const c = moodColor(s.mood);
  const sub = [s.film, s.year, s.singers.join(', '), s.composers.length ? `Music ${s.composers.join(', ')}` : ''].filter(Boolean).join(' · ');
  mediaMeta(s);
  const poster = `https://i.ytimg.com/vi/${encodeURIComponent(s.videoId)}/hqdefault.jpg`;
  if ($('pPoster').getAttribute('src') !== poster) $('pPoster').src = poster;
  if (!P.started) document.body.classList.add('vcover');
  $('pTitle').textContent = s.song;
  $('dTitle').textContent = s.song;
  $('dSub').textContent = sub;
  $('player').style.setProperty('--qc', c);
  $('pSub').dataset.full = sub;
  $('pSub').dataset.short = `${s.film} · ${s.year}`;
  setSub();
  $('mThumb').src = thumbUrl(s.videoId);
  $('mTitle').textContent = s.song;
  $('mSub').textContent = [s.film, s.singers.join(', ')].filter(Boolean).join(' · ');
  $('iTitle').textContent = s.song;
  $('iSub').textContent = sub;
  $('lPos').textContent = `${Q.index + 1} / ${Q.items.length}`;
  // The list chip under the song (portrait): Go to list; a queue with no page to go to shows a plain label.
  for (const id of ['player', 'side']) $(id).style.setProperty('--lc', queueTone(Q.recipe));
  for (const e of document.querySelectorAll('#pInfo .iqn, #sQ .iqn')) e.textContent = Q.label;
  $('iChip').hidden = $('sChip').hidden = !Q.recipe; $('iChipL').hidden = $('sChipL').hidden = !!Q.recipe;
  for (const id of ['iChip', 'sChip']) $(id).setAttribute('aria-label', `Go to list: ${Q.label}`);
  const ql = `${Q.label} · ${Q.index + 1} of ${Q.items.length}`;
  document.querySelectorAll('[data-qdot]').forEach((e) => { e.style.background = c; });
  document.querySelectorAll('[data-qname]').forEach((e) => { e.textContent = Q.label; });
  document.querySelectorAll('[data-qpos]').forEach((e) => { e.textContent = `${Q.index + 1} of ${Q.items.length}`; });
  document.querySelectorAll('[data-qshort]').forEach((e) => { e.textContent = `${Q.index + 1}/${Q.items.length}`; });
  document.querySelectorAll('.qchip').forEach((e) => e.setAttribute('aria-label', `Queue: ${ql}`));
  document.querySelectorAll('.prog').forEach((e) => e.style.setProperty('--c', c));
  showMini(!P.open && !!Q.items.length);
  $('rfoot').hidden = false; // Now playing in the menu whenever a queue exists
  $('nowp').querySelector('.nic').style.color = c; // the song's mood colour, like the progress bar
  $('nowT').textContent = s.song;
  $('nowL').textContent = ql;
  const i = Q.index;
  P.sOff = null; // the strip goes back to one song before the playing one
  renderStrip();
  queueDrawTo(i + 101); // Next, auto-advance or a pick past the drawn part: its row exists before the list follows it
  document.querySelectorAll('#lRows .row').forEach((r) => { const j = Number(r.dataset.qi); r.classList.toggle('on', j === i); r.classList.toggle('past', j < i); });
  // The portrait queue follows the playing song unless the user moved it in the last ~10 s (dashboard-mobile.md §3.6).
  if (P.open && (P.list || (portraitPlayer() && Date.now() - queueTouched > 10_000))) scrollListToCurrent(); // a closed player: openPlayer scrolls it on open
  markPlaying();
  renderSide();
}
/** Does the page already list the playing queue (same songs, any order)? Then the column shows the song's details. */
function pageIsQueue() {
  const ids = new Set(Q.items.map((s) => s.videoId));
  return [V, ...Object.values(SECS)].some((v) => v.list.length === ids.size && v.list.every((s) => ids.has(s.videoId)));
}
const sRow = (n, s, attrs, on) => `<button class="srow${on ? ' on' : ''}" ${attrs} style="--c:${moodColor(s.mood)}"${on ? ' aria-current="true"' : ''}><span class="n num">${n}</span>${thumb(s.videoId)}<span style="min-width:0"><b>${esc(s.song)}</b><small>${esc(`${s.film} · ${s.year}`)}</small></span></button>`;
/** The Now playing column (wide windows): the queue from the playing song on; on the queue's own page (which already
 *  lists it), the song's film and credits instead. */
export function renderSide() {
  const s = Q.items[Q.index];
  if (!document.body.classList.contains('side') || !s || !S.data) return;
  $('sTitle').textContent = s.song;
  $('sSub').textContent = [s.film, s.year, s.singers.join(', '), s.composers.length ? `Music ${s.composers.join(', ')}` : ''].filter(Boolean).join(' · ');
  $('side').style.setProperty('--sbg', `url("${thumbUrl(s.videoId)}")`);
  $('side').style.setProperty('--qc', moodColor(s.mood));
  const L = lang(), onQueuePage = pageIsQueue();
  $('sList').hidden = onQueuePage;
  $('sQ').hidden = $('sLine').hidden = onQueuePage;
  if (onQueuePage) delete $('sList').dataset.key;
  $('sFacts').hidden = !onQueuePage;
  if (onQueuePage) { // the page lists the queue already: the song's film and credits instead
    const links = (names, ids, role) => names.map((n, j) => (ids[j] ? `<button class="linkbtn" data-artist="${esc(ids[j])}" data-role="${role}">${esc(n)}</button>` : esc(n))).join(', ');
    const a = L?.albums.get(albumKey(s)), yearSongs = L ? L.catSongs.filter((x) => x.year === s.year).sort((x, y) => y.views - x.views) : [];
    const pos = yearSongs.findIndex((x) => x.videoId === s.videoId);
    const date = s.releaseDate ? new Date(`${s.releaseDate}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    const credit = (k, v, wide) => (v ? `<div${wide ? ' class="wide"' : ''}><span class="sk">${k}</span><div class="sv">${v}</div></div>` : '');
    const n = a ? a.songs.length : 0;
    $('sSub').textContent = [s.film, s.year].filter(Boolean).join(' · ');
    $('sFacts').innerHTML = `<div class="schips">${s.songKey && isOwner() ? `<button class="schip moodb${moodNotSaved(s) ? ' ns' : ''}" data-moodnow data-mk="${esc(moodK(s))}" aria-haspopup="menu" aria-label="Mood: ${esc(moodName(s.mood))}"${moodBusy(s) ? ' disabled' : ''}><span class="dot" style="background:${moodColor(s.mood)}"></span><span class="mt">${esc(moodNotSaved(s) ? 'Not saved' : moodName(s.mood))}</span></button>` : `<span class="schip"><span class="dot" style="background:${moodColor(s.mood)}"></span>${esc(moodName(s.mood))}</span>`}
        <span class="schip">${compact(s.views)} views</span>${pos >= 0 ? `<span class="schip">#${pos + 1} of ${s.year}</span>` : ''}</div>
      <div class="scredits">${credit('Singers', links(s.singers, s.singerIds, 'sung'))}${credit('Music', links(s.composers, s.composerIds, 'composed'))}${credit('Lyrics', esc((s.lyricists ?? []).join(', ')), true)}</div>
      <div class="sfilm"><span class="sk">Film</span><div class="fname">${esc(s.film)}</div>
        <div class="fmeta">${esc([date ? `Released ${date}` : String(s.year), n ? `${n} song${n === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · '))}</div>
        <p id="sOverview"></p>
        <div class="sacts">${a ? `<button class="btn ghost" data-album="${esc(a.key)}">Open album</button>` : ''}</div></div>`;
    filmAbout(s);
  } else {
    $('sPos').textContent = `${Q.index + 1} / ${Q.items.length}`;
    // The whole queue, scrollable end to end; songs before the playing one greyed; opens on the playing song. Redrawn
    // only when the queue or the song changes, so the 60 s refresh never moves a list the user scrolled.
    const key = `${Q.label}|${Q.items.length}|${Q.index}|${Q.items[0]?.videoId}`;
    if ($('sList').dataset.key === key) return;
    $('sList').dataset.key = key;
    $('sList').innerHTML = Q.items.map((x, j) => {
      return `<div class="sitem">${sRow(j + 1, x, `data-qi="${j}"`, j === Q.index).replace('class="srow', `class="srow${j < Q.index ? ' past' : ''}`)}${favBtn(x)}</div>`;
    }).join('');
    const cur = $('sList').querySelector('.srow.on');
    $('sList').scrollTop = cur ? cur.offsetTop - $('sList').offsetTop : 0;
  }
}
/** The film's synopsis (TMDB, read through the dashboard server on demand), under the song's details. */
const FILMS = new Map(); // tmdbId → Promise<{ overview, url }>
function filmAbout(s) {
  if (!s.tmdbId) return;
  if (!FILMS.has(s.tmdbId)) {
    FILMS.set(s.tmdbId, fetch(`/api/film?id=${s.tmdbId}`).then((r) => (r.ok ? r.json() : { overview: '' })).catch(() => {
      FILMS.delete(s.tmdbId); // offline: try again next time
      return { overview: '' };
    }));
  }
  FILMS.get(s.tmdbId).then((f) => {
    const p = $('sOverview');
    if (!p || Q.items[Q.index]?.tmdbId !== s.tmdbId || !f.overview) return; // the song moved on, or no synopsis
    p.textContent = f.overview;
  });
}
// ---- Up next strip: a window of equal tiles (six; four in a narrow window) starting one song back, so the playing
// song is second (first at the queue's start; the last tiles at its end). ◀ ▶ page the window; P.sOff holds a paged
// start until the song changes. ----
const NARROW_MQ = matchMedia('(max-width: 999px)');
const stripTiles = () => (NARROW_MQ.matches ? 4 : 6);
function stripStart() {
  const n = Q.items.length, t = Math.min(stripTiles(), n), max = Math.max(0, n - t);
  return Math.max(0, Math.min(max, P.sOff ?? Q.index - 1));
}
function renderStrip(focusQi) {
  const n = Q.items.length, t = Math.min(stripTiles(), n), st = stripStart(), i = Q.index;
  const ICON_EQ = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 10h3v10H4zM10.5 4h3v16h-3zM17 13h3v7h-3z"/></svg>';
  $('pStrip').innerHTML = Array.from({ length: t }, (_, k) => {
    const j = st + k, x = Q.items[j];
    return `<button class="sitem${j === i ? ' cur' : ''}${j < i ? ' past' : ''}" data-qi="${j}" data-frow="4" aria-label="${esc(`${j + 1} ${x.song}`)}"${j === i ? ' aria-current="true"' : ''}>
      <span class="sth"><img src="${thumbUrl(x.videoId)}" alt="" loading="lazy"><span class="badge">${ICON_EQ}Playing</span></span><span class="cap"><i>${j + 1}</i>${esc(x.song)}</span></button>`;
  }).join('');
  const [l, r] = $('pSwrap').querySelectorAll('.sarrow');
  l.disabled = st <= 0;
  r.disabled = st + t >= n;
  if (focusQi != null) focusEl($('pStrip').querySelector(`[data-qi="${focusQi}"]`), false);
}
/** Page the strip by `by` songs (◀ ▶ arrows, or the remote moving past an edge tile). */
export function pageStrip(by, focusQi) {
  P.sOff = stripStart() + by;
  P.sOff = stripStart(); // clamped
  renderStrip(focusQi);
}
// ---- The queue list draws in chunks (p5-lighter-drawing.md slice 2): from the top to the playing song + 100 (at least
// 200 rows), then 200 more as it scrolls near its end. Rows are built only when drawn; the loader lives with #lRows and
// is replaced only by the next renderQueueList(), never by page draws or polls. A row not drawn yet is built with the
// state of that moment (playing, past, favorite), so the class updates elsewhere can skip it. ----
const QL = { shown: 0, year: null, md: false, obs: null, sentinel: null };
function queueRow(s, j) {
  const head = Q.grouped && s.year !== QL.year ? groupHead(s.year, { cls: 'line', first: QL.year === null }) : '';
  QL.year = s.year;
  return head + row({ grid: `g-list${QL.md ? ' md' : ''}`, state: [j < Q.index && 'past', j === Q.index && 'on', isFav(s) && 'isfav'].filter(Boolean).join(' '), key: { qi: j },
    color: moodColor(s.mood), lead: `<span class="n num" style="text-align:right">${j + 1}</span>`, pic: { video: s.videoId }, title: s.song, titleAttrs: `data-qi="${j}"`,
    sub: isPhone() ? filmYear(s) : `<div class="sub" style="font-size:12px">${esc(s.film)}</div>`, credit: esc(credit(s)),
    cells: [...(QL.md ? [moodCell(s)] : []), { cls: 'vw sec', html: compact(s.views) }, `<span class="qfav" role="img" aria-label="Favorite">${ICON_HEART_FILL(18, 'currentColor')}</span>`] });
}
/** Draw the queue list's rows up to (not including) index `to`. False when they are already drawn. */
function queueDrawTo(to) {
  const end = Math.min(Q.items.length, to);
  if (end <= QL.shown) return false;
  if (!QL.obs) {
    QL.sentinel = document.createElement('div');
    QL.sentinel.className = 'sentinel';
    QL.obs = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) queueDrawTo(QL.shown + 200); }, { root: $('lRows'), rootMargin: '1200px' });
    QL.obs.observe(QL.sentinel); // kept across removals: it fires again each time the sentinel comes back into reach
  }
  let html = '';
  for (let j = QL.shown; j < end; j++) html += queueRow(Q.items[j], j);
  QL.sentinel.remove();
  $('lRows').insertAdjacentHTML('beforeend', html);
  QL.shown = end;
  if (end < Q.items.length) $('lRows').appendChild(QL.sentinel);
  return true;
}
export function renderQueueList() {
  $('lTitle').textContent = Q.label;
  $('lMeta').textContent = Q.grouped && Q.items.length > 1 && yearSpan(Q.items).includes('–') ? `${Q.items.length} songs · ${yearSpan(Q.items)}` : `${Q.items.length} songs`;
  Object.assign(QL, { shown: 0, year: null, md: new Set(Q.items.map((s) => s.mood)).size > 1 });
  $('lRows').replaceChildren();
  queueDrawTo(Math.max(200, Q.index + 101));
}
let queueTouched = 0; // last time the user scrolled or tapped the portrait queue
export function showMini(on) {
  $('mini').hidden = !on;
  document.body.classList.toggle('has-mini', on);
}
export function scrollListToCurrent() {
  const r = $('lRows').querySelector(`.row[data-qi="${Q.index}"]`);
  if (r) $('lRows').scrollTop = r.offsetTop - $('lRows').offsetTop - 80;
}
export function markPlaying() {
  const v = Q.items[Q.index]?.videoId;
  document.querySelectorAll('#screen .row[data-v]').forEach((r) => r.classList.toggle('on', r.dataset.v === v));
}
function tick() {
  if (Date.now() - (tick.beatAt ?? 0) >= 30_000) { tick.beatAt = Date.now(); LISTEN.beat(); } // this tab's outbox is alive
  if (!P.ytReady || !Q.items.length) return;
  const dur = P.yt.getDuration?.() || 0;
  COUNTER.check(P.yt.getCurrentTime?.() || 0, dur, P.yt.getPlayerState?.() === 1, P.yt.getVideoData?.()?.video_id);
  const cur = P.started ? P.yt.getCurrentTime?.() || 0 : P.savedPos;
  document.querySelectorAll('[data-t=cur]').forEach((e) => { e.textContent = fmtT(cur); });
  document.querySelectorAll('[data-t=dur]').forEach((e) => { e.textContent = fmtT(dur); });
  if (!scrub) {
    document.querySelectorAll('.prog .fill').forEach((e) => { e.style.width = dur ? `${Math.min(100, (100 * cur) / dur)}%` : '0'; });
    const f = dur ? Math.min(1, cur / dur) : 0;
    $('player').style.setProperty('--pos', f.toFixed(4));
    $('pScrub').setAttribute('aria-valuenow', String(Math.round(f * 100)));
    $('pScrub').setAttribute('aria-valuetext', `${fmtT(cur)} of ${fmtT(dur)}`);
  }
  $('player').style.setProperty('--buf', (P.yt.getVideoLoadedFraction?.() || 0).toFixed(4));
  if (P.started) { P.savedPos = cur; mediaPosition(cur, dur); }
}
const setSub = () => { $('pSub').textContent = (P.list ? $('pSub').dataset.short : $('pSub').dataset.full) ?? ''; };

// ---- Resume after reload: IDs, label, index, position, shuffle flag; restored paused ----
export function saveQueue() {
  if (!Q.items.length || !ME) return; // the person's queue (sharing-phase-3-per-person.md §6.2): never before they are known
  try {
    localStorage.setItem(queueKeyOf(ME.id), JSON.stringify({ ids: Q.items.map((s) => s.videoId), label: Q.label, color: Q.color, index: Q.index, position: P.savedPos, shuffle: Q.shuffle, grouped: Q.grouped, recipe: Q.recipe, savedAt: new Date().toISOString() }));
  } catch { /* storage full or blocked: resume is best-effort */ }
}
export function restoreQueue() {
  if (!ME) return;
  let saved;
  try { saved = JSON.parse(localStorage.getItem(queueKeyOf(ME.id)) || 'null'); } catch { saved = null; }
  if (!saved?.ids?.length) return;
  const curId = saved.ids[saved.index];
  const items = saved.ids.map((id) => vidIndex.get(id)).filter(Boolean); // IDs no longer in the data are dropped
  if (!items.length) return;
  let index = items.findIndex((s) => s.videoId === curId);
  const position = index >= 0 ? saved.position || 0 : 0;
  if (index < 0) index = Math.min(saved.index, items.length - 1);
  Object.assign(Q, { items, index, label: saved.label, color: saved.color ?? ACCENT, shuffle: !!saved.shuffle, grouped: !!saved.grouped, recipe: saved.recipe ?? null });
  renderQueueList();
  P.started = false; P.savedPos = position;
  COUNTER.start(items[index], index, items.length); // restored paused: a play only once it plays
  loadAt(index, position, false);
  renderNow();
}
export function start3() {
addEventListener('pagehide', saveQueue);
// Closing or leaving the page: a counted play writes what it has so far, and the outbox is sent once without waiting
// (the next load sends anything lost). Back from the back-forward cache, the outbox is this tab's again.
addEventListener('pagehide', () => { COUNTER.snapshot(); LISTEN.closeTab(); });
addEventListener('pageshow', (e) => { if (e.persisted) LISTEN.reopenTab(); });
setInterval(() => { tick(); }, 500);
setInterval(() => { if (P.playing) saveQueue(); }, 5000);
}

let toastT = 0;
export function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { $('toast').hidden = true; }, 3500);
}
export function start4() {
$('mExpand').addEventListener('click', openPlayer);
$('pBack').addEventListener('click', closePlayer);
}
export function start5() {
$('pSwrap').querySelectorAll('.sarrow').forEach((b) => b.addEventListener('click', () => pageStrip(Number(b.dataset.dir) * stripTiles())));
NARROW_MQ.addEventListener('change', () => { if (Q.items.length) renderStrip(); });
$('lClose').addEventListener('click', () => closeList(true));
document.querySelectorAll('.vmute').forEach((b) => b.addEventListener('click', muteToggle));
document.querySelectorAll('.vrange').forEach((r) => {
  r.addEventListener('input', () => { const v = Number(r.value); setVol(v, v === 0); });
  r.addEventListener('change', () => r.blur()); // keys go back to the page or the player
});
// A tap on the video: on phones it shows or hides the controls and never pauses; with a mouse it opens or closes the player.
$('pShield').addEventListener('click', () => {
  if (!P.open) { openPlayer(); return; } // phone on its way down, the video preview or the column: a click anywhere but its controls opens the player (2026-12-08, user)
  if (Date.now() - swipedAt < 500) return; // a completed swipe is not also a tap
  if (P.list) { closeList(true); return; }
  if (isPhone()) {
    if ($('player').classList.contains('idle')) activity();
    else { clearTimeout(P.idleT); $('player').classList.add('idle'); }
    return;
  }
  closePlayer(); // with a mouse, a click on the open player's video brings it back down (2026-12-08, user)
});
}
// The wheel over the video preview, the column or the open player: up louder, down quieter, 5 per mouse notch; the
// slider shows while it moves (the open player's deck wakes on the wheel, so its own slider shows). The open player's
// list scrolls as before (dashboard-fixes-2026-12-10.md F1).
let wheelAcc = 0, wheelT = 0;
export function start6() {
$('player').addEventListener('wheel', (e) => {
  if (isPhone() || !Q.items.length || (P.open && e.target.closest?.('#pList'))) return;
  e.preventDefault(); // the page behind never scrolls
  wheelAcc += e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
  const steps = Math.trunc(wheelAcc / 100);
  if (steps) { wheelAcc -= steps * 100; volBy(-steps * 5); }
  $('player').classList.add('vshow');
  clearTimeout(wheelT);
  wheelT = setTimeout(() => { $('player').classList.remove('vshow'); wheelAcc = 0; }, 1200);
}, { passive: false });
}
// Scrubber: drag previews the position, release seeks (a plain click or tap seeks too).
let scrub = null;
function scrubAt(e) {
  const f = Math.max(0, Math.min(1, (e.clientX - scrub.r.left) / scrub.r.width));
  scrub.f = f;
  const dur = P.yt.getDuration?.() || 0;
  document.querySelectorAll('.prog .fill').forEach((x) => { x.style.width = `${f * 100}%`; });
  document.querySelectorAll('[data-t=cur]').forEach((x) => { x.textContent = fmtT(f * dur); });
  $('player').style.setProperty('--pos', f.toFixed(4));
  hoverAt(e);
}
export function start7() {
document.addEventListener('pointerdown', (e) => {
  const p = e.target.closest('[data-prog]');
  if (!p || !P.ytReady || !(P.yt.getDuration?.() > 0) || (isPhone() && p.closest('#mini'))) return;
  scrub = { r: (p.querySelector('.track') ?? p).getBoundingClientRect(), id: e.pointerId, f: 0, el: p };
  p.classList.add('drag');
  p.setPointerCapture?.(e.pointerId);
  scrubAt(e);
});
document.addEventListener('pointermove', (e) => { if (scrub && e.pointerId === scrub.id) scrubAt(e); });
}
function endScrub() { scrub?.el.classList.remove('drag'); scrub = null; }
export function start8() {
document.addEventListener('pointerup', (e) => {
  if (!scrub || e.pointerId !== scrub.id) return;
  const dur = P.yt.getDuration?.() || 0, f = scrub.f;
  endScrub();
  if (dur) { if (!P.started) P.yt.playVideo(); P.yt.seekTo(f * dur, true); }
});
document.addEventListener('pointercancel', endScrub);
}
/** The time under the pointer floats above the deck's scrubber (laptops; YouTube gives the embed no preview frames). */
function hoverAt(e) {
  const tr = $('pScrub').querySelector('.track').getBoundingClientRect();
  if (!tr.width) return;
  const f = Math.max(0, Math.min(1, (e.clientX - tr.left) / tr.width));
  $('pScrub').style.setProperty('--hx', f.toFixed(4));
  $('pScrub').querySelector('.htime').textContent = fmtT(f * (P.yt?.getDuration?.() || 0));
}
export function start9() {
$('pScrub').addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') hoverAt(e); });
}
// What wakes the controls: anything in the player with a mouse; on phones only the controls themselves (and the
// landscape queue strip while open): the portrait queue and taps on the video do not (dashboard-mobile.md §3.6).
const wakes = (t) => !isPhone() || !!t.closest?.('#pTop, #pBottom') || (P.list && !!t.closest?.('#pList'));
export function start10() {
['pointermove', 'pointerdown', 'wheel'].forEach((ev) => $('player').addEventListener(ev, (e) => { if (wakes(e.target)) activity(); }, { passive: true }));
$('lRows').addEventListener('scroll', () => { if (!portraitPlayer()) activity(); }, { passive: true });
['pointerdown', 'wheel', 'touchstart'].forEach((ev) => $('lRows').addEventListener(ev, () => { queueTouched = Date.now(); }, { passive: true }));
ZONES().forEach((z) => {
  const wake = () => { if (!(portraitPlayer() && z.id === 'pList')) activity(); };
  z.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' || !isPhone()) wake(); });
  // A tap on the video blurs the control tapped before it; on phones that must not wake the controls just ahead of the
  // tap's own show / hide (only keyboard focus leaving restarts the timer there).
  z.addEventListener('focusout', () => { if (!isPhone() || keyNav) wake(); });
});
}
