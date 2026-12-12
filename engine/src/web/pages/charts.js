import { $, ACCENT, MOODC, PAGEC, compact, esc, initials, moodColor, thumb } from '../util.js';
import { S, SECS, lang } from '../state.js';
import { albumGains, markLabel, moveOf, nextToCross, recentClub, weeklyChart, windowChart } from '../core/charts.js';
import { albumMusic, byViews, credit, eraLabel, favCount, favFilter, favR, filmYear, inEra, mkView, moodCell, moodKeys, moodName, moreBack, moreBtn, peek, peekAt, playRow, selCard, setView, songsHead, title, titleBand } from '../lists.js';
import { favBtn, isFav } from '../favorites.js';
import { chip, chipRow, divider } from '../ui/chip.js';


// ---- Charts (charts-health.md §3): listening charts; every song chart is a queue like any other list ----
export const HOME_CHARTS = 'Trending now'; // Home's row of Top 25 and Top 10 tiles (user, 2026-12-08: covers songs and albums)
const CHART_ALLTIME = 50, CHART_YEAR = 10, CHART_ARTISTS = 10, CHART_WEEK = 25, CHART_ALBUMS = 10, NEXT_TO_CROSS = 5;
const MILEC = '#4FD1D9'; // Milestones (charts-weekly.md §2): apart from the Albums gold and the moods
const CHART_MOODS = ['soulful', 'romantic', 'party']; // top to bottom in a column; Party sits on the baseline
const viewsTag = (v) => (v >= 1e9 ? '1B+' : v >= 5e8 ? '500M+' : '');
export const CHART_ALIAS = { rising: 'new_hits', gaining: 'trending' }; // Recent entries saved before the rename (chart-playlists.md §3)
export const shortDay = (d) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const times = (m) => String(m < 10 ? Math.round(m * 10) / 10 : Math.round(m));
/** One chart's songs, label and per-song figure ([main, dimmed]); also rebuilds a Recent chart queue from today's data. */
export function chartData(L, r) {
  const at = (id) => L.catByVid.get(id);
  const chart = CHART_ALIAS[r.chart] ?? r.chart;
  const fav = !!r.fav, mood = r.mood && r.mood !== 'all' && moodKeys(L).includes(r.mood) ? r.mood : 'all', inMood = (s) => (mood === 'all' || s.mood === mood) && (!fav || isFav(s));
  if (chart === 'new_hits') {
    const week = L.newHits.basis === 'week';
    const xs = L.newHits.songs.map((x) => [at(x.videoId), x]).filter((x) => x[0] && inMood(x[0]));
    return { songs: xs.map((x) => x[0]), fig: new Map(xs.map(([s, x]) => [s.videoId, week ? [`+${compact(x.gain)}`, ' this week'] : [`${compact(x.perDay)} a day`]])), label: title('New hits', mood === 'all' ? '' : moodName(mood), fav ? 'Favorites' : ''), color: mood === 'all' ? ACCENT : moodColor(mood), wide: true }; // Any mood: coral (swapped with All time hits, user 2026-12-08)
  }
  if (chart === 'trending') {
    if (!L.trending) return null;
    const all = L.trending.songs.map((x) => [at(x.videoId), x]).filter((x) => x[0]);
    if (!all.length) return null; // hidden when nothing trends; with ♥ an empty list still shows
    const xs = all.filter((x) => !fav || isFav(x[0]));
    return { songs: xs.map((x) => x[0]), fig: new Map(xs.map(([s, x]) => [s.videoId, [`+${compact(x.gain)}`, ` · ${times(x.momentum)}× usual`]])), label: title('Trending this week', fav ? 'Favorites' : ''), color: ACCENT, wide: true };
  }
  if (chart === 'alltime') {
    const songs = L.catSongs.filter((s) => inEra(r.era)(s) && inMood(s)).sort(byViews).slice(0, CHART_ALLTIME);
    return { songs, fig: new Map(songs.map((s) => [s.videoId, [compact(s.views)]])), label: title('All time hits', mood === 'all' ? '' : moodName(mood), eraLabel(L, r.era), fav ? 'Favorites' : ''), color: mood === 'all' ? MOODC.this_year : moodColor(mood), tags: true }; // Any mood: lime
  }
  if (chart === 'week') return weekChart(L, fav, r.span);
  if (chart === 'miles') return milesData(L, r.mile === 'club' ? 'club' : 'week', fav);
  if (chart === 'year') {
    const songs = L.catSongs.filter((s) => s.year === r.year && (!fav || isFav(s))).sort(byViews).slice(0, CHART_YEAR);
    return { songs, fig: new Map(songs.map((s) => [s.videoId, [compact(s.views)]])), label: title(`${r.year} · top ${CHART_YEAR}`, fav ? 'Favorites' : ''), color: ACCENT };
  }
  return null;
}
// ---- Charts page: Top 25 this week, Top 10 albums this week, Milestones (charts-weekly.md) ----
const weekOf = (L) => ({ cycles: [], since: null, gains: {}, crossed: [], from: null, joined: [], ...L.weeks });
/** Views a day since release (at least one day): the charts' figure before the first weekly gains exist. */
const perDayOf = (s, today) => Math.round(s.views / Math.max(1, Math.floor((today - Date.parse(s.releaseDate)) / 86_400_000)));
/** Top 25 Songs: catalog songs of every year by this week's gain, with movement once there is an earlier week, or
 *  (`span` 'q') by the total gained over the weeks kept; before any weekly gain, both by views a day.
 *  No release-year filter (user, 2026-12-08: the chart is already a time window). */
