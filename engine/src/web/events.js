import { $, shuffled } from './util.js';
import { Q, S, lang } from './state.js';
import { clearSearch, go, nav, openListen, openQueuePage, openYear, renderBrowse, saveY, setScope, stepEra } from './router.js';
import { lastTab, mixerData, playRecipe, recentOf, saveScope, viewOf } from './lists.js';
import { showAllMatches } from './pages/search.js';
import { favSong, heartBurst, isFav, toggleFav } from './favorites.js';
import { backHome, homeFrom, openChartBox, openHome } from './pages/home.js';
import { pageRow } from './ui/tile.js';
import { closeMenu, menuFrom, menuSong, moodSongOf, openMenu, openMoodMenu, setMood } from './menu.js';
import { closeList, closePlayer, openList, openPlayer, playAt, startQueue, step, toggle } from './player.js';
import { openMore, portraitPlayer, setLastNav, toggleFs } from './layout.js';

export function start1() {
document.addEventListener('click', (e) => {
  const t = e.target;
  saveY();
  setLastNav({ place: S.place, artist: S.artist, album: S.album }); // where Back from an Artist or Album page returns
  if (!$('menu').hidden && !t.closest('#menu') && !t.closest('.more') && !t.closest('[data-moodbtn],[data-moodnow]')) closeMenu();
  const sall = t.closest('#screen [data-sall]'); // Search: an Artists or Albums box's "Show all N"
  if (sall) { showAllMatches(sall.dataset.sall); return; }
  const mb =t.closest('[data-moodbtn],[data-moodnow]');
  if (mb) { e.stopPropagation(); if (menuFrom === mb && !$('menu').hidden) closeMenu(); else { closeMenu(); openMoodMenu(mb, moodSongOf(mb)); } return; }
  if (t.closest('[data-moodmenu]')) { e.stopPropagation(); openMoodMenu(menuFrom, menuSong); return; }
  const sm = t.closest('[data-setmood]');
  if (sm) { e.stopPropagation(); setMood(menuSong, sm.dataset.setmood); return; }
  const fb = t.closest('[data-fav]');
  if (fb) { e.stopPropagation(); const s = favSong(fb); if (s?.songKey && !isFav(s)) heartBurst(fb); toggleFav(s); return; }
  if (t.closest('[data-favtoggle]')) { const s = menuSong; closeMenu(true); toggleFav(s); return; }
  if (t.closest('[data-backhome]')) { backHome(); return; }
  if (t.closest('[data-goqueue]')) { openQueuePage(); return; }
  if (t.closest('[data-moreback]')) { go(lastTab); return; } // a More page's back arrow → the tab page it came from
  const pl = t.closest('[data-plang]');
  if (pl) { S.plang = pl.dataset.plang; renderBrowse(); return; } // History: the language chips
  const hw = t.closest('[data-hday],[data-hrep]');
  if (hw) { // History: a day in the strip (again, or All 7 days: back to the week), Played 2+ times
    const ds = hw.dataset;
    if (ds.hrep !== undefined) setScope({ repeats: !S.sc.history.repeats });
    else { S.hday = ds.hday && ds.hday !== S.hday ? ds.hday : null; renderBrowse(); } // the strip stays, focus too
    return;
  }
  const hs = t.closest('[data-hscroll]');
  if (hs) { pageRow(hs.closest('.hsect'), Number(hs.dataset.hscroll), $('main').querySelector('.wrap')); return; }
  const hc = t.closest('#screen [data-hchart]');
  if (hc) { openChartBox(hc.dataset.hchart); return; }
  const hm = t.closest('[data-home],[data-hera],[data-favmood],[data-hkey],[data-eramood]');
  if (hm) {
    const ds = hm.dataset;
    if (ds.hkey) { S.home = { ...S.home, kind: 'list', key: ds.hkey }; renderBrowse(); } // the ♥ stays on // a Home list's chip: the page stays, focus too
    else if (ds.eramood) { S.home = { ...S.home, mood: ds.eramood }; renderBrowse(); }
    else if (ds.home) openHome(ds.home);
    else if (ds.hera) { const [mood, era] = ds.hera.split('|'); clearSearch(false); S.place = 'home'; S.home = { kind: 'era', mood, era }; nav(); }
    else { S.favMood = ds.favmood; renderBrowse(); }
    return;
  }
  if (t.closest('#iMore')) { e.stopPropagation(); if ($('menu').hidden) openMenu(t.closest('#iMore'), Q.items[Q.index]); else closeMenu(); return; }
  const tabBtn = t.closest('#tabs [data-tab]');
  if (tabBtn) {
    const tb = tabBtn.dataset.tab;
    if (tb === 'more') openMore();
    else { go(tb); if (tb === 'search') $('q').focus({ preventScroll: true }); } // the keyboard opens with the tap
    return;
  }
  const act = t.closest('[data-act]');
  if (act) {
    const a = act.dataset.act;
    if (a === 'prev') step(-1);
    else if (a === 'next') step(1);
    else if (a === 'list') openList();
    else if (a === 'fs') toggleFs();
    else if (a === 'toggle') toggle();
    else if (a === 'open-player') openPlayer();
    else if (a === 'play-all') { const v = viewOf(act); startQueue(v.play, 0, { label: v.label, color: v.color, grouped: v.grouped, recipe: v.recipe }); }
    else if (a === 'shuffle') { const v = viewOf(act); startQueue(shuffled(v.play), 0, { label: v.label, color: v.color, shuffle: true, recipe: v.recipe }); }
    return;
  }
  const el = t.closest('[data-lang],[data-place],[data-listen],[data-afav],[data-ffav],[data-nmood],[data-nera],[data-ecustom],[data-erstep],[data-recent],[data-cell],[data-col],[data-artist],[data-album],[data-ayear],[data-aera],[data-arole],[data-cyear],[data-crole],[data-cwin],[data-ctop],[data-calb],[data-cmile],[data-goyear],[data-more],[data-qi],.row[data-i]');
  if (!el || el === document.body) return; // <body data-place> marks the current place for CSS: not a control
  const ds = el.dataset;
  if (ds.lang) { S.lang = ds.lang; if (ds.keepq === undefined) clearSearch(false); S.artist = null; S.album = null; renderBrowse(); }
  else if (ds.place) go(ds.place);
  else if (ds.listen) {
    S.listen = ds.listen; // a mood with nothing in the chosen years opens on all years
    if (!mixerData(lang(), ds.listen, S.sc.listen.era)?.songs.length) { S.sc.listen.era = 'all'; saveScope(); }
    renderBrowse();
  }
  else if (ds.afav !== undefined && S.artist) { S.artist = { ...S.artist, fav: !S.artist.fav }; renderBrowse(); }
  else if (ds.ffav) { // the ♥ filter: Home lists and Era keep it on the page, the rest in the saved scope (like their mood)
    const w = ds.ffav;
    if (w === 'home' || w === 'era') S.home = { ...S.home, fav: !S.home.fav };
    else if (w.startsWith('chart:')) { const k = `${w.slice(6)}fav`; S.sc.charts[k] = !S.sc.charts[k]; saveScope(); }
    else { S.sc[w].fav = !S.sc[w].fav; saveScope(); }
    renderBrowse();
  }
  else if (ds.nmood) setScope({ mood: ds.nmood });
  else if (ds.nera) { S.customOpen = false; setScope({ era: ds.nera }); }
  else if (ds.ecustom !== undefined) { S.customOpen = true; S.focusNext = 'era-from-next'; renderBrowse(); }
  else if (ds.erstep) { const [end, by] = ds.erstep.split(':'); stepEra(end, Number(by)); }
  else if (ds.recent !== undefined) { const r = recentOf(S.lang).find((x) => x.rkey === ds.recent); if (r) playRecipe(r, r.shuffle); }
  else if (ds.cell) {
    const [key, kind, at] = ds.cell.split('|');
    if (kind === 'era') openListen(key, at);
    else if (key === 'this_year') openListen(key, `${at}-${at}`);
    else openYear(Number(at), key);
  }
  else if (ds.col) openListen(ds.col, 'all');
  else if (ds.goyear) { const f = homeFrom(); closeMenu(); closePlayer(); S.from = f; openYear(Number(ds.goyear), 'all'); }
  else if (ds.artist) {
    S.from = homeFrom();
    closeMenu(); closePlayer(); clearSearch(false);
    if (ds.alang && S.data.languages.some((l) => l.language === ds.alang)) { S.lang = ds.alang; S.album = null; }
    S.place = 'artists'; S.artist = { id: ds.artist, role: ds.role || 'sung' }; S.role = S.artist.role;
    Object.assign(S.sc.artist, { mood: 'all', era: ds.aera || 'all' }); S.customOpen = false; saveScope(); // Charts "Last 12 months" opens on those years
    nav();
  }
  else if (ds.album) {
    const fromList = S.place === 'albums' && !S.album && !S.q && !el.closest('#menu'); // from the Albums list: Back returns to its year or era
    S.from = homeFrom();
    closeMenu(); closePlayer(); clearSearch(false);
    if (ds.alang && S.data.languages.some((l) => l.language === ds.alang)) S.lang = ds.alang;
    S.place = 'albums'; S.album = ds.album; S.artist = null;
    if (!fromList) { S.ayear = Number(ds.album.split('|')[0]); S.aera = null; }
    S.sc.album.mood = 'all'; S.sc.album.fav = false; saveScope();
    nav();
  }
  else if (ds.ayear) { S.ayear = Number(ds.ayear); S.aera = null; renderBrowse(); } // the picker: the page stays, focus too
  else if (ds.aera) { S.aera = ds.aera; renderBrowse(); }
  else if (ds.arole) { S.role = ds.arole; renderBrowse(); }
  else if (ds.cyear) { S.sc.charts.year = Number(ds.cyear); saveScope(); renderBrowse(); } // focus stays on the same ◀ or ▶
  else if (ds.crole) { S.sc.charts.role = ds.crole; saveScope(); renderBrowse(); }
  else if (ds.cwin) { S.sc.charts.win = ds.cwin; saveScope(); renderBrowse(); }
  else if (ds.ctop) { S.sc.charts.top = ds.ctop; saveScope(); renderBrowse(); }
  else if (ds.calb) { S.sc.charts.alb = ds.calb; saveScope(); renderBrowse(); }
  else if (ds.cmile) { S.sc.charts.mile = ds.cmile; saveScope(); renderBrowse(); }
  else if (ds.more !== undefined) { e.stopPropagation(); openMenu(el, viewOf(el).list[Number(ds.more)]); }
  else if (ds.qi !== undefined) { // a strip song or a list row: play it; the list closes when a song is picked from it
    const fromList = !!el.closest('#pList');
    playAt(Number(ds.qi), true, !(fromList && portraitPlayer())); // the portrait queue stays and leaves the controls alone
    if (fromList) closeList(true);
  }
  else if (ds.i !== undefined) viewOf(el).onPlay?.(Number(ds.i));
});
document.addEventListener('change', (e) => {
});
}
export let qT = 0;
export function start2() {
$('q').addEventListener('input', (e) => {
  clearTimeout(qT);
  qT = setTimeout(() => { saveY(); const was = S.q; S.q = e.target.value.trim(); if (!was && S.q) scrollTo(0, 0); renderBrowse(); }, 120); // results open at the top
});
$('qClear').addEventListener('click', () => { clearSearch(); $('q').focus({ preventScroll: true }); });
}
