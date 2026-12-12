import { $, PAGEC, esc, initials, moodColor, yearSpan } from '../util.js';
import { S, lang } from '../state.js';
import { artistData, artistMoodOk, favFilter, groupedRows, inEra, listenRow, moodKeys, moreBack, mountRows, narrowBar, pageTint, playRow, setView, songsHead, sticker, yearsOf } from '../lists.js';
import { FAVC } from '../favorites.js';
import { nSongs } from './home.js';
import { isPhone } from '../layout.js';
import { ICON_HEART_FILL, ICON_L } from '../ui/icons.js';
import { chip, chipRow } from '../ui/chip.js';
import { box, titleBand } from '../ui/box.js';


// ---- Artists (dashboard-artists.md): the top artists as drifting bubbles (size = catalog songs, ring = mood mix), then
// everyone else as rows with the same ring. Layout is worked out here, no library; the motion is CSS only. ----
const BUB_N = () => (isPhone() ? 20 : 30);
/** Each artist's catalog songs per mood in a role, counted once per language. */
function artistMoods(L, role) {
  L.moodMix ??= {};
  if (L.moodMix[role]) return L.moodMix[role];
  const key = role === 'sung' ? 'singerIds' : 'composerIds', m = new Map(), seen = new Set();
  for (const s of L.all) {
    if (!s.inCat || seen.has(s.videoId)) continue;
    seen.add(s.videoId);
    for (const id of s[key]) { const t = m.get(id) ?? {}; t[s.mood] = (t[s.mood] ?? 0) + 1; m.set(id, t); }
  }
  return (L.moodMix[role] = m);
}
/** The mood ring: one arc per mood, in the moods' usual order, sized by songs. */
function moodRing(L, mix) {
  const keys = [...moodKeys(L), ...Object.keys(mix ?? {}).filter((k) => !moodKeys(L).includes(k))];
  const tot = keys.reduce((t, k) => t + (mix?.[k] ?? 0), 0);
  if (!tot) return 'var(--line2)';
  let at = 0;
  const arcs = keys.filter((k) => mix[k]).map((k) => { const a = at; at += mix[k] / tot * 360; return `${moodColor(k)} ${a.toFixed(1)}deg ${at.toFixed(1)}deg`; });
  return `conic-gradient(${arcs.join(', ')})`;
}
/** Circle packing: largest first, each next circle at the first free spot on a spiral out from the centre (stretched by
 *  `ax`: wide on desktop, tall on a phone), then scaled to the box width. Cached: it reruns only when the inputs change. */