export function weekChart(L, fav, span) {
  const W = weekOf(L), pool = L.catSongs, q = span === 'q';
  const base = { label: title('Top 25 Songs', q ? 'Last 3 months' : '', fav ? 'Favorites' : ''), color: ACCENT, wide: true };
  if (W.cycles.length) {
    const items = pool.filter((s) => W.gains[s.videoId]).map((s) => ({ id: s.videoId, gains: W.gains[s.videoId] }));
    const c = q ? windowChart(items, CHART_WEEK) : weeklyChart(items, CHART_WEEK);
    const rows = c.rows.map((x) => ({ ...x, s: L.catByVid.get(x.id) })).filter((x) => !fav || isFav(x.s));
    return { ...base, basis: q ? 'q' : 'week', moves: c.moves, songs: rows.map((x) => x.s), meta: new Map(rows.map((x) => [x.id, x])), fig: new Map(rows.map((x) => [x.id, [`+${compact(x.gain)}`]])) };
  }
  const today = Date.parse(S.data.generatedAt.slice(0, 10));
  const xs = pool.map((s) => [s, perDayOf(s, today)]).sort((a, b) => b[1] - a[1]).slice(0, CHART_WEEK).filter(([s]) => !fav || isFav(s));
  return { ...base, basis: 'day', moves: false, songs: xs.map((x) => x[0]), fig: new Map(xs.map(([s, n]) => [s.videoId, [`${compact(n)} a day`]])) };
}
/** Top 10 Albums: each film's songs' gains summed, week by week, over films of every year; This week, or (`span` 'q')
 *  the total over the weeks kept. */
