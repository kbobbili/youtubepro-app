import { $, esc, moodColor } from './util.js';
import { Q, S, isOwner } from './state.js';
import { loadGate, moveMood } from './core/mood.js';
import { derive, load } from './data.js';
import { renderBrowse } from './router.js';
import { albumKey, credit, moodKeys, moodName, viewOf } from './lists.js';
import { isFav } from './favorites.js';
import { renderNow } from './player.js';
import { dropLayer, isPhone, layers, pushLayer } from './layout.js';
import { focusEl } from './remote.js';


// ---- Row "more" menu: the song's artists and its year ----
export function openMenu(btn, s) {
  menuSong = s;
  const items = [ // Favorites, then album, singers, music director, year (dashboard-albums.md §3, dashboard-home.md §6)
    ...(s.songKey ? [['data-favtoggle', 'Favorites', isFav(s) ? 'Remove from favorites' : 'Add to favorites']] : []),
    ...(s.songKey && isOwner() ? [['data-moodmenu', 'Mood', moodName(s.mood)]] : []),
    [`data-album="${esc(albumKey(s))}" data-alang="${esc(s.lang)}"`, 'Album', s.film],
    ...s.singerIds.map((id, k) => [`data-artist="${esc(id)}" data-role="sung"`, 'Singer', s.singers[k]]),
    ...s.composerIds.map((id, k) => [`data-artist="${esc(id)}" data-role="composed"`, 'Music', s.composers[k]]),
    [`data-goyear="${s.year}"`, 'Year', String(s.year)],
  ].filter((x) => x[2]);
  const m = $('menu');
  menuFrom = btn;
  btn.setAttribute('aria-expanded', 'true');
  const head = isPhone() ? `<div class="mhd" role="presentation"><b>${esc(s.song)}</b><span>${esc(s.film)} · ${s.year}</span><span>${esc(credit(s))}</span></div>` : '';
  m.innerHTML = head + items.map(([attr, role, name]) => `<button role="menuitem" ${attr}><small>${esc(role)}</small>${esc(name)}</button>`).join('');
  showMenu(btn);
  m.querySelector('button')?.focus();
}
function showMenu(btn) {
  const m = $('menu');
  if (!layers.includes('menu')) pushLayer('menu');
  m.hidden = false;
  const r = btn.getBoundingClientRect();
  m.style.top = `${Math.max(8, Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 8))}px`;
  m.style.left = `${Math.max(8, r.right - m.offsetWidth)}px`;
}