let bubPack = { key: '', out: null };
function packBubbles(list, width) {
  // A narrow box gets a flatter size range (base 8, not 4), so its smallest bubbles still hold a name.
  const ax = Math.max(0.75, Math.min(1.9, width / 560)), base = width < 600 ? 8 : 4;
  const cs = getComputedStyle($('bubs') ?? document.body); // tokens.css: radius cap and spacing, plain values parseFloat can read
  const capR = parseFloat(cs.getPropertyValue('--bub-r')), gap = parseFloat(cs.getPropertyValue('--bub-gap')), placed = [];
  const key = `${width}|${capR}|${gap}|${list.map((a) => `${a.id}:${a.n}`).join(',')}`;
  if (bubPack.key === key) return bubPack.out;
  for (const a of list) {
    const r = base + Math.sqrt(a.n);
    let spot = placed.length ? null : { x: 0, y: 0 };
    for (let t = 0; !spot && t < 20000; t++) {
      const ang = t * 0.137, rad = t * 0.01, x = Math.cos(ang) * rad * ax, y = Math.sin(ang) * rad;
      if (placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.r + r + gap)) spot = { x, y };
    }
    if (spot) placed.push({ a, r, ...spot });
  }
  const x0 = Math.min(...placed.map((p) => p.x - p.r)), x1 = Math.max(...placed.map((p) => p.x + p.r));
  const y0 = Math.min(...placed.map((p) => p.y - p.r)), y1 = Math.max(...placed.map((p) => p.y + p.r));
  const maxR = Math.max(...placed.map((p) => p.r));
  const sc = Math.min(width / (x1 - x0), capR / maxR); // the biggest bubble stays at most 2 × capR across (220 px on wide screens)
  const off = (width - (x1 - x0) * sc) / 2;
  const out = { h: Math.ceil((y1 - y0) * sc), items: placed.map((p) => ({ a: p.a, R: p.r * sc, X: off + (p.x - x0) * sc, Y: (p.y - y0) * sc })) };
  bubPack = { key, out };
  return out;
}
let bubSeen = ''; // pop in only when the set changes (language, role), not on the 60 s refresh or a resize
export function setBubSeen(v) { bubSeen = v; }
function layoutBubbles() {
  const host = $('bubs');
  if (!host) return;
  const { list, role, L } = host._data, width = host.clientWidth;
  if (!width || !list.length) return;
  host._w = width;
  const { h, items } = packBubbles(list, width), mix = artistMoods(L, role);
  const set = `${S.lang}|${role}`, pop = set !== bubSeen, now = Date.now() / 1000;
  bubSeen = set;
  host.style.height = `${h}px`;
  host.innerHTML = items.map(({ a, R, X, Y }, i) => {
    // Ring grows with the bubble; the name's longest word must fit inside the ring on one line (never break mid-word).
    const d = Math.round(R * 2), ring = Math.max(4, Math.round(R * 0.06)), word = Math.max(...a.name.split(/\s+|(?<=-)/).map((w) => w.length));
    const fit = Math.floor((d - 2 * ring - 8) / (word * 0.6)), fs = Math.min(18, Math.round(R / 3.3), fit), dur = 7 + (i * 1.7) % 5;
    // Drift phase comes from the clock, so a redraw continues the motion instead of restarting it.
    const anim = `--dur:${dur.toFixed(1)}s;--dl:${(-((now + i * 1.3) % dur)).toFixed(2)}s;--pd:${(i * 0.035).toFixed(2)}s`;
    const label = fs < 9 ? esc(initials(a.name)) : esc(a.name); // a name that cannot fit at 9 px shows its initials
    return `<button class="bub d${i % 3}${pop ? ' pop' : ''}" data-artist="${esc(a.id)}" data-role="${role}" aria-label="${esc(`${a.name}, ${nSongs(a.n)}`)}" title="${esc(a.name)}"
      style="left:${Math.round(X - R)}px;top:${Math.round(Y - R)}px;width:${d}px;height:${d}px;padding:${ring}px;--ring:${moodRing(L, mix.get(a.id))};${anim}"><span><b style="font-size:${fs < 9 ? Math.min(16, Math.round(R / 2.6)) : fs}px">${label}</b>${R >= 30 ? `<i style="font-size:${Math.max(10, fs - 4)}px">${a.n}</i>` : ''}</span></button>`;
  }).join('');
}
// The box's own width, not the window's: it also changes with the rail, the Now playing column and rotation.
const bubRO = new ResizeObserver(([e]) => { const h = e.target; if (h.isConnected && h.clientWidth !== h._w) layoutBubbles(); });