export function albumChart(L, span) {
  const W = weekOf(L), albums = [...L.albums.values()], q = span === 'q';
  if (W.cycles.length) {
    const items = albums.map((a) => ({ id: a.key, a, gains: albumGains(a.songs, W.gains) })).filter((x) => x.gains.some((g) => g != null));
    const c = q ? windowChart(items, CHART_ALBUMS) : weeklyChart(items, CHART_ALBUMS), byKey = new Map(items.map((x) => [x.id, x.a]));
    const counted = (s) => (q ? W.gains[s.videoId]?.some((g) => g != null) : W.gains[s.videoId]?.[0] != null);
    return { basis: q ? 'q' : 'week', moves: c.moves, rows: c.rows.map((x) => { const a = byKey.get(x.id); return { ...x, a, windowed: q, n: a.songs.filter(counted).length, fig: `+${compact(x.gain)}` }; }) };
  }
  const today = Date.parse(S.data.generatedAt.slice(0, 10));
  // Before weekly gains: catalog songs only, as Top 25 (a fresh upload's first days would swamp views a day).
  const xs = albums.map((a) => [a, a.songs.filter((s) => L.catByVid.has(s.videoId))]).filter(([, ss]) => ss.length)
    .map(([a, ss]) => [a, ss.reduce((t, s) => t + perDayOf(s, today), 0), ss.length]).sort((x, y) => y[1] - x[1]).slice(0, CHART_ALBUMS);
  return { basis: 'day', moves: false, rows: xs.map(([a, n, k], i) => ({ id: a.key, a, place: i + 1, n: k, fig: `${compact(n)} a day` })) };
}
/** Milestones: 'week' = songs that passed 100M / 500M / every billion this week, then the five nearest their next one;
 *  'club' = the Recent 1B club: songs that joined in the history kept, latest first (badge 1B, "Joined Dec 3"), then
 *  every other song over 1B, newest release first. Rows carry their badge ([class, label]) and figure. */
