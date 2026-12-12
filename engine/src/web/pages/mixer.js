import { $, moodColor } from '../util.js';
import { S, lang } from '../state.js';
import { LAST12, chip, chipRow, eraBuckets, eraLabel, eraRange, favCount, favFilter, favName, favOnly, favR, favTint, groupedRows, listenRow, mixerData, mixerKey, moodKeys, moodName, mountRows, narrowBar, peek, playRow, saveScope, selCard, setView, songsHead, title, titleBand, titleMood } from '../lists.js';


// ---- Mixer (dashboard-mixer.md, dashboard-list-box.md §5.4): one box titled "Mixer · <years> · <mood>": ♥ + mood chips,
// the eras, the open era's years (the Years page joined the Mixer, user 2026-12-08), Play, then the songs. The charts live
// on Home and Charts, Recent on Home.
export function renderListen() {
  const L = lang(), sc = S.sc.listen;
  const k = mixerKey(L, S.listen ?? 'romantic', sc.era);
  if (k.mood !== S.listen || k.era !== sc.era) { S.listen = k.mood; sc.era = k.era; saveScope(); }
  const mood = S.listen, fav = !!sc.fav;
  // A mood with nothing in the chosen years stays pressable: it opens on all years (the click handler).
  const moodChips = ['all', ...moodKeys(L)].map((m) => chip('data-listen', m, m === mood, m === 'all' ? 'All moods' : moodName(m),
    favOnly(mixerData(L, m, sc.era)?.songs ?? [], fav).length, m === 'all' ? null : moodColor(m)).replace(' disabled', '')).join('');
  const d = mixerData(L, mood, sc.era);
  if (!d) { $('screen').innerHTML = `${selCard(null, titleBand({ t: 'Mixer' }), '<div class="empty">No playlists</div>')}`; return; }
  const songs = favOnly(d.songs, fav), color = favTint(d.color, fav);
  setView({ list: songs, label: favName(d.title, fav), color: color ?? moodColor('all'), grouped: d.grouped, recipe: { kind: 'listen', lang: S.lang, mood, era: sc.era, ...favR(fav) } });
  const any = favCount(mixerData(L, mood, 'all')?.songs ?? []) + favCount(mixerData(L, mood, LAST12)?.songs ?? []) > 0;
  // one box: "Mixer · 2023 · Romantic" → ♥ + mood chips → eras → the open era's years → Play → list
  const yrs = sc.era === LAST12 ? 'Last 12 months' : eraLabel(L, sc.era);
  $('screen').innerHTML = `${selCard(color, `${titleBand({ t: title('Mixer', yrs), mood: titleMood(mood) })}
    ${chipRow('Mood', favFilter('data-ffav="listen"', fav, favCount(d.songs), any) + moodChips)}
    ${narrowBar(L, { eras: { sel: sc.era, last12: true, years: true, count: (e) => favOnly(mixerData(L, mood, e)?.songs ?? [], fav).length } })}
    ${playRow(songs.length)}`,
    `<div class="rows">${songsHead(d.allMoods)}<div id="rows"></div></div>`, { peek: peek('mixer') })}`;
  if (!songs.length) { $('rows').innerHTML = `<div class="empty">${fav ? 'No favorites' : 'No songs'}</div>`; return; }
  mountRows($('rows'), groupedRows(songs, d.grouped, (s, i) => listenRow(s, i, i + 1, d.allMoods)), `listen|${S.lang}|${mood}|${sc.era}|${fav}|${songs.length}`);
}

/** Albums (dashboard-list-box.md §5.4): the year picker as two chip rows inside the box: the eras, then the
 *  years of the open era (the chosen era, or the chosen year's). An era chip chooses the whole era; the open era's chip is
 *  outlined while one of its years is chosen. `o`: { era, year, eraAttr, yearAttr, n(lo, hi) → count }. */
export function yearChips(L, o) {
  const buckets = eraBuckets(L), inEra = (y, k) => { const [lo, hi] = eraRange(k); return y >= lo && y <= hi; };
  const open = o.era ?? buckets.find((b) => inEra(o.year, b.key))?.key;
  const eras = buckets.map((b) => {
    const c = chip(o.eraAttr, b.key, o.era === b.key, b.label, o.n(...eraRange(b.key)));
    return b.key === open && o.era !== b.key ? c.replace('class="chip"', 'class="chip open"') : c;
  }).join('');
  const years = open ? L.years.map((y) => y.year).filter((y) => inEra(y, open)).sort((a, b) => b - a)
    .map((y) => chip(o.yearAttr, y, !o.era && y === o.year, String(y), o.n(y, y))).join('') : '';
  return `<div class="narrow" role="group" aria-label="Years"><div class="nrow" role="group" aria-label="Era" data-band>${eras}</div><div class="nrow" role="group" aria-label="Year" data-band>${years}</div></div>`;
}
