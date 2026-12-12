import { $, ACCENT, cap, esc, moodColor, thumb } from '../util.js';
import { S } from '../state.js';
import { dayKeyOf, historyDays, historyView, listenedLabel } from '../core/history.js';
import { NATIVE } from '../router.js';
import { credit, favFilter, filmYear, moodCell, moodKeys, moodName, moreBack, moreBtn, mountRows, playRow, setView, sticker, title } from '../lists.js';
import { FAVC, LISTEN, favBtn, isFav } from '../favorites.js';
import { nSongs } from './home.js';
import { chip, chipBand, chipRow, divider } from '../ui/chip.js';
import { box, titleBand } from '../ui/box.js';


/** History (listener-data.md §9, option A): the songs you heard in the last 7 local days, from any device. */
export const WDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dayOfKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const dayDate = (d) => `${WDAY[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`;
/** "Today", or the day ("Sat 5 Dec"). */
const histDayTitle = (k) => (k === dayKeyOf(Date.now()) ? 'Today' : dayDate(dayOfKey(k)));
export const clockOf = (t) => new Date(t).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
const nPlays = (n) => `${n.toLocaleString('en')} play${n === 1 ? '' : 's'}`;
/** A `history` recipe's choices, with defaults (Go to list and Recent's checks pass whole recipes). */
export const histSel = (r) => ({ day: r.day ?? null, mood: r.mood ?? 'all', fav: !!r.fav, repeats: !!r.repeats });
export const langPart = (k) => (k && k !== 'all' ? cap(k) : '');
export const histLabel = (sel, k) => title('History', langPart(k), sel.day ? histDayTitle(sel.day) : '', sel.mood === 'all' ? '' : moodName(sel.mood), sel.fav ? 'Favorites' : '', sel.repeats ? 'Played 2+ times' : '');
/** History spans every language, narrowed by the language chips; every other page, Favorites included, follows the
 *  global switch (ADR-026, amended 2026-12-08). */
function personalLang() {
  if (S.plang !== 'all' && !S.data.languages.some((l) => l.language === S.plang)) S.plang = 'all';
  return S.plang;
}
export const plangsOf = (k) => S.data.languages.filter((l) => k === 'all' || l.language === k);
/** Moods of several languages, in the first one's order, then any the others add. */
const moodsOf = (Ls) => [...new Set(Ls.flatMap(moodKeys))];
/** The language chips under History's title: All, then each language in its own script, with counts. */
function langChips(counts) {
  const ls = S.data.languages;
  if (ls.length < 2) return '';
  const all = ls.reduce((n, l) => n + (counts[l.language] ?? 0), 0);
  return chipBand('Language', `${chip({ attrs: ['data-plang', 'all'], on: S.plang === 'all', label: 'All', count: all })}${ls.map((l) => chip({ attrs: ['data-plang', l.language], on: S.plang === l.language, label: NATIVE[l.language] ?? cap(l.language), count: counts[l.language] ?? 0 })).join('')}`, 'plrow');
}
export const histColor = (sel) => (sel.mood !== 'all' ? moodColor(sel.mood) : sel.fav ? FAVC : ACCENT);
/** The page's numbers from the plays the listener layer holds (the server's, plus every tab's unsent ones). A play is
 *  matched to today's catalog by song key, then video; one whose song is gone is hidden. */