function milesData(L, mile, fav) {
  const W = weekOf(L), shown = [...L.byVid.values()], keep = (x) => !fav || isFav(x.s);
  let rows;
  if (mile === 'club') rows = recentClub(shown, W.joined).map((x, i) => (x.on ? { s: x.s, badge: ['hit', '1B'], fig: [compact(x.s.views), ` · Joined ${shortDay(x.on)}`] } : { s: x.s, badge: ['place', String(i + 1)], fig: [compact(x.s.views)] }));
  else rows = [
    ...W.crossed.map((c) => ({ s: L.byVid.get(c.videoId), mark: c.mark })).filter((x) => x.s).map((x) => ({ s: x.s, group: 'Crossed', badge: ['hit', markLabel(x.mark)], fig: [compact(x.s.views)] })),
    ...nextToCross(shown.filter((s) => !W.crossed.some((c) => c.videoId === s.videoId)), W.gains, NEXT_TO_CROSS).map((x) => ({ s: x.s, group: 'Next to cross', badge: ['to', markLabel(x.mark)], prog: x })),
  ];
  rows = rows.filter(keep);
  return { songs: rows.map((x) => x.s), rows, fig: new Map(), label: title(mile === 'club' ? 'Recent 1B club' : 'Milestones', fav ? 'Favorites' : ''), color: MILEC };
}
const mvBadge = (mv) => (mv ? `<span class="mv ${mv[0]}">${esc(mv[1])}</span>` : '<span class="mv"></span>');
/** A Top 25 row once there is movement: place, movement, the song, its gain, weeks on the chart, best place. */
function weekRow(d, s, i) {
  const m = d.meta.get(s.videoId), [main] = d.fig.get(s.videoId) ?? [''];
  return `<div class="row chart g-week" data-i="${i}" data-v="${esc(s.videoId)}" style="--c:${moodColor(s.mood)}">
    <span class="n rk2 num">${m.place}</span>${mvBadge(moveOf(m, d.moves))}${thumb(s.videoId)}
    <div class="tt"><button class="play" data-i="${i}">${esc(s.song)}</button>${filmYear(s)}</div>
    <div class="cr">${esc(credit(s))}</div><span class="vw">${esc(main)}<span class="pw"> · ${m.weeks} wk${m.weeks === 1 ? '' : 's'}</span></span><span class="wk">${m.weeks}</span><span class="bst">${m.best ?? '—'}</span>
    ${favBtn(s)}${moreBtn(i)}</div>`;
}
const weekHead = (h) => `<div class="rhead g-week"><span>#</span><span></span><span></span><span>Song</span><span class="cr">Singers · Music</span><span style="text-align:right">${h}</span><span class="wk">Weeks</span><span class="bst">Best</span><span></span><span></span></div>`;
/** A Milestones row: the badge (passed, next or 1B-club place), the song, its views or its way to the next milestone. */
function mileRow(x, i) {
  const s = x.s, p = x.prog;
  const fig = p
    ? `<span class="vw mprog"><span>${compact(s.views)} → <b>${markLabel(p.mark)}</b></span><i style="--p:${Math.min(100, Math.floor(p.share * 100))}%"></i>${p.eta ? `<small>${esc(p.eta)}</small>` : ''}</span>`
    : `<span class="vw">${esc(x.fig[0])}${x.fig[1] ? `<span class="dim">${esc(x.fig[1])}</span>` : ''}</span>`;
  return `<div class="row chart g-mile" data-i="${i}" data-v="${esc(s.videoId)}" style="--c:${moodColor(s.mood)}">
    <span class="mbadge ${x.badge[0]}">${esc(x.badge[1])}</span>${thumb(s.videoId)}
    <div class="tt"><button class="play" data-i="${i}">${esc(s.song)}</button>${filmYear(s)}</div>
    <div class="cr">${esc(credit(s))}</div>${fig}
    ${favBtn(s)}${moreBtn(i)}</div>`;
}
/** A Top 10 albums row: place, movement, the album (opens it), its music, songs counted, this week's gain, weeks. */
function albumWeekRow(x, moves) {
  const a = x.a, m = albumMusic(a);
  return `<div class="row g-walb${moves ? '' : ' nomv'}" data-album="${esc(a.key)}"><span class="n rk2 num">${x.place}</span>${moves ? mvBadge(moveOf(x, true)) : ''}${thumb(a.songs[0].videoId)}
    <div class="tt"><button class="play" data-album="${esc(a.key)}">${esc(a.film)}</button><div class="sub">${a.year} · ${x.n} song${x.n === 1 ? '' : 's'}${x.windowed && x.best ? ` · best #${x.best}` : ''}</div></div>
    <div class="cr">${m ? esc(m) : '<span class="nomus">—</span>'}</div><span class="vw">${esc(x.fig)}${moves ? `<span class="pw"> · ${x.weeks} wk${x.weeks === 1 ? '' : 's'}</span>` : ''}</span>${moves ? `<span class="wk">${x.weeks}</span>` : ''}</div>`;
}
/** Artists over some songs: songs and total views per artist in a role. */
function tallyArtists(L, songs, role) {
  const key = role === 'sung' ? 'singerIds' : 'composerIds', m = new Map();
  for (const s of songs) for (const id of s[key]) {
    const a = m.get(id) ?? { id, name: L.artists[id]?.name ?? id, songs: 0, views: 0 };
    a.songs++; a.views += s.views; m.set(id, a);
  }
  return [...m.values()];
}
function chartRow(d, s, i) {
  const tag = d.tags ? viewsTag(s.views) : '';
  const [main, dim] = d.fig.get(s.videoId) ?? [''];
  return `<div class="row chart g-listen md${d.wide ? ' wide' : ''}" data-i="${i}" data-v="${esc(s.videoId)}" style="--c:${moodColor(s.mood)}">
    <span class="n num">${i + 1}</span>${thumb(s.videoId)}
    <div class="tt"><button class="play" data-i="${i}">${esc(s.song)}${tag ? `<span class="tag n">${tag}</span>` : ''}</button>${filmYear(s)}</div>
    <div class="cr">${esc(credit(s))}</div>${moodCell(s)}<span class="vw">${esc(main)}${dim ? `<span class="dim">${esc(dim)}</span>` : ''}</span>
    ${favBtn(s)}${moreBtn(i)}</div>`;
}
const chartHead = (d, head) => songsHead(true).replace('rhead g-listen', `rhead g-listen${d.wide ? ' wide' : ''}`).replace('>Views<', `>${esc(head)}<`);
const chartRows = (d, head) => (d.songs.length
  ? `<div class="rows">${chartHead(d, head)}${d.songs.map((s, i) => chartRow(d, s, i)).join('')}</div>`
  : '<div class="empty">No songs</div>');
/** A playable section: its own view (Play, Shuffle, rows, ⋯) in one box: the section's name → its filters (`o.filters`)
 *  → Play row with grey extras (`o.extra`) → rows (dashboard-list-box.md §5). */
function chartSection(sec, d, o) {
  SECS[sec] = mkView({ list: d.songs, label: d.label, color: d.color, recipe: o.recipe });
  return selCard(d.color, `${titleBand({ t: o.name, tag: 'h2' })}${o.filters ?? ''}${playRow(d.songs.length, o.extra ?? '', o.shuffle !== false)}`, o.body ?? chartRows(d, o.head),
    { cls: 'csec', attrs: ` data-sec="${sec}" aria-label="${esc(o.name)}"`, peek: o.peek && peekAt(o.peekAt ?? '', o.peek) });
}

/** The Charts page, or with `only` ('week' | 'albums') just that box: a Home tile's own page (charts-weekly.md §5),
 *  `back` leading it, never the rest of Charts. */
export function renderCharts(only = null, back = '') {
  const L = lang(), sc = S.sc.charts;
  setView({});
  const rc = (chart, extra = {}) => ({ kind: 'chart', lang: S.lang, chart, ...extra });
  let html = only ? back : `<div class="pghead">${moreBack()}<h1 class="vh">Charts</h1></div>`;

  // Each song chart has its own ♥ (sc.wfav, mfav, yfav), counting what it would play once pressed.
  const nFav = (r) => chartData(L, { ...r, fav: true })?.songs.length ?? 0, anyCat = favCount(L.catSongs) > 0;
  const heart = (w, on, r, any) => { const n = nFav(r); return favFilter(`data-ffav="chart:${w}"`, on, n, any || n > 0); };
  const W = weekOf(L), span = W.cycles.length ? `${esc(shortDay(W.since ?? W.cycles[0]))} – ${esc(shortDay(W.cycles[0]))}` : '';

  // Top 25 Songs (charts-weekly.md §2): This week · Last 3 months, always shown (user, 2026-12-08: while history is
  // short both rank the same weeks) · Biggest jumps (Trending), only when a song qualifies.
  const jumps = !!chartData(L, rc('trending'));
  if ((sc.top === 'jumps' && !jumps) || !['all', 'q', 'jumps'].includes(sc.top)) sc.top = 'all'; // 'year' (a dropped chip) may still be in a saved scope
  const topChips = `${chip({ attrs: ['data-ctop', 'all'], on: sc.top === 'all', label: 'This week' })}${chip({ attrs: ['data-ctop', 'q'], on: sc.top === 'q', label: 'Last 3 months' })}${jumps ? chip({ attrs: ['data-ctop', 'jumps'], on: sc.top === 'jumps', label: 'Biggest jumps' }) : ''}`;
  const topR = (fav) => (sc.top === 'jumps' ? rc('trending', fav) : rc('week', { ...(sc.top === 'q' ? { span: 'q' } : {}), ...fav }));
  const wr = topR(favR(sc.wfav)), wd = chartData(L, wr);
  const qspan = W.cycles.length ? `${esc(shortDay(W.from ?? W.since ?? W.cycles[0]))} – ${esc(shortDay(W.cycles[0]))}` : '';
  if (!only || only === 'week') html += chartSection('week', wd, {
    name: 'Top 25 Songs', peek: 'trending', recipe: wr, extra: sc.top === 'q' ? qspan : span,
    head: sc.top === 'jumps' || wd.basis === 'week' ? 'This week' : wd.basis === 'q' ? 'Last 3 months' : 'Per day',
    filters: chipRow('Top 25', `${heart('w', sc.wfav, topR({}), anyCat)}${topChips}`),
    body: wd.moves || wd.basis === 'q' ? (wd.songs.length ? `<div class="rows">${weekHead(wd.basis === 'q' ? 'Last 3 months' : 'This week')}${wd.songs.map((s, i) => weekRow(wd, s, i)).join('')}</div>` : '<div class="empty">No songs</div>') : undefined,
  });

  // Top 10 Albums: This week · Last 3 months; rows open the album; no Play row, as on Albums.
  const ac = albumChart(L, sc.alb);
  const albChips = chipRow('Top 10', `${chip({ attrs: ['data-calb', 'week'], on: sc.alb !== 'q', label: 'This week' })}${chip({ attrs: ['data-calb', 'q'], on: sc.alb === 'q', label: 'Last 3 months' })}`);
  const aspan = ac.basis === 'q' ? qspan : span;
  if (!only || only === 'albums') html += selCard(PAGEC.albums, `${titleBand({ t: 'Top 10 Albums', tag: 'h2' })}${albChips}${aspan ? `<div class="actrow prow" data-band><span class="pmeta">${aspan}</span></div>` : ''}`,
    ac.rows.length ? `<div class="rows"><div class="rhead g-walb${ac.moves ? '' : ' nomv'}"><span>#</span>${ac.moves ? '<span></span>' : ''}<span></span><span>Album</span><span class="cr">Music</span><span style="text-align:right">${{ week: 'This week', q: 'Last 3 months' }[ac.basis] ?? 'Per day'}</span>${ac.moves ? '<span class="wk">Weeks</span>' : ''}</div>${ac.rows.map((x) => albumWeekRow(x, ac.moves)).join('')}</div>` : '<div class="empty">No albums</div>',
    { cls: 'csec', attrs: ' data-sec="albums" aria-label="Top 10 Albums"', peek: peek('albums') });

  if (only) { $('screen').innerHTML = html; return; }
  // Milestones: this week's crossings and the next to cross, or the Recent 1B club.
  const club = [...L.byVid.values()].filter((s) => s.views >= 1e9).length;
  if (sc.mile === 'club' && !club) sc.mile = 'week';
  const mr = rc('miles', { mile: sc.mile, ...favR(sc.mfav) }), md = chartData(L, mr);
  let last = null;
  const mrows = md.rows.map((x, i) => { const h = x.group && x.group !== last ? `<div class="ghead${last === null ? ' first' : ''}">${esc(x.group)}</div>` : ''; last = x.group ?? last; return h + mileRow(x, i); }).join('');
  html += chartSection('miles', md, {
    name: 'Milestones', peek: 'summit', recipe: mr,
    filters: chipRow('Milestones', `${heart('m', sc.mfav, rc('miles', { mile: sc.mile }), anyCat)}${chip({ attrs: ['data-cmile', 'week'], on: sc.mile !== 'club', label: 'This week' })}${club ? chip({ attrs: ['data-cmile', 'club'], on: sc.mile === 'club', label: 'Recent 1B club', count: club }) : ''}`),
    body: md.rows.length ? `<div class="rows">${mrows}</div>` : '<div class="empty">No songs</div>',
  });

  // Year in songs left Charts (user, 2026-12-08); its top singer and music director left the Mixer too (2026-12-10).
  // Old Recent entries of it open the Mixer on that year.

  // Artists on top: total catalog views; "Last 12 months" counts songs released in the last year and opens the artist on those years.
  const today = new Date(S.data.generatedAt), from = new Date(today - 365 * 86_400_000).toISOString().slice(0, 10);
  const win = sc.win === '12m' ? L.catSongs.filter((s) => s.releaseDate >= from) : L.catSongs;
  const aera = sc.win === '12m' ? `${from.slice(0, 4)}-${today.toISOString().slice(0, 4)}` : '';
  const arts = tallyArtists(L, win, sc.role).sort((a, b) => b.views - a.views).slice(0, CHART_ARTISTS);
  html += selCard(null, `${titleBand({ t: 'Artists on top', tag: 'h2' })}
    ${chipRow('Artists', `${chip({ attrs: ['data-crole', 'sung'], on: sc.role === 'sung', label: 'Singers' })}${chip({ attrs: ['data-crole', 'composed'], on: sc.role === 'composed', label: 'Music directors' })}${divider()}${chip({ attrs: ['data-cwin', 'all'], on: sc.win !== '12m', label: 'All years' })}${chip({ attrs: ['data-cwin', '12m'], on: sc.win === '12m', label: 'Last 12 months' })}`)}`,
    `${arts.length ? `<div class="rows"><div class="rhead g-cart"><span>#</span><span></span><span>${sc.role === 'sung' ? 'Singer' : 'Music director'}</span><span style="text-align:right">Songs</span><span style="text-align:right">Views</span></div>
      ${arts.map((a, i) => `<div class="row g-cart" data-artist="${esc(a.id)}" data-role="${sc.role}" data-aera="${aera}"><span class="n num">${i + 1}</span><span class="avatar sm">${esc(initials(a.name))}</span>
        <div class="tt"><button class="play" data-artist="${esc(a.id)}" data-role="${sc.role}" data-aera="${aera}">${esc(a.name)}</button></div>
        <span class="sec num" style="text-align:right">${a.songs} songs</span><span class="vw">${compact(a.views)}</span></div>`).join('')}</div>` : '<div class="empty">No credits</div>'}`,
    { cls: 'csec', attrs: ' aria-label="Artists on top"' });

  // Mood through the years: share of Party / Romantic / Soulful in the mood playlists, per film year.
  const lists = Object.fromEntries(CHART_MOODS.map((m) => [m, L.lists.find((l) => l.key === m)?.songs ?? []]));
  const myears = [...new Set(CHART_MOODS.flatMap((m) => lists[m].map((s) => s.year)))].sort((a, b) => a - b).map((y) => {
    const c = Object.fromEntries(CHART_MOODS.map((m) => [m, lists[m].filter((s) => s.year === y).length]));
    return { y, c, t: CHART_MOODS.reduce((a, m) => a + c[m], 0) };
  });
  let chart = '<div class="empty">No songs</div>';
  if (myears.length) {
    const cols = myears.map(({ y, c, t }) => `<div class="mcolumn"><div class="mstack">${CHART_MOODS.filter((m) => c[m]).map((m) => {
      const pct = Math.round((100 * c[m]) / t);
      return `<button class="mseg" data-cell="${m}|year|${y}" style="--c:${moodColor(m)};flex:${c[m]} 1 0" aria-label="${y} ${moodName(m)}: ${c[m]} songs, ${pct}%" data-tip="${y} · ${moodName(m)}&#10;${c[m]} songs · ${pct}%"></button>`;
    }).join('')}</div><span class="myear">${String(y).slice(2)}</span></div>`).join('');
    chart = `<div class="mchart"><div class="mcols" role="group" aria-label="Mood share by film year">${cols}</div></div>`; // the colour key sits in the header
  }
  const mkey = `<div class="mkey" aria-hidden="true">${CHART_MOODS.map((m) => `<span><span class="dot" style="background:${moodColor(m)};width:10px;height:10px"></span>${moodName(m)}</span>`).join('')}</div>`;
  html += selCard(null, `${titleBand({ t: 'Mood through the years', tag: 'h2', meta: myears.length ? `${myears[0].y}–${myears[myears.length - 1].y}` : '' })}${myears.length ? mkey : ''}`, chart, { cls: 'csec', attrs: ' aria-label="Mood through the years"' });
  $('screen').innerHTML = html;
}