export function renderArtists() {
  const L = lang(), role = S.role, cat = role === 'sung' ? 'sungCat' : 'composedCat';
  const all = Object.values(L.stats).filter((a) => a[cat] > 0).sort((a, b) => b[cat] - a[cat] || b[role] - a[role] || a.name.localeCompare(b.name));
  setView({ color: PAGEC.artists });
  const n = (r) => Object.values(L.stats).filter((a) => a[r === 'sung' ? 'sungCat' : 'composedCat'] > 0).length;
  const top = all.slice(0, BUB_N()), rest = all.slice(top.length), mix = artistMoods(L, role);
  // One box: the role chips with counts → bubbles → rows for the rest; no Play row (dashboard-list-box.md §5.1)
  $('screen').innerHTML = `<div class="pghead">${moreBack()}<h1 class="vh">Artists</h1></div>
    ${box({ color: PAGEC.artists, head: chipRow('Role', `${chip({ attrs: ['data-arole', 'sung'], on: role === 'sung', label: 'Singers', count: n('sung') })}${chip({ attrs: ['data-arole', 'composed'], on: role === 'composed', label: 'Music directors', count: n('composed') })}`), body: `${top.length ? '<div class="bubs" id="bubs" role="group" aria-label="Top artists"></div>' : ''}${rest.length ? '<div class="rows"><div class="rhead g-artists"><span></span><span>Name</span><span>Songs</span><span>Years</span></div><div id="rows"></div></div>' : ''}` })}`;
  if (!all.length) { $('screen').querySelector('.scbody').innerHTML = '<div class="empty">No credits</div>'; return; }
  $('bubs')._data = { L, role, list: top.map((a) => ({ id: a.id, name: a.name, n: a[cat] })) };
  layoutBubbles();
  bubRO.disconnect();
  bubRO.observe($('bubs'));
  if (!rest.length) return;
  mountRows($('rows'), rest.map((a) => `<div class="row g-artists" data-artist="${esc(a.id)}" data-role="${role}">
    <span class="avatar sm ring" style="--ring:${moodRing(L, mix.get(a.id))}"><span>${esc(initials(a.name))}</span></span><div class="tt"><button class="play" data-artist="${esc(a.id)}" data-role="${role}">${esc(a.name)}</button></div>
    <span class="num">${nSongs(a[cat])}</span><span class="sec num">${yearsOf(a, role)}</span></div>`), `artists|${S.lang}|${role}`);
}
export function renderArtist() {
  const L = lang(), { id, role } = S.artist, sc = S.sc.artist;
  if (sc.mood !== 'all' && !moodKeys(L).includes(sc.mood)) sc.mood = 'all';
  const fav = !!S.artist.fav;
  const d = artistData(L, id, role, sc.mood, sc.era, fav), a = d.a;
  if (!a) { S.artist = null; renderArtists(); return; }
  const songs = d.songs, nFav = d.favs.length;
  setView({ list: songs, label: d.title, color: pageTint(sc.mood, fav, PAGEC.artists), grouped: d.grouped, recipe: { kind: 'artist', lang: S.lang, id, role, mood: sc.mood, era: sc.era, fav } });
  const inScope = (mood, era) => d.all.filter((s) => artistMoodOk(s, mood) && inEra(era)(s)).length;
  // The heart: in the header count and leading the Mood row; shown once the artist has a favorite (or while it is on).
  const showFav = nFav > 0 || fav;
  const favMeta = showFav ? ` · <button class="linkbtn plain afavm" data-afav data-fk="afav-meta" aria-pressed="${fav}" aria-label="Favorites, ${nFav}">${ICON_HEART_FILL(15, FAVC)}${nFav}</button>` : '';
  const nSel = d.favs.filter((s) => artistMoodOk(s, sc.mood) && inEra(sc.era)(s)).length;
  const favChip = favFilter('data-afav data-fk="afav-chip"', fav, nSel, showFav);
  // one box: identity (avatar, role, name, songs · years · ♥) → Favorites + Mood, Years → Play → rows (most viewed first)
  $('screen').innerHTML = `<div><button class="linkbtn plain" data-place="artists">${ICON_L(16)}Artists</button></div>
    ${box({ color: pageTint(sc.mood, fav, PAGEC.artists), head: `${titleBand({ pic: `<div class="avatar">${esc(initials(a.name))}</div>`, role: role === 'sung' ? 'Singer' : 'Music director', t: a.name,
      sub: `${nSongs(d.base.length)} · ${yearSpan(d.base)}${favMeta}` })}
    ${narrowBar(L, {
      lead: favChip,
      moods: { sel: sc.mood, count: (m) => inScope(m, sc.era) },
      eras: { sel: sc.era, count: (e) => inScope(sc.mood, e) },
    })}
    ${playRow(songs.length)}`, body: // the chosen years show on their chip, the artist's span under the name (user, 2026-12-08)
      `<div class="rows">${songsHead(sc.mood === 'all')}<div id="rows"></div></div>`, peek: sticker(role === 'sung' ? 'singer' : 'composer', 'lift') })}`;
  if (!songs.length) { $('rows').innerHTML = `<div class="empty">${fav ? 'No favorites' : 'No songs'}</div>`; return; }
  mountRows($('rows'), groupedRows(songs, d.grouped, (s, i) => listenRow(s, i, i + 1, sc.mood === 'all')), `artist|${S.lang}|${id}|${role}|${sc.mood}|${sc.era}|${fav}|${songs.length}`);
}
