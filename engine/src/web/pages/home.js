import { $, ACCENT, ICON_PLAY, PAGEC, TAGC, TAGS, TAG_NAME, compact, esc, initials, moodColor, thumb, thumbUrl, yearSpan } from '../util.js';
import { S, lang } from '../state.js';
import { clearSearch, nav, navBack } from '../router.js';
import { CHIP_DIV, ICON_L, RECENT_MAX, RECENT_PAGE, albumMusic, byViews, chip, chipRow, credit, eraLabel, eraRange, favCount, favFilter, favName, favOnly, favR, favTint, filmYear, fromRecipe, groupedRows, listenRow, mixerData, moodKeys, moodName, moreBtn, mountRows, narrowBar, peekAt, peekYears, playRow, recentOf, saveScope, selCard, setView, songsHead, tint, title, titleBand, titleMood } from '../lists.js';
import { searchOpen, setSearchOpen } from './search.js';
import { FAVC, ICON_HEART_FILL, favBtn, favData, favMood } from '../favorites.js';
import { HOME_CHARTS, albumChart, renderCharts, weekChart } from './charts.js';
import { isPhone } from '../layout.js';
import { fkey, memo } from '../remote.js';


// =====================================================================================================================
// Home (dashboard-home.md §4): rows of tiles in the user's order. Each tile opens a list with small-thumbnail rows;
// remote ▶ on a tile plays it straight away.
// =====================================================================================================================
const ALL_TIME_PER_MOOD = 50; // as the server's Daily Mix pool
const span = (r) => (r.from === r.to ? `${r.from}` : `${r.from}–${r.to}`);
/** The lists Home's tiles open: New hits × mood ("new:<mood>"), Moods × the server's Moods range ("mood:<mood>",
 *  home-moods-eras.md §3), Moods × JioSaavn tag ("moodtag:<tag>", mood-corrections-and-tag-moods.md B.3), All-time hits ×
 *  mood ("all:<mood>") and × JioSaavn tag ("tag:<tag>", jiosaavn-tags.md §7).
 *  null when the key names nothing. */
