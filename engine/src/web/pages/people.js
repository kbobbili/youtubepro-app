import { $, cap, esc, moodColor, thumbUrl } from '../util.js';
import { ME, PTABS, S, setME } from '../state.js';
import { adminFavorites, adminListening, adminMatch, adminWeek, dayKeyOf, heardClock, listenedLabel, peopleWeek } from '../core/history.js';
import { POLL_MS } from '../data.js';
import { GLYPH, go, nav, navBack, renderBrowse } from '../router.js';
import { albumKey, moodName, moreBack } from '../lists.js';
import { MON, WDAY, clockOf, dayDate, dayOfKey } from './history.js';
import { nSongs } from './home.js';
import { startQueue, toast } from '../player.js';
import { isPhone } from '../layout.js';
import { signedOut } from '../signin.js';
import { ICON_L } from '../ui/icons.js';
import { chip } from '../ui/chip.js';
import { box, titleBand } from '../ui/box.js';



// =====================================================================================================================
// People (sharing-phase-2-login.md §7.3; canvas "Muzic: People page", approved 2026-12-09): the owner's hidden page.
// Who is invited, their devices, invite links. Everything comes from /api/admin/people; the server refuses it to listeners.
// =====================================================================================================================
const PEOPLE = { data: null, at: 0, busy: false, songs: [] };
const PA_COLORS = [['#2B2F4A', '#B9C0FF'], ['#4A2A36', '#FFB3C8'], ['#253A4A', '#9FD3F5'], ['#2C3F2A', '#A8DD9A'], ['#3F3522', '#F5C26B'], ['#3A2A4A', '#D9B8FF']];
/** A person's round initial, its colours fixed by their ID. */
function personAvatar(p) {
  let h = 0;
  for (const c of p.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [bg, fg] = PA_COLORS[h % PA_COLORS.length];
  return `<span class="ppl-av" style="--pa-bg:${bg};--pa-fg:${fg}" aria-hidden="true">${esc([...p.name.trim()][0]?.toUpperCase() ?? '?')}</span>`;
}
const shortDate = (iso) => { const d = new Date(iso); return `${MON[d.getMonth()]} ${d.getDate()}`; };
/** "Now", "12 min ago", "3 h ago", "Yesterday", else the date. Last seen is written every 5 minutes, so under 5 is now. */
/** "11:40 PM" today, "Yesterday, 11:40 PM", else "Dec 9, 11:40 PM" (owner, 2026-12-09: People shows the time too). */
function dateTime(iso) {
  const d = new Date(iso), today = new Date(), y = new Date(today); y.setDate(y.getDate() - 1);
  const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return t;
  if (d.toDateString() === y.toDateString()) return `Yesterday, ${t}`;
  return `${shortDate(iso)}, ${t}`;
}
function seenAgo(iso) {
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 5) return 'Now';
  if (min < 60) return `${min} min ago`;
  return dateTime(iso);
}
/** Mid-sentence (the phone's second line): "now", "yesterday, 11:40 PM". */
const lower1 = (s) => s.replace(/^(Now|Yesterday)/, (m) => m.toLowerCase());
/** Keeps a phrase on one line, so a narrow row wraps only between phrases. */
const nbsp = (s) => s.replace(/ /g, '\u00a0');
const nDevices = (n) => `${n} device${n === 1 ? '' : 's'}`;
/** The phone's right-hand last seen: "Now", "12 min", "3 h", "Yesterday", else the date. */
function seenShort(iso) {
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60_000), d = new Date(iso), y = new Date(); y.setDate(y.getDate() - 1);
  if (min < 5) return 'Now';
  if (min < 60) return `${min} min`;
  if (d.toDateString() === new Date().toDateString()) return `${Math.floor(min / 60)} h`;
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return shortDate(iso);
}
/** Seven bars, oldest first, heights relative to the busiest day; an empty day is a stub. */
function weekBars(days) {
  const top = Math.max(1, ...days);
  return days.map((n) => (n ? `<i style="height:${Math.max(3, Math.round((n / top) * 24))}px"></i>` : '<i class="ppl-b0"></i>')).join('');
}
/** Matches a play to today's catalog as History does (by song key, then video, in the play's language); null when gone. */
function peopleSongOf() {
  const byLang = new Map((S.data?.languages ?? []).map((L) => [L.language, L]));
  return (p) => { const L = byLang.get(p.language); return (L && ((p.songKey && L.byKey.get(p.songKey)) || L.byVid.get(p.videoId))) || null; };
}
async function loadPeople() {
  if (PEOPLE.busy) return;
  PEOPLE.busy = true;
  try {
    const r = await fetch('/api/admin/people', { cache: 'no-store' });
    if (r.status === 401) { signedOut(); return; }
    if (r.status === 403) { setME({ ...ME, role: 'listener' }); if (S.place === 'people') go('home'); return; }
    if (!r.ok) throw new Error(await r.text());
    PEOPLE.data = await r.json();
    PEOPLE.at = Date.now();
  } catch (e) { console.warn('People failed to load:', e); return; } finally { PEOPLE.busy = false; }
  if (S.place === 'people' && !S.q) renderBrowse(true);
}
/** A People write: POST JSON; reloads the list after. Returns the answer's body, or null (refused or offline; said in a toast). */
async function peopleWrite(path, body = {}) {
  let r = null;
  try { r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch { /* offline */ }
  if (r?.status === 401) { signedOut(); return null; }
  const j = r ? await r.json().catch(() => null) : null;
  if (!r?.ok) { toast(r ? j?.error ?? 'Not saved' : "Can't reach Muzic"); return null; }
  PEOPLE.at = 0;
  loadPeople();
  return j;
}
const ICON_PLUS = '<svg class="ppl-plus" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const ICON_LINK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>';
const ICON_PEN = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>';
const ICON_COPY = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>';
const ICON_SHARE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/></svg>';
const ICON_CHEV = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#7D8290" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
/** A device's picture from its label: a phone, a TV, else a laptop. */
function deviceIcon(label) {
  const l = label.toLowerCase();
  if (/android|iphone|phone|pixel|galaxy|mobile/.test(l)) return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18h2"/></svg>';
  if (/\btv\b|television/.test(l)) return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>';
  return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M1.5 19.5h21"/></svg>';
}
export function renderPeople() {
  if (!PEOPLE.data || Date.now() - PEOPLE.at > POLL_MS) loadPeople();
  // Removed people (listed by the server until deleted) get their own rows in a later slice (phase 6 §5.6).
  const all = (PEOPLE.data?.people ?? []).filter((x) => !x.removedAt);
  const p = S.person ? all.find((x) => x.id === S.person) : null;
  if (S.person && PEOPLE.data && !p) S.person = null; // removed meanwhile: back to the list
  if (p) { renderPerson(p); return; }
  const now = Date.now(), songOf = peopleSongOf();
  PEOPLE.songs = []; // the Last played songs on screen, by data-pplay
  const rows = all.map((x) => {
    const n = x.devices.length, inv = !n && x.invites.length ? x.invites[0] : null;
    const seen = n ? x.devices.reduce((a, d) => (d.lastSeenAt > a ? d.lastSeenAt : a), '') : null;
    const seenT = seen ? seenAgo(seen) : inv ? `Link expires ${shortDate(inv.expiresAt)}` : '—';
    const owner = x.role === 'owner';
    const tag = owner ? '<span class="ppl-tag ppl-own">Owner</span>' : inv ? '<span class="ppl-tag ppl-inv">Invited</span>' : '';
    // This week and Last played (§5.1): "—" for someone only invited; counts say songs (nSongs), never plays, on screen.
    const wk = inv ? null : peopleWeek(x.activity, now, songOf);
    const week = wk ? `<span class="ppl-wk" aria-label="${esc(nSongs(wk.total))} this week"><span class="ppl-bars" aria-hidden="true">${weekBars(wk.days)}</span><span>${esc(nSongs(wk.total))}</span></span>` : '—';
    const li = wk?.last ? PEOPLE.songs.push(wk.last) - 1 : -1;
    const last = wk?.last ? `<button class="ppl-song" data-pplay="${li}" aria-label="Play ${esc(wk.last.song)}"><img class="ppl-th" src="${esc(thumbUrl(wk.last.videoId))}" alt="" loading="lazy"><span class="ppl-last"><span class="ppl-lt">${esc(wk.last.song)}</span><span class="ppl-ls">${esc(wk.last.film)} · ${esc(String(wk.last.year))}</span></span></button>` : '—';
    const sub = wk ? `${nSongs(wk.total)} this week${wk.last ? ` · ${wk.last.song}` : ''}` : inv ? `link expires ${shortDate(inv.expiresAt)}` : '';
    const seenS = seen ? seenShort(seen) : '';
    return `<div class="ppl-row ppl-list ppl-pr">${personAvatar(x)}<button class="ppl-open" data-person="${esc(x.id)}" aria-label="${esc(x.name)}${wk ? `, ${esc(nSongs(wk.total))} this week` : ''}"><span class="ppl-name"><span>${esc(x.name)}${owner ? '<span class="ppl-own-ph"> · Owner</span>' : ''}</span>${tag}</span><span class="ppl-sub">${esc(sub)}</span></button><span class="ppl-col">${week}</span><span class="ppl-col">${last}</span><span class="ppl-col${seenT === 'Now' ? ' ppl-now' : ''}">${esc(seenT)}</span><span class="ppl-seen${seenS === 'Now' ? ' ppl-now' : ''}">${esc(seenS)}</span>${ICON_CHEV}</div>`;
  }).join('');
  const head = `${titleBand({ t: 'People' })}<button class="btn ppl-end" data-pinvite>${ICON_PLUS}Invite</button>`; // hoistBack puts both on the title row
  const body = `<div class="ppl-row ppl-list ppl-head"><span></span><span>Name</span><span>This week</span><span>Last played</span><span>Last seen</span><span></span></div>${rows}`;
  $('screen').innerHTML = `<div class="pghead">${moreBack()}<h1 class="vh">People</h1></div>${box({ color: null, head: head, body: body, label: 'People' })}`;
}
// ---- A person's page (sharing-phase-6-admin-view.md §5.2–5.5): Listening · History · Favorites · Devices. Their
// activity comes from GET /api/admin/people/<id>/activity when the page opens, kept per person for one poll interval;
// the page counts (history-core). No spinner: the tabs draw at once and fill when the answer arrives. ----
const PACT = new Map(); // person id → { data, at, busy, memo }
const PRANGES = [7, 30, 90];
export function start1() {
PEOPLE.range = (() => { try { const r = Number(sessionStorage.getItem('mz.prange')); return PRANGES.includes(r) ? r : 30; } catch { return 30; } })();
}
async function loadActivity(id) {
  const e = PACT.get(id) ?? PACT.set(id, { data: null, at: 0, busy: false, memo: {} }).get(id);
  if (e.busy) return;
  e.busy = true;
  try {
    const r = await fetch(`/api/admin/people/${encodeURIComponent(id)}/activity`, { cache: 'no-store' });
    if (r.status === 401) { signedOut(); return; }
    if (r.status === 403) { setME({ ...ME, role: 'listener' }); if (S.place === 'people') go('home'); return; }
    if (!r.ok) throw new Error(await r.text());
    e.data = await r.json(); e.at = Date.now(); e.memo = {};
  } catch (err) { console.warn('Activity failed to load:', err); return; } finally { e.busy = false; }
  if (S.place === 'people' && S.person === id && !S.q) renderBrowse(true);
}
/** The person's numbers, counted once per answer, catalog and range (not per draw); empty until the answer arrives. */
function personNumbers(id) {
  const e = PACT.get(id);
  if (!e?.data || Date.now() - e.at > POLL_MS) loadActivity(id);
  const d = e?.data, memo = e?.memo ?? {};
  if (memo.cat !== S.data) { memo.cat = S.data; memo.list = {}; delete memo.matched; delete memo.favs; }
  const songOf = peopleSongOf();
  memo.matched ??= d ? adminMatch(d.plays, songOf) : [];
  memo.favs ??= d ? adminFavorites(d.favorites, songOf) : [];
  const r = PEOPLE.range;
  memo.list[r] ??= adminListening(memo.matched, Date.now(), r, { artistsOf: peopleArtistsOf() });
  const devices = new Map((d?.devices ?? []).map((x) => [x.id, x]));
  return { loaded: !!d, matched: memo.matched, favs: memo.favs, listening: memo.list[r], devices };
}
/** Top artists' rule (§5.3.1): a song's singers plus its album's music directors (half-the-songs rule), by id. */
function peopleArtistsOf() {
  const byLang = new Map((S.data?.languages ?? []).map((L) => [L.language, L]));
  return (s) => {
    const L = byLang.get(s.lang);
    if (!L) return [];
    const ids = new Set([...s.singerIds, ...(L.albums.get(albumKey(s))?.musicIds ?? [])]);
    return [...ids].map((id) => ({ id, name: L.artists[id]?.name })).filter((a) => a.name);
  };
}
const dayLabel = (t) => { const d = new Date(t); return `${MON[d.getMonth()]} ${d.getDate()}`; };
/** "Dec 4 – 10", "Nov 28 – Dec 4", one day "Dec 4". */
function spanLabel(a, b) {
  const x = new Date(a), y = new Date(b);
  if (dayKeyOf(a) === dayKeyOf(b)) return dayLabel(a);
  return x.getMonth() === y.getMonth() ? `${dayLabel(a)} – ${y.getDate()}` : `${dayLabel(a)} – ${dayLabel(b)}`;
}
/** A song cell: thumbnail, then song over "film · year" (read-only rows, §5.3.1). */
const pplSong = (s, sub = `${s.film} · ${s.year}`) => `<img class="ppl-th" src="${esc(thumbUrl(s.videoId))}" alt="" loading="lazy"><span class="ppl-last"><span class="ppl-lt">${esc(s.song)}</span><span class="ppl-ls">${esc(sub)}</span></span>`;
function personListening(n) {
  const v = n.listening, range = PEOPLE.range;
  const dev = v.mostlyOn ? n.devices.get(v.mostlyOn)?.label ?? null : null;
  const tile = (label, value, cls = '') => `<div class="ppl-stat"><div class="ppl-sl">${label}</div><div class="ppl-sv${cls}">${esc(value)}</div></div>`;
  const tiles = `<div class="ppl-stats">${tile('Songs', v.songs.toLocaleString('en'))}${tile('Listening', listenedLabel(v.heardS))}${tile('Favorites', n.favs.length.toLocaleString('en'))}${tile('Mostly on', dev ?? '—', ' ppl-svs')}</div>`;
  const top = Math.max(1, ...v.bars.map((b) => b.n));
  const bars = v.bars.map((b) => {
    const tip = `${b.first === b.last ? dayLabel(b.start) : spanLabel(b.start, dayOfKey(b.last).getTime())} · ${nSongs(b.n)}`;
    return `<i class="${b.n ? '' : 'ppl-b0'}" style="height:${b.n ? Math.max(2, (b.n / top) * 100).toFixed(1) : 0}%" title="${esc(tip)}"></i>`;
  }).join('');
  const mid = v.bars[Math.floor((v.bars.length - 1) / 2)];
  const chart = `<figure class="ppl-fig"><figcaption class="ppl-cap">Songs by day</figcaption>
    <div class="ppl-chart${range > 30 ? ' ppl-wks' : ''}" role="img" aria-label="Songs by ${range > 30 ? 'week' : 'day'}, last ${range} days, ${esc(nSongs(v.songs))}">${bars}</div>
    <div class="ppl-axis"><span>${esc(dayLabel(v.bars[0].start))}</span><span class="ppl-mid">${esc(dayLabel(mid.start))}</span><span>Today</span></div></figure>`;
  const moods = `<div><div class="ppl-cap">Moods</div>${v.moods.map((m) => `<div class="ppl-mood"><div class="ppl-mh"><span>${esc(moodName(m.key))}</span><span>${m.pct}%</span></div><div class="ppl-track"><i style="width:${m.pct}%;background:${moodColor(m.key)}"></i></div></div>`).join('')}</div>`;
  const songs = `<div><div class="ppl-cap ppl-tsr"><span></span><span>Top songs</span><span>Times</span></div>${v.topSongs.map((x, i) => `<div class="ppl-tsr ppl-tsrow"><span class="ppl-rank">${i + 1}</span><span class="ppl-cell">${pplSong(x.song)}</span><span class="ppl-times">${x.times}</span></div>`).join('')}</div>`;
  const atop = Math.max(1, ...v.topArtists.map((a) => a.times));
  const artists = `<div><div class="ppl-cap ppl-tar"><span>Top artists</span><span></span><span>Times</span></div>${v.topArtists.map((a) => `<div class="ppl-tar ppl-tarow"><span class="ppl-an">${esc(a.name)}</span><span class="ppl-track"><i style="width:${((a.times / atop) * 100).toFixed(1)}%"></i></span><span class="ppl-times">${a.times}</span></div>`).join('')}</div>`;
  return `<div class="ppl-lis">${tiles}<div class="ppl-two">${chart}${moods}</div><div class="ppl-two">${songs}${artists}</div></div>`;
}
/** The History tab's week (§5.4): `w` from adminWeek. */
function personHistory(n, w) {
  const today = dayKeyOf(Date.now());
  const top = Math.max(1, ...w.days.map((d) => d.n));
  const strip = w.days.map((d) => {
    const dt = new Date(d.start), name = d.key === today ? 'Today' : WDAY[dt.getDay()], on = w.sel === d.key;
    return `<button class="ppl-day" data-pday="${d.key}" aria-pressed="${on}" aria-label="${esc(d.key === today ? 'Today' : dayDate(dt))}, ${esc(nSongs(d.n))}"${!d.n && !on ? ' disabled' : ''}><span>${name}</span><span class="ppl-dbar"><i style="height:${d.n ? Math.max(4, (d.n / top) * 100).toFixed(1) : 0}%"></i></span><span class="ppl-dn">${d.n}</span></button>`;
  }).join('');
  const yesterday = dayKeyOf(new Date(new Date().setHours(0, 0, 0, 0) - 1));
  const list = w.groups.map((g) => {
    const when = g.day === today ? 'Today' : g.day === yesterday ? `Yesterday · ${dayDate(new Date(g.start))}` : dayDate(new Date(g.start));
    const rows = g.rows.map((r) => {
      const d = r.play.deviceId ? n.devices.get(r.play.deviceId) : null, at = clockOf(r.t);
      const dev = d ? `<span class="ppl-dev">${deviceIcon(d.label)}<span>${esc(d.label)}</span></span>` : '<span class="ppl-dev"></span>';
      return `<div class="ppl-hr"><span class="ppl-hat">${esc(at)}</span><span class="ppl-cell">${pplSong(r.song, r.song.film)}</span>${dev}<span class="ppl-heard">${heardClock(r.play.heardS)}</span><span class="ppl-hph"><span>${esc(at)}</span>${dev}</span></div>`;
    }).join('');
    return `<div class="ppl-dh"><span>${esc(when)}</span><span>${esc(nSongs(g.rows.length))}</span></div>${rows}`;
  }).join('');
  return `<div class="ppl-strip" role="group" aria-label="Days" data-band>${strip}</div>${list}`;
}
function personFavorites(n) {
  const langs = new Set(n.favs.map((f) => f.fav.language));
  return n.favs.map(({ fav, song }) => `<div class="ppl-fr"><span class="ppl-cell">${pplSong(song)}</span><span class="ppl-flang">${langs.size > 1 ? esc(GLYPH[fav.language] ?? cap(fav.language)) : ''}</span><span class="ppl-fdate">${esc(shortDate(fav.addedAt))}</span></div>`).join('');
}
function personDevices(p) {
  const you = PEOPLE.data.you, owner = p.role === 'owner', last = owner && p.devices.length <= 1;
  const rows = p.devices.map((d) => `<div class="ppl-row ppl-drow" data-device="${esc(d.id)}"><span class="ppl-dic">${deviceIcon(d.label)}</span><span style="min-width:0"><button class="ppl-dlb" data-drename="${esc(d.id)}" aria-label="Rename ${esc(d.label)}"><span>${esc(d.label)}</span>${ICON_PEN}</button><span class="ppl-sub">${esc(nbsp(`added ${lower1(dateTime(d.createdAt))}`))} · ${esc(nbsp(lower1(seenAgo(d.lastSeenAt))))}</span></span><span class="ppl-col">${esc(dateTime(d.createdAt))}</span><span class="ppl-col${seenAgo(d.lastSeenAt) === 'Now' ? ' ppl-now' : ''}">${esc(seenAgo(d.lastSeenAt))}</span>${last ? '<span></span>' : `<button class="ppl-rm" data-dremove="${esc(d.id)}"${d.id === you.deviceId ? ' data-self' : ''}>Remove</button>`}</div>`).join('');
  return `${p.devices.length ? `<div class="ppl-row ppl-drow ppl-head"><span></span><span>Device</span><span>Added</span><span>Last seen</span><span></span></div>` : ''}${rows}${owner ? '' : `<div class="ppl-foot"><button class="ppl-danger" data-premove="${esc(p.id)}">Remove ${esc(p.name)}</button></div>`}`;
}
function renderPerson(p) {
  if (!PTABS.includes(S.ptab)) S.ptab = 'listening';
  const tab = S.ptab, n = tab === 'devices' ? null : personNumbers(p.id);
  // Header (§5.2): round ‹ (hoistBack makes it from the link), avatar, name, New link (a round icon button on phones).
  const newLink = isPhone() ? `<button class="btn ghost ppl-end ppl-ibtn" data-pnew="${esc(p.id)}" aria-label="New link">${ICON_LINK}</button>` : `<button class="btn ghost ppl-end" data-pnew="${esc(p.id)}">${ICON_LINK}New link</button>`;
  const tabs = PTABS.map((t) => `<button class="ppl-tab" data-ptab="${t}" aria-pressed="${t === tab}">${cap(t)}</button>`).join('');
  let right = '', body = '';
  if (tab === 'listening') {
    right = PRANGES.map((r) => chip({ attrs: ['data-prange', r], on: PEOPLE.range === r, label: `${r} days` })).join('');
    body = personListening(n);
  } else if (tab === 'history') {
    const day = S.pday === 'auto' ? (S.pweek ? null : dayKeyOf(Date.now())) : S.pday;
    const w = adminWeek(n.matched, Date.now(), S.pweek, day);
    S.pweek = w.week;
    const last = w.days[w.days.length - 1];
    right = `<button class="ppl-wnav" data-pweek="1" aria-label="Earlier week"${w.older ? '' : ' disabled'}>${ICON_L(18)}</button><span class="ppl-wlbl"><b>${esc(spanLabel(w.days[0].start, last.start))}</b> · ${esc(nSongs(w.total))}</span><button class="ppl-wnav" data-pweek="-1" aria-label="Later week"${w.newer ? '' : ' disabled'}>${ICON_CHEV.replace('stroke="#7D8290"', 'stroke="currentColor"')}</button>`;
    body = personHistory(n, w);
  } else if (tab === 'favorites') body = personFavorites(n);
  else body = personDevices(p);
  const head = `${titleBand({ t: p.name, icon: personAvatar(p) })}${newLink}
    <div class="ppl-tabrow"><div class="ppl-tabs" role="group" aria-label="${esc(p.name)}" data-band>${tabs}</div>${right ? `<div class="ppl-tright" role="group" aria-label="${tab === 'history' ? 'Week' : 'Range'}" data-band>${right}</div>` : ''}</div>`;
  $('screen').innerHTML = `<div><button class="linkbtn plain" data-place="people" aria-label="Back to People">${ICON_L(16)}People</button></div>${box({ color: null, head: head, body: `<div class="ppl-pbody ppl-t-${tab}">${body}</div>`, label: p.name })}`;
}

// ---- The dialog: invite (name → link), a new link, and the Remove-person confirm ----
let pdlgFrom = null;
function openPDlg(html, focusSel) {
  pdlgFrom = document.activeElement;
  $('pDlg').innerHTML = `<div class="grab" aria-hidden="true"></div>${html}`;
  $('pDlg').hidden = false; $('pScrim').hidden = false;
  document.documentElement.classList.add('lock');
  ($('pDlg').querySelector(focusSel ?? 'input, button'))?.focus();
}
/** Closing forgets the link: it is shown once (§7.3). */
function closePDlg() {
  if ($('pDlg').hidden) return;
  $('pDlg').hidden = true; $('pScrim').hidden = true; $('pDlg').replaceChildren();
  if ($('moreSheet').hidden) document.documentElement.classList.remove('lock');
  pdlgFrom?.focus?.({ preventScroll: true }); pdlgFrom = null;
}
function inviteNameStep() {
  openPDlg(`<h2 id="pDlgH">Invite</h2><label>Name<input class="ppl-fld" id="pName" maxlength="40" autocomplete="off" spellcheck="false"></label>
    <div class="ppl-acts"><button class="btn ghost" data-pclose>Cancel</button><button class="btn" data-pcreate disabled>Create link</button></div>`, '#pName');
}
function linkStep(name, link, expiresAt) {
  const share = isPhone() && !!navigator.share;
  openPDlg(`<div class="ppl-phd"><h2 id="pDlgH">${esc(name)}</h2><span>expires ${esc(shortDate(expiresAt))}</span></div>
    <input class="ppl-fld link" id="pLink" readonly value="${esc(link)}" aria-label="Link">
    <div class="ppl-acts">${share ? `<button class="btn ghost" data-pcopy>${ICON_COPY}Copy</button><button class="btn" data-pshare>${ICON_SHARE}Share</button>`
      : `<button class="btn ghost" data-pclose>Done</button><button class="btn" data-pcopy>${ICON_COPY}${isPhone() ? 'Copy' : 'Copy link'}</button>`}</div>`, '[data-pcopy]');
}
async function copyLink(btn) {
  const f = $('pLink'), text = f.value;
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch { /* http or no permission: select and copy */ }
  if (!ok) { f.focus(); f.select(); try { ok = document.execCommand('copy'); } catch { ok = false; } }
  const label = btn.lastChild;
  if (ok && label?.nodeType === 3) { const was = label.textContent; label.textContent = 'Copied'; setTimeout(() => { label.textContent = was; }, 2000); }
}
export function start2() {
document.addEventListener('input', (e) => { if (e.target.id === 'pName') $('pDlg').querySelector('[data-pcreate]').disabled = !e.target.value.trim(); });
document.addEventListener('keydown', (e) => {
  if ($('pDlg').hidden) {
    const inp = e.target.closest?.('.ppl-dren');
    if (inp && e.key === 'Enter') { e.preventDefault(); inp.blur(); }
    else if (inp && e.key === 'Escape') { e.preventDefault(); inp.dataset.cancel = '1'; inp.blur(); }
    return;
  }
  if (e.key === 'Escape' || e.key === 'GoBack' || e.key === 'BrowserBack') { e.preventDefault(); e.stopImmediatePropagation(); closePDlg(); return; }
  if (e.key === 'Enter' && e.target.id === 'pName') { e.preventDefault(); $('pDlg').querySelector('[data-pcreate]:not(:disabled)')?.click(); return; }
  if (e.key === 'Tab') { // focus stays in the dialog
    const b = [...$('pDlg').querySelectorAll('input, button:not(:disabled)')], i = b.indexOf(document.activeElement);
    e.preventDefault(); b[(i + (e.shiftKey ? -1 : 1) + b.length) % b.length]?.focus();
  }
  e.stopImmediatePropagation(); // the page's own keys wait while the dialog is open
}, true);
document.addEventListener('focusout', (e) => { // a device label edited in place: saved on Enter or leaving, kept on Escape
  const inp = e.target.closest?.('.ppl-dren');
  if (!inp) return;
  const v = inp.value.trim(), was = inp.dataset.was;
  if (inp.dataset.cancel || !v || v === was) { renderBrowse(true); return; }
  peopleWrite(`/api/admin/devices/${inp.dataset.id}/rename`, { label: v });
});
$('pScrim').addEventListener('click', () => closePDlg());
document.addEventListener('click', async (e) => {
  const t = e.target;
  if (!t.closest) return;
  const pp = t.closest('[data-pplay]');
  if (pp) { const s = PEOPLE.songs[Number(pp.dataset.pplay)]; if (s) startQueue([s], 0, { label: s.song }); return; }
  const pr = t.closest('[data-person]');
  if (pr) { S.person = pr.dataset.person; S.ptab = 'listening'; S.pweek = 0; S.pday = 'auto'; nav(); return; }
  // A person's page (phase 6 §5.2–5.4): tabs, range chips, week steps and days redraw in place; Back goes to People.
  const pt = t.closest('[data-ptab]');
  if (pt) { S.ptab = pt.dataset.ptab; renderBrowse(true); return; }
  const prg = t.closest('[data-prange]');
  if (prg) { PEOPLE.range = Number(prg.dataset.prange); try { sessionStorage.setItem('mz.prange', String(PEOPLE.range)); } catch { /* storage off */ } renderBrowse(true); return; }
  const pw = t.closest('[data-pweek]');
  if (pw) { S.pweek = Math.max(0, S.pweek + Number(pw.dataset.pweek)); S.pday = null; renderBrowse(true); return; }
  const pd = t.closest('[data-pday]');
  if (pd) { S.pday = pd.getAttribute('aria-pressed') === 'true' ? null : pd.dataset.pday; renderBrowse(true); return; }
  if (t.closest('[data-pinvite]')) { inviteNameStep(); return; }
  if (t.closest('[data-pclose]')) { closePDlg(); return; }
  const cr = t.closest('[data-pcreate]');
  if (cr) {
    const name = $('pName').value.trim();
    if (!name) return;
    cr.disabled = true;
    const j = await peopleWrite('/api/admin/invites', { name });
    if (j) linkStep(j.person.name, j.link, j.expiresAt); else cr.disabled = false;
    return;
  }
  const nl = t.closest('[data-pnew]');
  if (nl) { const j = await peopleWrite('/api/admin/invites', { personId: nl.dataset.pnew }); if (j) linkStep(j.person.name, j.link, j.expiresAt); return; }
  const cp = t.closest('[data-pcopy]');
  if (cp) { copyLink(cp); return; }
  if (t.closest('[data-pshare]')) { try { await navigator.share({ url: $('pLink').value }); } catch { /* cancelled */ } return; }
  const rn = t.closest('[data-drename]');
  if (rn) {
    const d = PEOPLE.data?.people.flatMap((x) => x.devices).find((x) => x.id === rn.dataset.drename);
    if (!d) return;
    rn.outerHTML = `<input class="ppl-dren" data-id="${esc(d.id)}" data-was="${esc(d.label)}" maxlength="40" value="${esc(d.label)}" aria-label="Device name">`;
    const inp = $('screen').querySelector('.ppl-dren'); inp.focus(); inp.select();
    return;
  }
  const rm = t.closest('[data-dremove]');
  if (rm) { rm.disabled = true; if (!await peopleWrite(`/api/admin/devices/${rm.dataset.dremove}/remove`)) rm.disabled = false; return; }
  const rp = t.closest('[data-premove]');
  if (rp) {
    const p = PEOPLE.data?.people.find((x) => x.id === rp.dataset.premove);
    if (!p) return;
    openPDlg(`<h2 id="pDlgH">Remove ${esc(p.name)}?</h2><div class="ppl-acts"><button class="btn ghost" data-pclose>Cancel</button><button class="ppl-danger solid" data-pconfirm="${esc(p.id)}">Remove</button></div>`, '[data-pclose]');
    return;
  }
  const ok = t.closest('[data-pconfirm]');
  if (ok) { ok.disabled = true; const j = await peopleWrite(`/api/admin/people/${ok.dataset.pconfirm}/remove`); closePDlg(); if (j) { S.person = null; navBack(); } }
});
}
