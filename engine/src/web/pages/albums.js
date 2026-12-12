import { $, PAGEC, compact, esc, moodColor, thumb, thumbUrl } from '../util.js';
import { S, lang } from '../state.js';
import { albumData, albumMusic, albumSong, credit, eraBuckets, eraLabel, eraRange, favCount, favFilter, favName, favOnly, favR, groupedRows, moodCell, moodKeys, moreBtn, mountRows, narrowBar, pageTint, playRow, setView, songsHead, sticker, title } from '../lists.js';
import { yearChips } from './mixer.js';
import { favBtn } from '../favorites.js';
import { nSongs } from './home.js';
import { ICON_L } from '../ui/icons.js';
import { box, titleBand } from '../ui/box.js';


/** Albums (dashboard-albums.md): pick a film year; its albums, most viewed first. An album opens its page. */
export function renderAlbums() {
  const L = lang(), buckets = eraBuckets(L);
  const per = new Map();
  for (const a of L.albums.values()) (per.get(a.year) ?? per.set(a.year, []).get(a.year)).push(a);
  if (S.aera && !buckets.some((b) => b.key === S.aera)) S.aera = null;
  if (!per.has(S.ayear)) S.ayear = Math.max(...per.keys());
  setView({ color: PAGEC.albums });
  const n = (lo, hi) => [...per].reduce((t, [y, as]) => t + (y >= lo && y <= hi ? as.length : 0), 0);
  // A year: its albums, most viewed first. An era: newest year first, most viewed within a year, with year headings.
  const [lo, hi] = S.aera ? eraRange(S.aera) : [S.ayear, S.ayear];
  const list = [...per.entries()].filter(([y]) => y >= lo && y <= hi).flatMap(([, as]) => as).sort((x, y) => y.year - x.year || y.views - x.views);
  // one box: the year or era → era chips, year chips (album counts) → rows; no Play row, no totals (user, 2026-12-08)
  $('screen').innerHTML = `<h1 class="vh">Albums</h1>
    ${box({ color: PAGEC.albums, head: `${titleBand({ t: title('Albums', S.aera ? eraLabel(L, S.aera) : String(S.ayear)), tag: 'h2' })}
    ${yearChips(L, { era: S.aera, year: S.ayear, eraAttr: 'data-aera', yearAttr: 'data-ayear', n })}`, body: '<div class="rows"><div class="rhead g-albums"><span>#</span><span></span><span>Album</span><span class="cr">Music</span><span style="text-align:right">Songs</span><span style="text-align:right">Views</span></div><div id="rows"></div></div>', peek: sticker('albums', 'top') })}`;
  if (!list.length) { $('rows').innerHTML = '<div class="empty">No albums</div>'; return; }
  mountRows($('rows'), groupedRows(list, !!S.aera, (a, i) => { const m = albumMusic(a), n = `${a.songs.length} song${a.songs.length === 1 ? '' : 's'}`;
    return `<div class="row g-albums" data-album="${esc(a.key)}"><span class="n num">${i + 1}</span>${thumb(a.songs[0].videoId)}
    <div class="tt"><button class="play" data-album="${esc(a.key)}">${esc(a.film)}</button></div>
    <div class="cr">${m ? esc(m) : '<span class="nomus">—</span>'}<span class="pn">${m ? ' · ' : ''}${n}</span></div><span class="vw num">${a.songs.length}</span><span class="vw">${compact(a.views)}</span></div>`; }), `albums|${S.lang}|${S.aera ?? S.ayear}`);
}
export function renderAlbum() {
  const L = lang(), sc = S.sc.album;
  if (sc.mood !== 'all' && !moodKeys(L).includes(sc.mood)) sc.mood = 'all';
  const d = albumData(L, S.album, sc.mood), a = d.a;
  if (!a) { S.album = null; renderAlbums(); return; }
  const fav = !!sc.fav, songs = favOnly(d.songs, fav), md = sc.mood === 'all', m = albumMusic(a);
  setView({ list: songs, label: favName(d.title, fav), color: pageTint(sc.mood, fav, PAGEC.albums), recipe: { kind: 'album', lang: S.lang, key: a.key, mood: sc.mood, ...favR(fav) } });
  // one box: identity (picture, film, year, music) → Mood → Play → rows (most viewed first)
  $('screen').innerHTML = `<div><button class="linkbtn plain" data-place="albums">${ICON_L(16)}Albums · ${S.aera ? esc(eraLabel(L, S.aera)) : a.year}</button></div>
    ${box({ color: pageTint(sc.mood, fav, PAGEC.albums), head: `${titleBand({ wide: true, pic: `<img class="athumb" src="${thumbUrl(a.songs[0].videoId)}" alt="">`, role: 'Album', t: a.film,
      sub: `${a.year}${m ? ` · Music: ${esc(m)}` : ''} · ${nSongs(a.songs.length)}` })}
    ${narrowBar(L, { lead: favFilter('data-ffav="album"', fav, favCount(d.songs), favCount(d.all) > 0),
      moods: { sel: sc.mood, count: (x) => favOnly(d.all, fav).filter((s) => x === 'all' || s.mood === x).length } })}
    ${playRow(songs.length)}`, body: `<div class="rows">${songsHead(md, 'Singers')}<div id="rows"></div></div>`, peek: sticker('albums', 'lift') })}`;
  if (!songs.length) { $('rows').innerHTML = `<div class="empty">${fav ? 'No favorites' : 'No songs'}</div>`; return; }
  mountRows($('rows'), songs.map((s, i) => `<div class="row g-listen${md ? ' md' : ''}" data-i="${i}" data-v="${esc(s.videoId)}" style="--c:${moodColor(s.mood)}">
    <span class="n num">${i + 1}</span>${thumb(s.videoId)}
    <div class="tt"><button class="play" data-i="${i}">${esc(albumSong(s))}</button></div>
    <div class="cr">${esc(s.singers.length ? s.singers.join(', ') : credit(s))}</div>${md ? moodCell(s) : ''}<span class="vw">${compact(s.views)}</span>
    ${favBtn(s)}${moreBtn(i)}</div>`), `album|${S.lang}|${a.key}|${sc.mood}|${fav}|${songs.length}`);
}