function homeData(L, key) {
  const [kind, mood] = key.split(':');
  if (kind === 'tag' || kind === 'moodtag') {
    if (!TAG_NAME[mood]) return null;
    // Each stored entry by its key as stored, else its video (a re-rank can change a key); every shown song can play.
    const seen = new Set(), r = L.home.moods;
    let all = [];
    for (const e of L.tags?.[mood] ?? []) {
      const s = L.byKey.get(e.key) ?? L.byVid.get(e.videoId);
      if (!s || seen.has(s.videoId)) continue;
      seen.add(s.videoId); all.push(s);
    }
    // Moods: every tag song within the Moods years, most viewed first, uncapped like the mood tiles beside it (user,
    // 2026-12-06). All-time: the top 50.
    if (kind === 'moodtag') all = all.filter((s) => s.year >= r.from && s.year <= r.to);
    const songs = kind === 'tag' ? all.sort(byViews).slice(0, ALL_TIME_PER_MOOD) : all.sort(byViews);
    return { songs, title: `${kind === 'tag' ? 'All-time hits' : 'Moods'} · ${TAG_NAME[mood]}`, meta: kind === 'tag' ? `${songs.length} songs` : `${songs.length} songs${songs.length ? ` · ${yearSpan(songs)}` : ''}`, color: TAGC[mood] };
  }
  const order = new Map((L.newHitsOrder ?? []).map((v, i) => [v, i]));
  const byNewHits = (a, b) => (order.get(a.videoId) ?? 1e9) - (order.get(b.videoId) ?? 1e9) || b.views - a.views;
  // Any mood ("<row>:all", user 2026-12-07): every mood chip's list of that row together, once each (tags stay apart),
  // in the row's own order: New hits as ranked, Moods and All-time hits most viewed first.
  if (mood === 'all' && (kind === 'new' || kind === 'mood' || kind === 'all')) {
    const seen = new Set();
    const songs = moodKeys(L).flatMap((m) => homeData(L, `${kind}:${m}`)?.songs ?? []).filter((s) => !seen.has(s.videoId) && seen.add(s.videoId))
      .sort(kind === 'new' ? byNewHits : byViews);
    const r = L.home.moods;
    const t = { new: 'New hits', mood: `Moods · ${span(r)}`, all: 'All-time hits' }[kind];
    const meta = kind === 'new' ? `${songs.length} songs · last 12 months` : `${songs.length} songs`;
    return { songs, title: t, meta, color: moodColor('all') };
  }
  const ml = L.lists.find((l) => l.key === mood && l.kind === 'mood');
  if (!ml) return null;
  if (kind === 'new') {
    const ty = L.lists.find((l) => l.key === 'this_year')?.songs ?? [];
    const songs = ty.filter((s) => s.mood === mood).sort(byNewHits);
    return { songs, title: `New hits · ${moodName(mood)}`, meta: `${songs.length} songs · last 12 months`, color: moodColor(mood) };
  }
  if (kind === 'mood') {
    const r = L.home.moods;
    const songs = ml.songs.filter((s) => s.year >= r.from && s.year <= r.to).sort(byViews);
    return { songs, title: `${moodName(mood)} · ${span(r)}`, meta: `${songs.length} songs`, color: moodColor(mood) };
  }
  if (kind === 'all') {
    const songs = [...new Map(ml.songs.map((s) => [s.videoId, s])).values()].sort(byViews).slice(0, ALL_TIME_PER_MOOD);
    return { songs, title: `All-time hits · ${moodName(mood)}`, meta: `${songs.length} songs`, color: moodColor(mood) };
  }
  return null;
}
const MIX_LABEL = { new: 'New hit', favorite: 'Favorite', all_time: 'All-time hit' };
let MIX_COLOR;
export function start1() {
MIX_COLOR = { new: '#A6D84A', favorite: FAVC, all_time: '#E6C08A' };
}
const mixDay = (date, short) => new Date(`${date}T12:00:00`).toLocaleDateString('en', short ? { month: 'short', day: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' });
/** Today's Daily Mix as stored on the server. A stored song that no longer plays is skipped, never replaced (§5.2). */
function mixData(L) {
  const m = L.user?.dailyMix;
  if (!m) return { date: null, songs: [], counts: { new: 0, favorite: 0, all_time: 0 } };
  const songs = m.songs.map((e) => { const s = L.byKey.get(e.songKey) ?? L.byVid.get(e.videoId); return s ? { ...s, source: e.source } : null; }).filter(Boolean);
  const counts = { new: 0, favorite: 0, all_time: 0 };
  for (const s of songs) counts[s.source]++;
  return { date: m.date, songs, counts };
}
/** Tile thumbnails (§7): the first songs of the list, each from a different film; mqdefault, as song rows. */
function mosaic(songs, k) {
  const seen = new Set(), out = [];
  for (const s of songs) { if (out.length >= k) break; if (seen.has(s.tmdbId)) continue; seen.add(s.tmdbId); out.push(s); }
  return out;
}
export const nSongs = (n) => `${n.toLocaleString('en')} song${n === 1 ? '' : 's'}`;
/** Artists on Home: top singers and music directors by the views of their songs, each artist once (§4). */
function homeArtists(L, n = 8) {
  const m = new Map();
  for (const s of L.catSongs) {
    const ids = new Map([...s.singerIds.map((id) => [id, 'sung']), ...s.composerIds.map((id) => [id, 'composed'])]);
    for (const [id, role] of ids) {
      const a = m.get(id) ?? { id, name: L.artists[id]?.name ?? id, views: 0, songs: 0, sung: 0, composed: 0 };
      a.views += s.views; a.songs++; a[role] += s.views; m.set(id, a);
    }
  }
  return [...m.values()].sort((a, b) => b.views - a.views).slice(0, n).map((a) => ({ ...a, role: a.sung >= a.composed ? 'sung' : 'composed' }));
}
/** Eras row: the decades before Moods × the moods, ranges from the server (home-moods-eras.md §3). A tile shows its
 *  decade only. An era opens its own Home page (that mood, those years), with no Mixer filters. */
const homeEras = (L) => L.home.eras;
const ART_COLORS = ['#F0719B', '#F5A524', '#5DB7F0', '#FF7A59', '#A6D84A', '#C69CF4', '#5DD3C0', '#E6C08A'];

/** ‹ › for a Home row that is wider than the page (web; phones swipe). Mouse targets only: the D-pad scrolls a row by
 *  moving focus along it, and the buttons never take a focus stop. Shown only while the row overflows. */
const HSCROLL = `<span class="hscroll" hidden><button class="hsb" data-hscroll="-1" tabindex="-1" aria-label="Scroll left">${'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>'}</button><button class="hsb" data-hscroll="1" tabindex="-1" aria-label="Scroll right">${'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>'}</button></span>`;
const hScroller = (sec) => sec.querySelector('.hrow, .harts, .rpages');
/** The page content's scale (WEB SIZES): screen measurements inside it divide by this to become its own CSS pixels. */
export const wrapZoom = () => parseFloat(getComputedStyle($('main').querySelector('.wrap')).zoom) || 1;
let homeRO = null;
function syncHScroll(sec) {
  const r = hScroller(sec), box = sec.querySelector('.hscroll');
  if (!r || !box) return;
  const over = r.scrollWidth > r.clientWidth + 1;
  box.hidden = !over;
  if (!over) return;
  const [l, rt] = box.querySelectorAll('.hsb');
  l.disabled = r.scrollLeft <= 1;
  rt.disabled = r.scrollLeft + r.clientWidth >= r.scrollWidth - 1;
}
/** Scroll a row by the tiles in view (whole tiles: the row snaps to a tile's start). */
export function pageHRow(sec, dir) {
  const r = hScroller(sec), first = r?.firstElementChild;
  if (!r || !first) return;
  const step = first.getBoundingClientRect().width / wrapZoom() + parseFloat(getComputedStyle(r).columnGap || '0');
  r.scrollBy({ left: dir * Math.max(step, Math.floor((r.clientWidth + 1) / step) * step), behavior: 'smooth' });
}
function watchHomeRows() {
  homeRO?.disconnect();
  const secs = [...$('screen').querySelectorAll('.home .hsect')];
  homeRO = new ResizeObserver(() => secs.forEach(syncHScroll));
  for (const sec of secs) {
    const r = hScroller(sec);
    if (!r) continue;
    r.addEventListener('scroll', () => syncHScroll(sec), { passive: true });
    homeRO.observe(r);
    syncHScroll(sec);
  }
}

export function renderHome() {
  if (S.home) { renderHomePage(); return; }
  // A redraw (the 60 s poll, a heart) keeps each row where it was scrolled.
  const kept = new Map([...$('screen').querySelectorAll('.home .hsect')].map((sec) => [sec.getAttribute('aria-label'), hScroller(sec)?.scrollLeft ?? 0]));
  const L = lang(), moods = moodKeys(L);
  setView({});
  // One picture per tile (dashboard-home.md §7.1): the list's highest song whose film no tile drawn before it on Home
  // shows, so Moods and All-time hits don't repeat a frame; else its top song.
  // An empty list (Favorites at 0) keeps the plain card.
  const picFilms = new Set();
  const pic = (songs) => { const s = songs.find((x) => !picFilms.has(x.tmdbId)) ?? songs[0]; if (s) picFilms.add(s.tmdbId); return s; };
  const tile = (o) => { const p = pic(o.songs); return `<button class="htile ${o.size}${p ? ' pic' : ''}" data-home="${esc(o.key)}" style="--c:${o.c}" aria-label="${esc(o.aria ?? `${o.title}, ${o.count}`)}">
    ${p ? `<span class="hero" aria-hidden="true"><img loading="lazy" src="${thumbUrl(p.videoId)}" alt=""></span>` : ''}<span class="tx"><span class="tl">${o.icon ?? ''}${esc(o.title)}</span><span class="tc">${esc(o.count)}</span></span></button>`; };
  const section = (name, meta, body) => (body ? `<section class="hsect" aria-label="${esc(name)}"><div class="hsh"><h2>${esc(name)}</h2>${meta ? `<span class="m">${esc(meta)}</span>` : ''}${HSCROLL}</div>${body}</section>` : '');
  const row = (cls, tiles) => (tiles.length ? `<div class="hrow ${cls}" role="group" data-band>${tiles.join('')}</div>` : '');
  const listTiles = (kind, size) => moods.map((m) => ({ m, d: homeData(L, `${kind}:${m}`) })).filter((x) => x.d?.songs.length)
    .map(({ m, d }) => tile({ key: `${kind}:${m}`, size, c: moodColor(m), title: moodName(m), count: nSongs(d.songs.length), songs: d.songs }));
  const tagTiles = () => TAGS.map((t) => ({ t, d: homeData(L, `tag:${t}`) })).filter((x) => x.d?.songs.length) // a tag with no songs hides its tile
    .map(({ t, d }) => tile({ key: `tag:${t}`, size: 'mid', c: TAGC[t], title: TAG_NAME[t], count: nSongs(d.songs.length), songs: d.songs }));
  // Moods row: the same tags within the Moods years, after the mood tiles; no minimum size (B.3).
  const moodTagTiles = () => TAGS.map((t) => ({ t, d: homeData(L, `moodtag:${t}`) })).filter((x) => x.d?.songs.length)
    .map(({ t, d }) => tile({ key: `moodtag:${t}`, size: 'mid', c: TAGC[t], title: TAG_NAME[t], count: nSongs(d.songs.length), aria: `Moods, ${TAG_NAME[t]}, ${nSongs(d.songs.length)}`, songs: d.songs }));

  // Made for you: the Daily Mix and Favorites (always); no per-mood Favorites tiles (user, 2026-12-07).
  const mix = mixData(L), favs = favData([L], 'all');
  const made = [];
  if (mix.songs.length) made.push(tile({ key: 'mix', size: 'big', c: ACCENT, title: 'Daily Mix', count: `${mixDay(mix.date, isPhone())} · ${nSongs(mix.songs.length)}`, songs: mix.songs }));
  made.push(tile({ key: 'fav:all', size: 'big', c: FAVC, title: 'Favorites', icon: ICON_HEART_FILL(24, FAVC), count: nSongs(favs.all.length), songs: favs.all }));

  // The charts row (charts-weekly.md §5): two doors into the Charts boxes, after Recent, before New hits (user,
  // 2026-12-08). The picture is the chart's #1: the song, or the album's most viewed other song (never the same frame
  // twice). A tap opens the box on This week.
  const wk = weekChart(L, false), a1 = albumChart(L).rows[0]?.a;
  const chartTile = (sec, c, t, sub, p) => { picFilms.add(p.tmdbId); return `<button class="htile big pic" data-hchart="${sec}" style="--c:${c}" aria-label="${esc(`${t} ${sub}`)}">
    <span class="hero" aria-hidden="true"><img loading="lazy" src="${thumbUrl(p.videoId)}" alt=""></span><span class="tx"><span class="tl">${esc(t)}</span><span class="tc">${esc(sub)}</span></span></button>`; };
  const charts = [wk.songs[0] && chartTile('week', ACCENT, 'Top 25', 'Songs this week', wk.songs[0]), a1 && chartTile('albums', PAGEC.albums, 'Top 10', 'Albums this week', [...a1.songs].sort(byViews).find((x) => x.videoId !== wk.songs[0]?.videoId) ?? a1.songs[0])].filter(Boolean);

  const eraTiles = homeEras(L).flatMap((e) => moods.map((m) => {
    const ml = L.lists.find((l) => l.key === m), songs = (ml?.songs ?? []).filter((s) => s.year >= e.from && s.year <= e.to).sort(byViews);
    if (!songs.length) return '';
    return `<button class="htile era" data-hera="${esc(m)}|${e.from}-${e.to}" style="--c:${moodColor(m)}" aria-label="${esc(`${e.label}, ${moodName(m)}`)}">
      <span class="tl">${esc(e.label)}</span><span class="md"><span class="dot"></span>${esc(moodName(m))}</span>
      <span class="st" aria-hidden="true">${mosaic(songs, 2).map((s) => `<img loading="lazy" src="${thumbUrl(s.videoId)}" alt="">`).join('')}</span></button>`;
  })).filter(Boolean);

  const arts = homeArtists(L).map((a, i) => `<button class="hart" data-artist="${esc(a.id)}" data-role="${a.role}" style="--c:${ART_COLORS[i % ART_COLORS.length]}" aria-label="${esc(`${a.name}, ${nSongs(a.songs)}`)}">
    <span class="c" aria-hidden="true">${esc(initials(a.name))}</span><span class="n">${esc(a.name)}</span><span class="k">${nSongs(a.songs)}</span></button>`);

  // New albums: the server's order (home-new-albums.md); each tile is the album page's own album, so counts match.
  const albums = (L.newAlbums ?? []).map((k) => L.albums.get(k)).filter(Boolean).map((a) => {
    const m = albumMusic(a), n = nSongs(a.songs.length);
    return `<button class="htile big alb" data-album="${esc(a.key)}" aria-label="${esc(`${a.film}, ${n}${m ? `, ${m}` : ''}`)}">
      <span class="th"><img loading="lazy" src="${thumbUrl(a.songs[0].videoId)}" alt=""></span><span class="tl">${esc(a.film)}</span><span class="tc">${n}</span>${m ? `<span class="tc mu">${esc(m)}</span>` : ''}</button>`;
  });

  // Recent: the last queues started in this language, each with its songs' thumbnails (one for an album).
  const recent = recentOf(S.lang).slice(0, RECENT_MAX).map((r) => {
    const q = fromRecipe(r), one = r.kind === 'album', pics = q ? mosaic(q.songs, one ? 1 : 4) : [];
    const sub = { listen: 'Mixer', year: 'Years', artist: 'Artist', album: 'Album', search: 'Search', chart: 'Charts', home: 'Home', era: 'Home', fav: 'Favorites' }[r.kind] ?? '';
    return `<button class="rcard" data-recent="${esc(r.rkey)}" style="--c:${esc(r.color || moodColor('all'))}" aria-label="${esc(`${r.label}${r.shuffle ? ', Shuffle' : ''}`)}">
      <span class="rth${one ? ' one' : ''}" aria-hidden="true">${pics.map((s) => `<img loading="lazy" src="${thumbUrl(s.videoId)}" alt="">`).join('')}<span class="rp">${ICON_PLAY}</span></span>
      <span class="rtx"><b>${esc(r.label)}</b><span>${sub}${r.shuffle ? ' · Shuffle' : ''}</span></span></button>`;
  });

  $('screen').innerHTML = `<div class="home"><h1 class="vh">Home</h1>
    ${recent.length ? `<div class="hband">${section('Made for you', '', row('c2', made))}${section('Recent', '', `<div class="rpages" role="group" data-band>${Array.from({ length: Math.ceil(recent.length / RECENT_PAGE) }, (_, p) => `<div class="rgrid">${recent.slice(p * RECENT_PAGE, (p + 1) * RECENT_PAGE).join('')}</div>`).join('')}</div>`)}</div>` : section('Made for you', '', row('c5', made))}
    ${section(HOME_CHARTS, '', row('c5', charts))}
    ${section('New hits', 'Last 12 months', row('c5', listTiles('new', 'big')))}
    ${section('New albums', 'Last 6 months', row('c5', albums))}
    ${section('Moods', span(L.home.moods), row('c6', [...listTiles('mood', 'mid'), ...moodTagTiles()]))}
    ${section('Eras', '', row('side', eraTiles))}
    ${section('Artists', '', arts.length ? `<div class="harts" role="group" data-band>${arts.join('')}</div>` : '')}
    ${section('All-time hits', '', row('c6', [...listTiles('all', 'mid'), ...tagTiles()]))}
  </div>`;
  for (const sec of $('screen').querySelectorAll('.home .hsect')) { const x = kept.get(sec.getAttribute('aria-label')); if (x) hScroller(sec).scrollLeft = x; }
  watchHomeRows();
}

/** Home's own pages: a tile's list, Favorites, the Daily Mix. Back returns to Home. */
function renderHomePage() {
  const L = lang(), h = S.home;
  const back = `<div><button class="linkbtn plain" data-place="home">${ICON_L(16)}Home</button></div>`;
  if (h.kind === 'fav') { renderFavorites(back); return; }
  if (h.kind === 'mix') { renderMix(L, back); return; }
  if (h.kind === 'era') { renderEraPage(L, back, h); return; }
  if (h.kind === 'chart') { renderCharts(h.key === 'albums' ? 'albums' : 'week', back); return; }
  const d = homeData(L, h.key), fav = !!h.fav, md = h.key.endsWith(':all'); // Any mood: neutral card (pink with ♥), a Mood column
  if (!d) { S.home = null; renderHome(); return; }
  const songs = favOnly(d.songs, fav);
  setView({ list: songs, label: favName(d.title, fav), color: d.color, recipe: { kind: 'home', lang: S.lang, key: h.key, ...favR(fav) } });
  // One box (dashboard-list-box.md §5): the Home row's name and range → its tiles as chips (moods, then the JioSaavn
  // tags on Moods and All-time hits), the opened tile selected → Play → rows. A chip swaps the list in place.
  const kind = h.key.split(':')[0], row = kind === 'moodtag' ? 'mood' : kind === 'tag' ? 'all' : kind;
  const tagKind = row === 'mood' ? 'moodtag' : row === 'all' ? 'tag' : null;
  const range = row === 'new' ? 'Last 12 months' : row === 'mood' ? span(L.home.moods) : ''; // All-time hits: no years (user, 2026-12-08)
  const n = (k) => favOnly(homeData(L, k)?.songs ?? [], fav).length;
  const anyChip = row === 'new' || row === 'mood' || row === 'all' ? chip('data-hkey', `${row}:all`, h.key === `${row}:all`, 'Any mood', n(`${row}:all`)) : '';
  const moodChips = anyChip + moodKeys(L).map((m) => chip('data-hkey', `${row}:${m}`, h.key === `${row}:${m}`, moodName(m), n(`${row}:${m}`), moodColor(m))).join('');
  const tagChips = tagKind ? TAGS.filter((t) => homeData(L, `${tagKind}:${t}`)?.songs.length).map((t) => chip('data-hkey', `${tagKind}:${t}`, h.key === `${tagKind}:${t}`, TAG_NAME[t], n(`${tagKind}:${t}`), TAGC[t])).join('') : '';
  const name = { new: 'New hits', mood: 'Moods', all: 'All-time hits' }[row] ?? d.title;
  // The title names the chosen chip too ("Moods · Romantic", "All-time hits · Dance"); Any mood adds nothing.
  const sub = h.key.slice(kind.length + 1), picked = md ? null : titleMood(sub);
  // The ♥ shows once any list of this Home row holds a favorite, so it stays put as the chips change.
  const rowKeys = [...moodKeys(L).map((m) => `${row}:${m}`), ...(tagKind ? TAGS.map((t) => `${tagKind}:${t}`) : [])];
  const heart = favFilter('data-ffav="home"', fav, favCount(d.songs), rowKeys.some((k) => favCount(homeData(L, k)?.songs ?? []) > 0));
  $('screen').innerHTML = `${back}${selCard(md ? favTint(null, fav) : d.color, `${titleBand({ t: name, mood: picked, meta: esc(range) })}${chipRow('Mood', `${heart}${moodChips}${tagChips ? `${CHIP_DIV}${tagChips}` : ''}`)}${playRow(songs.length)}`, // the years once, under the title (user, 2026-12-08)
    `<div class="rows">${songsHead(md)}<div id="rows"></div></div>`, { peek: row === 'new' ? peekAt('lift', 'newhits') : row === 'all' ? peekAt('lift', 'alltime') : row === 'mood' ? peekAt('lift', 'moods') : '' })}`;
  if (!songs.length) { $('rows').innerHTML = `<div class="empty">${fav ? 'No favorites' : 'No songs'}</div>`; return; }
  mountRows($('rows'), songs.map((s, i) => listenRow(s, i, i + 1, md)), `home|${S.lang}|${h.key}|${fav}|${songs.length}`);
}

/** An Eras tile's page: the era's years as the title, mood chips (switching keeps the era), newest year first with year
 *  headings (dashboard-list-box.md §5). */
function renderEraPage(L, back, h) {
  const d = mixerData(L, h.mood, h.era);
  if (!d?.songs.length) { S.home = null; renderHome(); return; }
  const fav = !!h.fav, songs = favOnly(d.songs, fav), color = d.color ?? (fav ? FAVC : moodColor(h.mood)), md = h.mood === 'all';
  setView({ list: songs, label: favName(d.title, fav), color, grouped: d.grouped, recipe: { kind: 'era', lang: S.lang, mood: h.mood, era: h.era, ...favR(fav) } });
  const [lo, hi] = eraRange(h.era) ?? [0, -1], years = hi - lo + 1;
  $('screen').innerHTML = `${back}${selCard(favTint(tint(h.mood), fav), `${titleBand({ t: title('Eras', eraLabel(L, h.era)), mood: md ? null : titleMood(h.mood), meta: years > 1 ? `${years} years` : '' })}
    ${narrowBar(L, { lead: favFilter('data-ffav="era"', fav, favCount(d.songs), favCount(mixerData(L, 'all', h.era)?.songs ?? []) > 0),
      moods: { sel: h.mood, attr: 'data-eramood', count: (m) => favOnly(mixerData(L, m, h.era)?.songs ?? [], fav).length } })}
    ${playRow(songs.length, songs.length > 1 ? 'newest year first' : '')}`, `<div class="rows">${songsHead(md)}<div id="rows"></div></div>`, { peek: peekYears(lo, hi) })}`;
  if (!songs.length) { $('rows').innerHTML = '<div class="empty">No favorites</div>'; return; }
  mountRows($('rows'), groupedRows(songs, d.grouped, (s, i) => listenRow(s, i, i + 1, md)), `era|${S.lang}|${h.mood}|${h.era}|${fav}|${songs.length}`);
}

const addedDay = (iso) => {
  const d = new Date(iso), t = new Date();
  if (d.toDateString() === t.toDateString()) return 'Today';
  if (d.toDateString() === new Date(t - 86_400_000).toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en', d.getFullYear() === t.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
};
/** Favorites (board FavoritesB): one box, ♥ Favorites → mood chips with counts → Play; newest hearted first, with an
 *  Added column. Tint: Favorites pink with Any mood, else the mood's colour. */
function renderFavorites(back) {
  const L = lang(), moods = moodKeys(L); // the global switch's language (ADR-026, amended 2026-12-08)
  if (S.favMood !== 'all' && !moods.includes(S.favMood)) S.favMood = 'all';
  const mood = S.favMood, d = favData([L], mood), songs = d.songs;
  setView({ list: songs, label: d.title, color: d.color, recipe: { kind: 'fav', lang: L.language, mood } });
  const count = (m) => (m === 'all' ? d.all.length : d.all.filter((s) => favMood(s) === m).length);
  const head = `${titleBand({ t: 'Favorites', color: FAVC, icon: ICON_HEART_FILL(28, FAVC) })}
    ${narrowBar(L, { moods: { sel: mood, attr: 'data-favmood', count, keys: moods } })}
    ${playRow(songs.length)}`;
  $('screen').innerHTML = `${back}${selCard(d.color, head, `<div class="rows"><div class="rhead g-favs"><span>#</span><span></span><span>Song</span><span class="cr">Singers · Music</span><span>Added</span><span style="text-align:right">Views</span><span></span><span></span></div><div id="rows"></div></div>`, { peek: peekAt('lift', 'favorites') })}`;
  if (!songs.length) { $('rows').innerHTML = `<div class="empty">No favorites</div>`; return; }
  mountRows($('rows'), songs.map((s, i) => `<div class="row g-favs" data-i="${i}" data-v="${esc(s.videoId)}" style="--c:${moodColor(s.mood)}">
    <span class="n num">${i + 1}</span>${thumb(s.videoId)}
    <div class="tt"><button class="play" data-i="${i}">${esc(s.song)}</button>${filmYear(s)}</div>
    <div class="cr">${esc(credit(s))}</div><span class="added">${esc(addedDay(s.addedAt))}</span><span class="vw">${compact(s.views)}</span>
    ${favBtn(s)}${moreBtn(i)}</div>`), `favs|${L.language}|${mood}|${songs.length}`);
}
/** The Daily Mix (board HomeDailyMix): date and count, Play, Shuffle, the actual split, a source label on each row. */
function renderMix(L, back) {
  const m = mixData(L), songs = m.songs;
  setView({ list: songs, label: 'Daily Mix', color: ACCENT, recipe: { kind: 'mix', lang: S.lang } });
  const parts = ['new', 'favorite', 'all_time'], name = { new: 'New hits', favorite: 'Favorites', all_time: 'All-time hits' };
  const split = songs.length ? `<div class="splitbar" role="img" aria-label="${esc(parts.map((p) => `${m.counts[p]} ${name[p].toLowerCase()}`).join(', '))}">${parts.filter((p) => m.counts[p]).map((p) => `<span style="flex:${m.counts[p]} 1 0;background:${MIX_COLOR[p]}"></span>`).join('')}</div>
    <div class="splitlg">${parts.map((p) => `<span><i style="background:${MIX_COLOR[p]}"></i>${name[p]} · ${m.counts[p]}</span>`).join('')}</div>` : '';
  const head = `${titleBand({ t: 'Daily Mix', color: ACCENT, meta: m.date ? esc(mixDay(m.date)) : '' })}${split}${playRow(songs.length)}`;
  $('screen').innerHTML = `${back}${selCard(ACCENT, head, `<div class="rows"><div class="rhead g-mix"><span>#</span><span></span><span>Song</span><span class="cr">Singers · Music</span><span>From</span><span style="text-align:right">Views</span><span></span><span></span></div><div id="rows"></div></div>`, { peek: peekAt('lift sun', 'mix') })}`;
  if (!songs.length) { $('rows').innerHTML = '<div class="empty">No songs</div>'; return; }
  mountRows($('rows'), songs.map((s, i) => `<div class="row g-mix" data-i="${i}" data-v="${esc(s.videoId)}" style="--c:${moodColor(s.mood)}">
    <span class="n num">${i + 1}</span>${thumb(s.videoId)}
    <div class="tt"><button class="play" data-i="${i}">${esc(s.song)}</button>${filmYear(s)}</div>
    <div class="cr">${esc(credit(s))}</div><span class="srcl s-${s.source}">${MIX_LABEL[s.source]}</span><span class="vw">${compact(s.views)}</span>
    ${favBtn(s)}${moreBtn(i)}</div>`), `mix|${S.lang}|${m.date}`);
}
/** Where Back returns when a page was opened from Home (Home itself, or the Home list it was opened from) or from
 *  Charts (an album from Top 10 albums, an artist from Artists on top). Elsewhere null: the page's own Back applies. */
export const homeFrom = () => (S.q ? searchFrom() : S.place === 'home' ? { home: S.home } : S.place === 'charts' ? { place: 'charts' } : null);
/** A page opened from search results (dashboard-fixes-2026-12-10.md F4/F5): enough to draw the results again as they
 *  were (query, language, the page under the search, expanded boxes, the focused row); the scroll position is kept by
 *  the search's own scroll identity. */
function searchFrom() {
  const a = document.activeElement;
  return { search: { q: S.q, lang: S.lang, place: S.place, home: S.home, from: S.from, artist: S.artist, album: S.album, person: S.person,
    sc: { ...S.sc.search }, open: { ...searchOpen }, fk: (a && $('screen').contains(a) ? fkey(a) : null) ?? memo.get('search') ?? null } };
}
export function fromLabel(f) {
  if (f?.search) return `“${f.search.q}”`;
  if (f?.place === 'charts') return 'Charts';
  const h = f?.home;
  if (!h) return 'Home';
  if (h.kind === 'mix') return 'Daily Mix';
  if (h.kind === 'fav') return 'Favorites';
  if (h.kind === 'chart') return h.key === 'albums' ? 'Top 10 Albums' : 'Top 25 Songs';
  if (h.kind === 'era') return mixerData(lang(), h.mood, h.era)?.title ?? 'Home';
  return homeData(lang(), h.key)?.title ?? 'Home';
}
export function backHome() {
  const f = S.from;
  if (f?.search) { // back to the search results: same query and language, boxes as they were, focus on the same row
    const o = f.search;
    Object.assign(S, { place: o.place, home: o.home, from: o.from, artist: o.artist, album: o.album, person: o.person ?? null, customOpen: false });
    if (S.data.languages.some((l) => l.language === o.lang)) S.lang = o.lang;
    S.q = o.q; $('q').value = o.q; S.sc.search = { ...o.sc };
    setSearchOpen({ ...o.open });
    if (o.fk) memo.set('search', o.fk);
    navBack();
    return;
  }
  S.from = null; S.place = f?.place ?? 'home'; S.home = f?.home ?? null; S.artist = null; S.album = null;
  clearSearch(false);
  navBack();
}
/** Open a Home tile: a list, Favorites (on a mood) or the Daily Mix. */
/** Home's Trending now row: that box alone on its own page, on This week (user, 2026-12-08: not the whole Charts page). */
export function openChartBox(sec) {
  clearSearch(false);
  Object.assign(S, { place: 'home', home: { kind: 'chart', key: sec === 'albums' ? 'albums' : 'week' } });
  if (sec === 'albums') S.sc.charts.alb = 'week'; else S.sc.charts.top = 'all';
  saveScope();
  nav();
}
export function openHome(key) {
  clearSearch(false);
  S.place = 'home';
  if (key === 'mix') S.home = { kind: 'mix' };
  else if (key.startsWith('fav:')) { S.home = { kind: 'fav' }; S.favMood = key.slice(4); }
  else S.home = { kind: 'list', key };
  nav();
}
/** What a Home tile plays when remote ▶ starts it from Home (and what Recent replays). */
export function homeQueue(L, key, fav = false) {
  if (key === 'mix') { const m = mixData(L); return { songs: m.songs, label: 'Daily Mix', color: ACCENT, recipe: { kind: 'mix', lang: L.language } }; }
  if (key.startsWith('fav:')) { const d = favData([L], key.slice(4)); return { songs: d.songs, label: d.title, color: d.color, recipe: { kind: 'fav', lang: L.language, mood: key.slice(4) } }; }
  const d = homeData(L, key);
  return d && { songs: favOnly(d.songs, fav), label: favName(d.title, fav), color: d.color, recipe: { kind: 'home', lang: L.language, key, ...favR(fav) } };
}