// ---- Mood corrections (mood-corrections-and-tag-moods.md A): a song's mood is changed from its mood, ⋯ → Mood or Now
// playing. Nothing changes before the server confirms; one write per song at a time; a failure shows "Not saved". ----
const MOODW = new Set(); // songs with a write in flight: their mood controls are disabled
const MOODNS = new Map(); // songs whose last write failed → when: "Not saved" on their controls for a few seconds
export const moodK = (s) => `${s.lang}\n${s.songKey}`;
export const moodBusy = (s) => !!s?.songKey && MOODW.has(moodK(s));
export const moodNotSaved = (s) => !!s?.songKey && MOODNS.has(moodK(s));
const ICON_CHECK = '<svg class="ck" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>';
function moodMenuHtml(s) {
  const L = S.data?.languages.find((l) => l.language === s.lang);
  const busy = moodBusy(s) ? ' disabled' : '';
  const head = isPhone() ? `<div class="mhd" role="presentation"><b>${esc(s.song)}</b><span>${esc(s.film)} · ${s.year}</span></div>` : '';
  const items = (L ? moodKeys(L) : []).map((m) => `<button class="mi" role="menuitemradio" aria-checked="${s.mood === m}" data-setmood="${esc(m)}"${busy}><span class="dot" style="background:${moodColor(m)}"></span>${esc(moodName(m))}${s.mood === m ? ICON_CHECK : ''}</button>`);
  if (s.corrected) items.push(`<button class="mi" role="menuitem" data-setmood="claude"${busy}>${esc(`Claude's choice (${moodName(s.claudeMood)})`)}</button>`);
  return head + (moodNotSaved(s) ? '<div class="mns" role="status">Not saved</div>' : '') + items.join('');
}
/** The mood menu, at `btn`: from a row's mood, Now playing's mood, or in place of the ⋯ menu (its Mood entry). */
export function openMoodMenu(btn, s) {
  if (!s?.songKey || !btn || !isOwner()) return;
  menuSong = s;
  if (menuFrom && menuFrom !== btn) menuFrom.removeAttribute('aria-expanded');
  menuFrom = btn;
  btn.setAttribute('aria-expanded', 'true');
  $('menu').innerHTML = moodMenuHtml(s);
  showMenu(btn);
  ($('menu').querySelector('[aria-checked="true"]:not(:disabled)') ?? $('menu').querySelector('button:not(:disabled)'))?.focus();
}
/** The song behind a mood control: a queue row, a row of the current list, or the playing song. */
export function moodSongOf(el) {
  if (el.dataset.moodnow !== undefined) return Q.items[Q.index];
  const row = el.closest('.row');
  if (row?.dataset.qi !== undefined) return Q.items[Number(row.dataset.qi)];
  return row ? viewOf(row).list[Number(row.dataset.i)] : null;
}
/** Every mood control of the song shows its state: in flight (disabled), "Not saved", or its mood; an open menu too. */
function paintMood(s) {
  const k = moodK(s), busy = moodBusy(s), ns = moodNotSaved(s);
  document.querySelectorAll('[data-mk]').forEach((b) => {
    if (b.dataset.mk !== k) return;
    b.disabled = busy;
    b.classList.toggle('ns', ns);
    b.querySelector('.mt').textContent = ns ? 'Not saved' : moodName(s.mood);
  });
  if (!$('menu').hidden && menuSong && moodK(menuSong) === k && $('menu').querySelector('[data-setmood]')) {
    const f = document.activeElement?.dataset?.setmood;
    $('menu').innerHTML = moodMenuHtml(s);
    ($('menu').querySelector(`[data-setmood="${f}"]:not(:disabled)`) ?? $('menu').querySelector('button:not(:disabled)'))?.focus();
  }
}
/** Save a mood (`choice`: a published mood, or "claude" for Claude's choice). Choosing Claude's own mood removes the
 *  correction. On success the song moves at once (moveMood), then the page reloads; loads begun before are dropped. */
export async function setMood(s, choice) {
  if (!s?.songKey || !S.data || moodBusy(s)) return;
  const reset = choice === 'claude' || choice === s.claudeMood;
  if (reset ? !s.corrected : choice === s.mood) { closeMenu(true); return; }
  const k = moodK(s);
  MOODW.add(k); MOODNS.delete(k);
  paintMood(s);
  let res = null;
  try {
    const r = await fetch('/api/mood', {
      method: reset ? 'DELETE' : 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ language: s.lang, tmdbId: s.tmdbId, songKey: s.songKey, videoId: s.videoId, ...(reset ? {} : { mood: choice }) }),
    });
    if (r.ok) res = await r.json();
  } catch { /* res stays null: not saved */ }
  MOODW.delete(k);
  if (!res) {
    const at = Date.now();
    MOODNS.set(k, at);
    paintMood(s);
    setTimeout(() => { if (MOODNS.get(k) === at) { MOODNS.delete(k); paintMood(s); } }, 4000);
    return;
  }
  loadGate.written(); // a poll begun before this write would put the old mood back: drop it
  const mood = res.mood ?? (reset ? s.claudeMood : choice), corrected = !!res.corrected;
  if (!$('menu').hidden && menuSong && moodK(menuSong) === k) closeMenu(true);
  moveMood(S.data, s.lang, s.songKey, s.videoId, mood, corrected);
  derive(S.data);
  // The queue keeps its songs and order; only the song's mood changes (no rebuild, playback untouched).
  for (const q of Q.items) if (q.lang === s.lang && (q.songKey === s.songKey || q.videoId === s.videoId)) { q.mood = mood; q.corrected = corrected; }
  renderBrowse(true);
  if (Q.items.length) renderNow();
  load();
}
export let menuSong = null; // the song the ⋯ menu was opened for
export let menuFrom = null; // the ⋯ button that opened the menu; Back returns focus to its row
export function closeMenu(refocus = false) {
  if ($('menu').hidden) return;
  $('menu').hidden = true;
  dropLayer('menu');
  const b = menuFrom;
  menuFrom = null;
  if (b) b.removeAttribute('aria-expanded');
  if (refocus && b && document.contains(b)) focusEl(b.closest('.row')?.querySelector('.play') ?? b);
}
