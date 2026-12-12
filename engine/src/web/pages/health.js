import { $, TAG_NAME, cap, esc } from '../util.js';
import { S } from '../state.js';
import { PERF } from '../data.js';
import { moodName, moreBack, setView } from '../lists.js';
import { shortDay } from './charts.js';


// ---- Health (charts-health.md §4): internal, the owner's (rail and More, owner only). Is the pipeline working, and does anything need me? ----
// Thresholds are hypotheses (CLAUDE.md): change them here.
const HEALTH = { weeklyMaxDays: 8, weeklyEveryDays: 7, mirrorMaxDays: 8, viewsMaxDays: 8, quotaShare: 0.9, problemDays: 7 };
const STEP_LABEL = { 'recover-search': 'Search recovery', backfill: 'Backfill', films: 'Films', mirror: 'Label mirror', recent: 'Recent uploads', curate: 'Curate', weekly: 'Weekly', tag: 'Tag', channels: 'Channels', handles: 'Handles', compare: 'Compare', credits: 'Credits', tags: 'Tags' };
const STATUS_LABEL = { ok: 'OK', budget_limited: 'Stopped at budget', quota_exhausted: 'Quota exhausted', degraded: 'Degraded', needs_user: 'Needs you', failed: 'Failed' };
const REASON_LABEL = { not_listed: 'Not on the track list', not_song: 'Not a song', remix: 'Remix', jukebox: 'Jukebox', not_film_song: 'Not a film song', other_language: 'Other language' };
const TRACKLIST_LABEL = { composer_match: 'Composer match', exact_year: 'Exact year', rejected: 'Rejected', not_found: 'Not found' };
const ICON_OK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
const ICON_WARN = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/></svg>';
const human = (s) => cap(String(s).replace(/_/g, ' '));
const fmtDay = (iso) => (iso ? new Date(iso).toLocaleDateString('en', { month: 'short', day: 'numeric' }) : '—');
const fmtStart = (iso) => (iso ? new Date(iso).toLocaleString('en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '—');
const ageDays = (iso, now) => (iso ? (Date.parse(now) - Date.parse(iso)) / 86_400_000 : Infinity);
const langNames = (s) => (s ? s.split(',').map(cap).join(', ') : '—');

export function renderHealth() {
  // Preview languages (config dashboard.previewLanguages) have no pipeline yet: Health leaves them out.
  const d = { ...S.data, languages: S.data.languages.filter((l) => !l.preview) }, now = d.generatedAt;
  setView({});
  const card = (name, amber, body) => `<section class="card ${amber ? 'amber' : 'ok'}"><div class="chd"><h2>${esc(name)}</h2><span class="hst">${amber ? `${ICON_WARN}Needs attention` : `${ICON_OK}OK`}</span></div><div class="cb">${body}</div></section>`;
  const kv = (k, v) => `<div class="kv"><span>${esc(k)}</span><span>${v}</span></div>`;
  const cards = [];

  const wk = d.health.weekly;
  // View history (chart-playlists.md §6): the latest cycle and how much of the catalog it read. Amber once collection
  // has started and the cycle is stale or partial; before the first cycle Trending and New hits simply wait.
  const hs = d.languages.map((l) => ({ l, h: l.health.history }));
  const hAmber = hs.some(({ h }) => h.cycle && (!h.fresh || h.read < h.of));
  const wkAmber = hAmber || wk.some((w) => !w.startedAt || ageDays(w.startedAt, now) > HEALTH.weeklyMaxDays || (w.finishedAt && w.status !== 'ok'));
  const newest = wk.map((w) => w.startedAt).filter(Boolean).sort().pop();
  const due = wk.every((w) => w.startedAt) ? fmtDay(new Date(Date.parse(wk.map((w) => w.startedAt).sort()[0]) + HEALTH.weeklyEveryDays * 86_400_000).toISOString()) : '—';
  cards.push([wkAmber, card('Weekly run', wkAmber, `<div class="big">${newest ? esc(fmtDay(newest)) : 'Not run yet'}</div>
    ${wk.map((w) => kv(cap(w.language), w.startedAt ? `${esc(fmtDay(w.startedAt))} · ${esc(w.finishedAt ? STATUS_LABEL[w.status] ?? human(w.status ?? 'unfinished') : 'Running')}` : '—')).join('')}${kv('Next due', esc(due))}
    ${hs.map(({ l, h }) => kv(`Views · ${cap(l.language)}`, h.cycle
      ? `${esc(shortDay(h.cycle))} · ${h.read.toLocaleString('en')} of ${h.of.toLocaleString('en')} read · Trending ${h.trending} · New hits ${h.newHitsBasis === 'week' ? h.newHits : 'by day'}`
      : 'Not collected yet')).join('')}`)]);

  const yAmber = d.languages.some((l) => l.years.some((y) => y.status !== 'complete'));
  cards.push([yAmber, card('Years curated', yAmber, `<div style="display:grid;grid-template-columns:repeat(${d.languages.length},minmax(0,1fr));gap:20px">${d.languages.map((l) =>
    `<div><div class="big">${l.years.filter((y) => y.status === 'complete').length}/${l.years.length}</div><div class="sec" style="font-size:13px">${esc(cap(l.language))}</div>
      <div class="cells" style="margin-top:8px">${l.years.slice().reverse().map((y) => `<div class="${y.status}" title="${y.year}"></div>`).join('')}</div></div>`).join('')}</div>`)]);

  const mr = d.health.mirror;
  const mAmber = mr.unfinished > 0 || ageDays(mr.newestComplete, now) > HEALTH.mirrorMaxDays;
  cards.push([mAmber, card('Label mirror', mAmber, `<div class="big">${mr.lists.toLocaleString('en')} <small>listings</small></div>${kv('Unfinished', mr.unfinished.toLocaleString('en'))}${kv('Newest complete', esc(fmtStart(mr.newestComplete)))}`)]);

  const vs = d.languages.map((l) => l.health.views);
  const vOld = vs.map((v) => v.oldest).filter(Boolean).sort()[0] ?? null, vNew = vs.map((v) => v.newest).filter(Boolean).sort().pop() ?? null;
  const vAmber = ageDays(vOld, now) > HEALTH.viewsMaxDays;
  cards.push([vAmber, card('View counts', vAmber, `<div class="big">${esc(fmtDay(vNew))}</div>${kv('Oldest', esc(fmtStart(vOld)))}${kv('Newest', esc(fmtStart(vNew)))}`)]);

  const q = d.quota, qpct = q.limit > 0 ? Math.min(100, (100 * q.used) / q.limit) : 100;
  const qAmber = q.used > HEALTH.quotaShare * q.limit;
  const until = q.reserveUntil ? ` until ${fmtDay(q.reserveUntil)}` : '';
  cards.push([qAmber, card('YouTube quota today', qAmber, `<div class="big">${q.used.toLocaleString('en')} <small>of ${q.limit.toLocaleString('en')} units</small></div>
    <div class="bar" style="height:10px;border-radius:5px"><div style="width:${qpct}%"></div></div>${kv('Sports reserve', `${q.reserve.toLocaleString('en')}${esc(until)}`)}`)]);

  const lost = d.languages.reduce((a, l) => a + l.health.playback.removed + l.health.playback.blockedUs, 0);
  cards.push([lost > 0, card('Playback', lost > 0, `<div class="big">${lost.toLocaleString('en')} <small>removed or blocked in the US</small></div>
    ${d.languages.map((l) => kv(cap(l.language), `${l.health.playback.removed} removed · ${l.health.playback.blockedUs} blocked`)).join('')}`)]);

  // JioSaavn tags (jiosaavn-tags.md §5.4, §7): failing and stale are separate warnings; never refreshed is neither.
  const tg = d.languages.flatMap((l) => (l.health.tags ?? []).map((t) => ({ l, t })));
  if (tg.length) {
    const tAmber = tg.some(({ t }) => t.failing || t.stale || t.never);
    const newestTag = tg.map(({ t }) => t.lastSuccessAt).filter(Boolean).sort().pop();
    const line = (t) => [
      t.lastSuccessAt ? esc(fmtDay(t.lastSuccessAt)) : 'Never refreshed',
      `${t.songs.toLocaleString('en')} songs`,
      ...(t.lastSuccessAt ? [`+${t.joined} −${t.left}`, `missing ${t.missing}`, `ambiguous ${t.ambiguous}`] : []),
      ...(t.notFound ? [`not found ${t.notFound}`] : []),
      ...(t.failing ? [`<span style="color:var(--warn)">Failing since ${esc(fmtDay(t.failing.since))}${t.failing.note ? ` (${esc(t.failing.note)})` : ''}</span>`] : []),
      ...(t.stale ? ['<span style="color:var(--warn)">Stale</span>'] : []),
    ].join(' · ');
    cards.push([tAmber, card('Tag lists', tAmber, `<div class="big">${newestTag ? esc(fmtDay(newestTag)) : 'Not refreshed yet'}</div>
      ${tg.map(({ l, t }) => kv(`${cap(l.language)} · ${TAG_NAME[t.tag] ?? human(t.tag)}`, line(t))).join('')}`)]);
  }

  // Mood corrections (mood-corrections-and-tag-moods.md A.7): Claude's mood → yours, only where they differ now; the latest ten.
  const mc = d.languages.filter((l) => l.health.corrections);
  if (mc.length) {
    const total = mc.reduce((n, l) => n + l.health.corrections.stored, 0);
    const latest = mc.flatMap((l) => l.health.corrections.latest.map((x) => ({ ...x, l }))).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10);
    cards.push([false, card('Moods', false, `<div class="big">${total.toLocaleString('en')} corrected</div>
      ${mc.map((l) => { const c = l.health.corrections; return kv(`${cap(l.language)} · Claude → yours`,
        [...c.overrules.map((o) => `${esc(moodName(o.from))} → ${esc(moodName(o.to))}: ${o.count}`), ...(c.unmatched ? [`not shown now ${c.unmatched}`] : [])].join(' · ') || '—'); }).join('')}
      ${latest.length ? `<h4>Latest</h4>${latest.map((x) => kv(`${esc(shortDay(x.at))} · ${cap(x.l.language)}`,
        `${esc(x.song ?? 'Song not shown now')}${x.film ? ` <span class="sec">· ${esc(x.film)}</span>` : ''} · ${x.from ? `${esc(moodName(x.from))} → ` : ''}${esc(moodName(x.to))}`)).join('')}` : ''}`)]);
  }

  // The always-on server (sharing-and-profiles.md §4): amber after more than 3 starts in a week (crashes), when the
  // off-laptop backup has not pushed for more than 2 days, or above 100 failed sign-ins today (sharing-phase-2-login.md §9).
  const sv = d.server;
  if (sv) {
    const bk = sv.backup, bAge = ageDays(bk?.lastPushedAt, now);
    const failed = sv.failedSignInsToday ?? 0;
    const sAmber = sv.startsLast7Days > 3 || bAge > 2 || failed > 100;
    cards.push([sAmber, card('Server', sAmber, `<div class="big">Up since ${esc(fmtStart(sv.startedAt))}</div>
      ${kv('Starts · last 7 days', sv.startsLast7Days.toLocaleString('en'))}
      ${kv('Backup pushed', bk?.lastPushedAt ? esc(fmtStart(bk.lastPushedAt)) : 'Never')}
      ${bk?.error ? kv('Last backup error', esc(bk.error)) : ''}
      ${kv('Failed sign-ins today', failed.toLocaleString('en'))}`)]);
  }

  // This device's last opens (performance-optimizations.md P0): amber when the newest open took over 3 s.
  const runs = PERF.list();
  if (runs.length) {
    const sec = (n) => `${(n / 1000).toFixed(1)} s`;
    const parts = (r) => [
      ...(r.page ? [`page ${sec(r.page.downloaded)}`, ...(r.page.frame != null ? [`frame ${sec(r.page.frame)}`] : []), `script ${sec(r.page.script ?? r.page.ready)}`] : []),
      ...Object.entries(r.steps).map(([k, v]) => `${k} ${sec(v)}`),
      ...(r.server && Object.keys(r.server).length ? [`server ${Object.entries(r.server).map(([k, v]) => `${k} ${v}`).join(' ')}`] : []),
      ...(r.data ? [`${r.data.kb.toLocaleString('en')} KB → ${r.data.mb} MB`] : []),
      ...(r.copy ? [`stored copy ${r.copy}`] : []),
    ].join(' · ');
    const slow = runs[0].kind === 'open' && runs[0].sinceStart > 3000;
    cards.push([slow, card('Speed · this device', slow, `<div class="big">${sec(runs[0].sinceStart ?? runs[0].total)} <small>${runs[0].kind === 'open' ? 'open' : 'back'}</small></div>
      ${runs.map((r) => kv(`${fmtStart(r.at)} · ${r.kind === 'open' ? 'Open' : 'Back'}${r.same ? ' · same' : ''} · ${sec(r.sinceStart ?? r.total)}`, esc(parts(r)))).join('')}`)]);
  }

  const amber = cards.filter(([a]) => a).length;
  const verdict = amber ? `<span class="verdict amber">${ICON_WARN}${amber} need${amber === 1 ? 's' : ''} attention</span>` : `<span class="verdict">${ICON_OK}All good</span>`;

  const pr = d.problems;
  const problems = pr.length ? `<section class="card amber"><div class="chd"><h2 class="lg">Problems <span class="sec" style="font-weight:500">· ${pr.length}</span></h2></div><div class="cb"><div style="overflow-x:auto"><table>
    <thead><tr><th>Step</th><th>Language</th><th>Year</th><th>Started</th><th>Status</th><th class="r">YouTube units</th></tr></thead>
    <tbody>${pr.map((r) => `<tr><td>${esc(STEP_LABEL[r.step] ?? human(r.step))}</td><td>${esc(langNames(r.language))}</td><td>${r.year ?? '—'}</td><td>${esc(fmtStart(r.startedAt))}</td>
      <td style="color:${r.status ? 'var(--warn)' : 'var(--sec)'}">${esc(r.status ? STATUS_LABEL[r.status] ?? human(r.status) : 'Unfinished')}</td><td class="r num">${r.youtubeUnits.toLocaleString('en')}</td></tr>`).join('')}</tbody></table></div></div></section>` : '';

  const cov = (l, key) => {
    const songs = [...new Map(l.all.filter((s) => s.inCat).map((s) => [s.videoId, s])).values()];
    return songs.length ? Math.round((100 * songs.filter((s) => s[key].length).length) / songs.length) : 0;
  };
  const hbar = (k, v, max, text) => `<div class="hbar"><span>${esc(k)}</span><div class="bar"><div style="width:${max ? Math.min(100, (100 * v) / max) : 0}%"></div></div><span>${text ?? v.toLocaleString('en')}</span></div>`;
  const built = d.languages.map((l) => {
    const h = l.health, f = h.funnel;
    const ex = h.exclusions, exMax = Math.max(1, ...ex.map((x) => x.count));
    const tl = Object.entries(h.tracklists).sort((a, b) => Object.keys(TRACKLIST_LABEL).indexOf(a[0]) - Object.keys(TRACKLIST_LABEL).indexOf(b[0]));
    const tlMax = Math.max(1, ...tl.map(([, n]) => n));
    const sg = cov(l, 'singerIds'), md = cov(l, 'composerIds');
    return `<section class="card"><div class="chd"><h3>${esc(cap(l.language))}</h3></div><div class="cb">
      <h4>Funnel</h4>${hbar('Uploads mirrored', f.mirrored, f.mirrored)}${hbar('Read as film songs', f.filmSongs, f.mirrored)}${hbar('Ranked', f.ranked, f.mirrored)}${hbar('In the catalog', f.catalog, f.mirrored)}
      <h4>Exclusion reasons</h4>${ex.length ? ex.map((x) => hbar(REASON_LABEL[x.reason] ?? human(x.reason), x.count, exMax)).join('') : '<div class="sec">—</div>'}
      <h4>Track lists</h4>${tl.length ? tl.map(([k, n]) => hbar(TRACKLIST_LABEL[k] ?? human(k), n, tlMax)).join('') : '<div class="sec">—</div>'}
      <h4>Artist credits</h4>${hbar('Singers', sg, 100, `${sg}%`)}${hbar('Music director', md, 100, `${md}%`)}</div></section>`;
  }).join('');

  $('screen').innerHTML = `<div class="pghead">${moreBack()}</div>
    <div class="hhead"><h1 class="vh">Health</h1>${verdict}</div>
    <div class="cards">${cards.map(([, c]) => c).join('')}</div>
    ${problems}
    <h2 class="hsec">How the catalog is built</h2>
    <div class="hgrid">${built}</div>`;
}