export function historyData(k, sel) {
  const byLang = new Map(S.data.languages.map((L) => [L.language, L]));
  const songOf = (p) => { const L = byLang.get(p.language); return (L && ((p.songKey && L.byKey.get(p.songKey)) || L.byVid.get(p.videoId))) || null; };
  return historyView(S.data.languages.flatMap((L) => LISTEN.plays(L.language)), Date.now(), songOf, { ...sel, lang: k, isFav });
}
export function renderHistory() {
  const k = personalLang(), sc = S.sc.history, moods = moodsOf(plangsOf(k));
  if (sc.mood !== 'all' && !moods.includes(sc.mood)) sc.mood = 'all';
  const today = dayKeyOf(Date.now());
  if (S.hday && !historyDays(Date.now()).some((d) => d.key === S.hday)) S.hday = null; // the day left the window
  const sel = { day: S.hday, mood: sc.mood, fav: !!sc.fav, repeats: !!sc.repeats };
  const v = historyData(k, sel), color = histColor(sel);
  // Play and Shuffle play each song once, newest play first; a row plays that queue from its song.
  setView({ list: v.queue, label: histLabel(sel, k), color, recipe: { kind: 'history', lang: k, ...sel } });
  // The week strip: All 7 days, then one column per day, oldest left, Today right.
  const max = Math.max(1, ...v.days.map((d) => d.heardS));
  const cols = v.days.map((d) => {
    const dt = new Date(d.start), isToday = d.key === today, on = S.hday === d.key, name = isToday ? 'Today' : WDAY[dt.getDay()];
    const order = [...moods, ...Object.keys(d.moods).filter((m) => !moods.includes(m))].filter((m) => d.moods[m]);
    const segs = order.map((m) => `<i style="height:${((d.moods[m] / max) * 100).toFixed(2)}%;background:${moodColor(m)}"></i>`).join('');
    return `<button class="hwd${d.plays ? '' : ' none'}" data-hday="${d.key}" aria-pressed="${on}" aria-label="${isToday ? 'Today' : dayDate(dt)}, ${nPlays(d.plays)}${d.plays ? `, ${listenedLabel(d.heardS)}` : ''}"${!d.plays && !on ? ' disabled' : ''}>
      <span class="hwmin">${d.plays ? listenedLabel(d.heardS) : '—'}</span><span class="hwb" aria-hidden="true">${segs}</span>
      <span class="hwn"><span class="hwl">${name}</span><span class="hws">${isToday ? 'Today' : name[0]}</span></span><span class="hwdt">${dt.getDate()} ${MON[dt.getMonth()]}</span></button>`;
  }).join('');
  const all = `<button class="hwd hwall" data-hday="" aria-pressed="${!S.hday}" aria-label="All 7 days, ${nPlays(v.total.plays)}, ${listenedLabel(v.total.heardS)}"><span class="hwtot">${listenedLabel(v.total.heardS)}</span><span class="hwpl">${nPlays(v.total.plays)}</span><span class="hwn">All 7 days</span></button>`;
  // One box (dashboard-list-box.md §5.4): title and meta; the week strip; ♥ | moods | Played 2+ times; Play and
  // Shuffle; rows under day headers.
  const n = (m) => v.counts.mood[m] ?? 0;
  const heart = favFilter('data-ffav="history"', sel.fav, v.counts.fav, v.counts.anyFav);
  const chips = `${heart}${heart ? divider() : ''}${chip({ attrs: ['data-nmood', 'all'], on: sc.mood === 'all', label: 'Any mood', count: n('all') })}${moods.map((m) => chip({ attrs: ['data-nmood', m], on: sc.mood === m, label: moodName(m), count: n(m), dot: moodColor(m) })).join('')}${divider()}${chip({ attrs: ['data-hrep', '1'], on: sel.repeats, label: 'Played 2+ times', count: v.counts.repeats })}`;
  const head = `${titleBand({ t: title(S.hday ? histDayTitle(S.hday) : 'Last 7 days', langPart(k)), tag: 'h2', meta: `${nPlays(v.rows.length)} · ${nSongs(v.queue.length)}` })}
    <div class="hwk" role="group" aria-label="Days" data-band>${all}${cols}</div>${chipRow('Narrow', chips)}${playRow(v.queue.length)}`;
  $('screen').innerHTML = `<div class="pghead">${moreBack()}<h1 class="vh">History</h1><span class="htot">${listenedLabel(v.total.heardS)}</span></div>${langChips(v.langs)}
    ${box({ color: sel.mood !== 'all' || sel.fav ? color : null, head: head, body: '<div class="rows" id="rows"></div>', label: 'Plays', peek: sticker('history', 'half') })}`;
  if (!v.rows.length) return; // an empty week: empty columns and "0 plays", nothing more
  const yesterday = dayKeyOf(new Date(new Date().setHours(0, 0, 0, 0) - 1));
  const entries = [];
  v.groups.forEach((g, gi) => {
    const when = g.day === today ? 'Today' : g.day === yesterday ? `Yesterday<span class="hgdate"> · ${dayDate(new Date(g.start))}</span>` : dayDate(new Date(g.start));
    entries.push(`<div class="ghead hgh${gi ? '' : ' first'}"><span>${when}</span><span class="hgm">${nPlays(g.rows.length)} · ${listenedLabel(g.heardS)}</span></div>`);
    for (const r of g.rows) {
      const s = r.song, i = r.qi, at = clockOf(r.t);
      entries.push(`<div class="row g-hist" data-i="${i}" data-v="${esc(s.videoId)}" style="--c:${moodColor(s.mood)}">
        <span class="hht num">${esc(at)}</span>${thumb(s.videoId)}
        <div class="tt"><button class="play" data-i="${i}" data-fk="hplay:${esc(r.play.playId)}">${esc(s.song)}</button>${filmYear(s)}<div class="sub hph">${esc(at)} · ${esc(s.film)}</div></div>
        <div class="cr">${esc(credit(s))}</div>${moodCell(s)}<span class="hhx num">${r.times ? `×${r.times}` : ''}</span>${favBtn(s)}${moreBtn(i)}</div>`);
    }
  });
  mountRows($('rows'), entries, `history|${k}|${S.hday}|${sc.mood}|${sel.fav}|${sel.repeats}|${v.rows.length}`);
}
