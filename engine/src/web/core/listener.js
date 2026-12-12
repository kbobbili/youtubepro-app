/**
 * The listener layer (listener-data.md §5): Favorites and Recent as one pattern. Per language it holds the server's
 * latest snapshot (from /api/state) and this tab's unsaved overlay; the pages read snapshot merged with overlay, so a
 * refresh replaces the snapshot but never drops an unsaved change.
 *
 * - An acknowledgment moves the record into the snapshot before it leaves the overlay, so a saved change never
 *   disappears while waiting for the next refresh.
 * - An older refresh can't undo a newer acknowledgment: each one takes the next `ackSeq`; a refresh remembers the
 *   counter when it starts (`beginLoad`) and, when it lands, the acknowledgments made since are applied on top.
 * - Recent starts are operations, each acknowledged only by its own POST, sent one at a time in start order. A
 *   temporary failure keeps the head and retries after the next refresh, backing off up to 10 minutes; 400 drops it.
 *
 * - Plays go through an outbox kept in storage, one key per person and tab (`mc.plays.<person>.<tabId>`, written only
 *   by its tab; every entry also names its person), so a play survives a closed tab or a lost network (§5.3). A tab
 *   reads only its own person's keys, for History and for adoption: a key of theirs whose tab closed, or that has not
 *   been written for 3 minutes, is adopted by the next of their tabs that sees it. Sent by language in batches of at
 *   most 40 plays and 24 KB, one batch in flight; an acknowledgment clears an entry only if it has not grown since.
 *
 * Per person (sharing-phase-3-per-person.md §6): nothing in storage is read, adopted or sent until `setPerson` names
 * the signed-in person. Another person's keys are never adopted, sent, shown or deleted, except a key whose entries are
 * all past 90 days (any tab removes it, as it does a legacy `mc.outbox.` key). Legacy keys (pages from before Phase 3,
 * when only the owner was invited) are the owner's: an owner's tab adopts quiet ones and stamps their entries. Every
 * write names the person (`as`); a 409 means the browser now belongs to someone else: the layer stops writing for good
 * and calls `o.personChanged()`.
 *
 * `o.send(path, method, body, keepalive)` → Promise<{ status, body }> (status 0: the network failed); `o.now()` → ms;
 * `o.changed(kind, lang)` asks the page to redraw; `o.log(text)`; `o.store` { get, set, remove, keys } (localStorage);
 * `o.tabId`; `o.personChanged()`.
 */
export const RECENT_KEPT = 12;
export const NOT_RECENT = new Set(['mix', 'history']);
export const LISTEN_RETRY = { firstMs: 5000, maxMs: 10 * 60_000 };
export const OUTBOX = { prefix: 'mc.plays.', legacy: 'mc.outbox.', max: 500, batchBytes: 24 * 1024, batchCount: 40, staleMs: 3 * 60_000, keptMs: 90 * 86_400_000, heardMaxS: 3600 };
export const utf8Len = (s) => new TextEncoder().encode(s).length;
/** A recipe's identity, as the server makes it: the recipe without label, colour and shuffle (and `rkey`, the card's own copy of this key), as JSON with sorted keys. */
export function recipeKeyOf(recipe) {
  const r = JSON.parse(JSON.stringify(recipe));
  return JSON.stringify(Object.fromEntries(Object.keys(r).filter((k) => !['label', 'color', 'shuffle', 'rkey'].includes(k)).sort().map((k) => [k, r[k]])));
}
/** The recipe as sent: plain JSON, without the card's own fields. */
export const bareRecipe = (r) => JSON.parse(recipeKeyOf(r));
export function makeListener(o) {
  const snap = new Map();       // language → { favorites: Map(song key → fav), recent: [{ recipe, label, color, shuffle, playedAt, rkey }], plays: Map(play ID → play) }
  const favPending = new Map(); // "<language>\n<song key>" → { on, fav }: the overlay wins while pending
  const ops = new Map();        // language → Recent starts not yet acknowledged, oldest first
  const sending = new Set();    // languages with a Recent POST in flight
  const retry = { untilMs: 0, ms: 0 };
  let ackSeq = 0, opSeq = 0;
  let acked = [];               // acknowledgments a refresh in flight may not have seen: { seq, kind, lang, ... }
  const box = new Map();        // this tab's outbox: play ID → play ({ playId, person, language, tmdbId, songKey, videoId, playedAt, heardS })
  let me = null;                // the signed-in person: { id, owner }; null until setPerson
  let boxKey = null;            // `mc.plays.<person>.<tab>`, once the person is known
  let halted = false;           // a 409: this browser is someone else's now; never write again (§6.2)
  const boxRetry = { untilMs: 0, ms: 0 };
  let boxSending = false, boxDirty = false, boxClosed = false;
  /** A write refused with 409 (person changed, or a reload is needed): stop for good and let the page reload. */
  function personChanged(what) {
    o.log(`${what} not saved: the signed-in person changed`);
    if (halted) return;
    halted = true;
    persist();
    o.personChanged?.();
  }
  const of = (l) => snap.get(l) ?? snap.set(l, { favorites: new Map(), recent: [], plays: new Map() }).get(l);
  const fromServer = (r) => ({ recipe: r.recipe, label: r.label, color: r.color, shuffle: !!r.shuffle, playedAt: r.playedAt, rkey: recipeKeyOf(r.recipe) });

  function applyAck(a) {
    const s = of(a.lang);
    if (a.kind === 'recent') s.recent = a.list.map(fromServer);
    else if (a.kind === 'play') { const old = s.plays.get(a.play.playId); if (!old || old.heardS < a.play.heardS) s.plays.set(a.play.playId, a.play); }
    else if (a.on) s.favorites.set(a.fav.songKey, a.fav);
    else s.favorites.delete(a.songKey);
  }
  function ack(a) {
    a.seq = ++ackSeq;
    acked.push(a);
    applyAck(a);
  }

  async function pump(l) {
    const q = ops.get(l);
    if (halted || !me || !q?.length || sending.has(l) || o.now() < retry.untilMs) return;
    const op = q[0];
    sending.add(l);
    let r;
    try { r = await o.send('/api/recent', 'POST', { language: l, recipe: op.recipe, label: op.label, color: op.color, shuffle: op.shuffle, as: me?.id }); } catch { r = { status: 0 }; }
    sending.delete(l);
    if (r.status === 409) { personChanged('Recent start'); return; } // kept: the reload decides whose it is
    if (r.status === 200 && Array.isArray(r.body?.recent)) {
      retry.ms = 0; retry.untilMs = 0;
      ack({ kind: 'recent', lang: l, list: r.body.recent });
      q.shift();
      o.changed('recent', l);
      return pump(l);
    }
    if ([400, 405, 413, 415].includes(r.status)) { // a page bug: never resend the same start
      o.log(`Recent start dropped (${r.status}): ${op.label}`);
      q.shift();
      o.changed('recent', l);
      return pump(l);
    }
    retry.ms = Math.min(retry.ms ? retry.ms * 2 : LISTEN_RETRY.firstMs, LISTEN_RETRY.maxMs); // network, 5xx, 503, 403, 408, 429
    retry.untilMs = o.now() + retry.ms;
  }

  // ---- The plays outbox (§5.3) ----
  const readKey = (k) => { try { const v = JSON.parse(o.store?.get(k) ?? 'null'); return v && Array.isArray(v.entries) ? v : null; } catch { return null; } };
  function persist() {
    if (!o.store || !boxKey) return;
    try {
      if (box.size) o.store.set(boxKey, JSON.stringify({ beat: o.now(), closed: boxClosed, entries: [...box.values()] }));
      else o.store.remove(boxKey);
    } catch { /* storage full or blocked: the entries are still in memory */ }
  }
  /** Keep the larger of two copies of a play; true when `p` is new or grew. */
  function keep(p) {
    const old = box.get(p.playId);
    if (old && old.heardS >= p.heardS) return false;
    box.set(p.playId, p);
    return true;
  }
  function trimBox() {
    const cutoff = new Date(o.now() - OUTBOX.keptMs).toISOString();
    for (const [id, p] of box) if (p.playedAt < cutoff) { box.delete(id); o.log(`Play dropped: past retention (${p.playedAt})`); }
    if (box.size <= OUTBOX.max) return;
    const oldest = [...box.values()].sort((a, b) => a.playedAt.localeCompare(b.playedAt)).slice(0, box.size - OUTBOX.max);
    for (const p of oldest) { box.delete(p.playId); o.log(`Play dropped: the outbox is full (${p.playedAt})`); }
  }
  /** One of this person's outbox keys (another tab of theirs). */
  const mine = (k) => !!me && k !== boxKey && k.startsWith(`${OUTBOX.prefix}${me.id}.`);
  /**
   * Take in the outboxes of this person's tabs that closed or went quiet (only entries stamped with this person), and,
   * for the owner, quiet legacy keys (stamped as they come in); their keys are removed. Any other outbox key, another
   * person's or a legacy one, is removed only once every entry in it is past 90 days (§6.3).
   */
  function adopt() {
    if (!o.store || !me) return;
    let took = false;
    const cutoff = new Date(o.now() - OUTBOX.keptMs).toISOString();
    for (const k of o.store.keys()) {
      if (k === boxKey) continue;
      const legacy = k.startsWith(OUTBOX.legacy);
      if (mine(k) || (legacy && me.owner)) {
        const v = readKey(k);
        if (v && !v.closed && o.now() - (v.beat ?? 0) < OUTBOX.staleMs) continue; // its tab is alive
        for (const p of v?.entries ?? []) {
          if (legacy) took = keep({ ...p, person: me.id }) || took;
          else if (p.person === me.id) took = keep(p) || took;
        }
        try { o.store.remove(k); } catch { /* best-effort */ }
      } else if (legacy || k.startsWith(OUTBOX.prefix)) {
        const v = readKey(k);
        if ((v?.entries ?? []).every((p) => !(p.playedAt >= cutoff))) try { o.store.remove(k); } catch { /* best-effort */ }
      }
    }
    if (took) { trimBox(); persist(); }
  }
  const wire = (p) => ({ playId: p.playId, tmdbId: p.tmdbId, songKey: p.songKey, videoId: p.videoId, playedAt: p.playedAt, heardS: p.heardS });
  /** The outbox as batches: by language, oldest first, at most 40 plays and 24 KB of JSON each. */
  function batches() {
    const out = [];
    const byLang = new Map();
    for (const p of [...box.values()].filter((x) => x.person === me?.id).sort((a, b) => a.playedAt.localeCompare(b.playedAt))) (byLang.get(p.language) ?? byLang.set(p.language, []).get(p.language)).push(p);
    for (const [language, list] of byLang) {
      let cur = [], bytes = utf8Len(JSON.stringify({ language, plays: [] }));
      const base = bytes;
      for (const p of list) {
        const n = utf8Len(JSON.stringify(wire(p))) + 1;
        if (cur.length && (cur.length >= OUTBOX.batchCount || bytes + n > OUTBOX.batchBytes)) { out.push({ language, plays: cur }); cur = []; bytes = base; }
        cur.push(p);
        bytes += n;
      }
      if (cur.length) out.push({ language, plays: cur });
    }
    return out;
  }
  /** Send one batch; false on a temporary failure (stop and back off). A batch the server calls malformed is split once
   *  into single plays; a single play that still fails is dropped, so the same failing batch is never resent. */
  async function sendBatch(b, alone) {
    let r;
    try { r = await o.send('/api/plays', 'POST', { language: b.language, plays: b.plays.map(wire), as: me.id }); } catch { r = { status: 0 }; }
    if (r.status === 409) { personChanged('Plays'); return false; } // every entry stays, stamped with this person
    if (r.status === 200 && Array.isArray(r.body?.stored)) {
      const stored = new Map(r.body.stored.map((x) => [x.playId, x.heardS]));
      const rejected = new Set((r.body.rejected ?? []).map((x) => x.playId));
      for (const sent of b.plays) {
        const now = box.get(sent.playId), held = stored.get(sent.playId);
        if (held != null) {
          ack({ kind: 'play', lang: sent.language, play: { ...sent, heardS: held } });
          if (now && now.heardS <= held) box.delete(sent.playId); // grown since: sent again
        } else {
          o.log(`Play refused${rejected.has(sent.playId) ? '' : ' (no answer for it)'}: ${sent.playId}`);
          if (now === sent) box.delete(sent.playId);
        }
      }
      persist();
      o.changed('plays', b.language);
      return true;
    }
    if ([400, 413, 415].includes(r.status)) {
      if (!alone && b.plays.length > 1) {
        for (const p of b.plays) if (!(await sendBatch({ language: b.language, plays: [p] }, true))) return false;
        return true;
      }
      for (const p of b.plays) { o.log(`Play dropped (${r.status}): ${p.playId}`); if (box.get(p.playId) === p) box.delete(p.playId); }
      persist();
      o.changed('plays', b.language);
      return true;
    }
    return false; // network, 5xx, 503 (no user.db), 403 (origin not configured), 408, 429: keep everything
  }
  async function pumpPlays() {
    if (halted || !me || boxSending || o.now() < boxRetry.untilMs) return;
    trimBox();
    if (!box.size) return;
    boxSending = true;
    boxDirty = false;
    let ok = true;
    for (const b of batches()) if (!(ok = await sendBatch(b, false))) break;
    boxSending = false;
    if (!ok) {
      if (halted) return;
      boxRetry.ms = Math.min(boxRetry.ms ? boxRetry.ms * 2 : LISTEN_RETRY.firstMs, LISTEN_RETRY.maxMs);
      boxRetry.untilMs = o.now() + boxRetry.ms;
      o.log(`Plays not sent; retrying in ${Math.round(boxRetry.ms / 1000)} s`);
      return;
    }
    boxRetry.ms = 0; boxRetry.untilMs = 0;
    if (boxDirty) return pumpPlays(); // a play was added or grew while sending
  }

  const api = {
    /** The signed-in person (from the page answer, or /api/me), before anything in storage is touched; set once per page. */
    setPerson(id, owner) {
      if (me || !id) return;
      me = { id, owner: !!owner };
      boxKey = `${OUTBOX.prefix}${id}.${o.tabId ?? 'tab'}`;
      for (const p of box.values()) p.person ??= id; // counted before the person was known
    },
    /** The person-change step (§6.2): stop writing for good; the outbox stays in storage under this person. */
    halt() { halted = true; persist(); },
    /** A refresh begins: the counter it will compare against when it lands. */
    beginLoad: () => ackSeq,
    /** A refresh landed: `users` is /api/state's `user` block (language → { favorites, recent }). */
    applyLoad(users, languages, token) {
      snap.clear();
      for (const l of languages) {
        const u = users?.[l] ?? {};
        snap.set(l, { favorites: new Map((u.favorites ?? []).map((f) => [f.songKey, f])), recent: (u.recent ?? []).map(fromServer), plays: new Map((u.plays ?? []).map((p) => [p.playId, { ...p, language: l }])) });
      }
      for (const a of acked) if (a.seq > token) applyAck(a);
      acked = acked.filter((a) => a.seq > token); // a refresh that started after them has landed
      adopt();
      persist(); // the heartbeat: other tabs see this one is alive
      api.resume();
    },
    /** Send what is waiting (after a refresh, a page load or a return to the page), unless backing off. */
    resume() { for (const l of ops.keys()) void pump(l); void pumpPlays(); },

    // ---- Favorites ----
    /** language → Map(song key → fav): snapshot with the pending writes applied. */
    favorites(l) {
      const m = new Map(of(l).favorites);
      for (const [k, p] of favPending) {
        const [lang, key] = k.split('\n');
        if (lang !== l) continue;
        if (p.on) m.set(key, p.fav); else m.delete(key);
      }
      return m;
    },
    /** Heart or unheart at once, then write. Resolves true when saved, false when it failed (the overlay is dropped). */
    async setFavorite(l, fav, on) {
      const k = `${l}\n${fav.songKey}`, p = { on, fav };
      favPending.set(k, p);
      o.changed('favorites', l);
      let r;
      if (halted) r = { status: 409 };
      else try { r = await o.send('/api/favorites', on ? 'POST' : 'DELETE', { language: l, tmdbId: fav.tmdbId, songKey: fav.songKey, videoId: fav.videoId, as: me?.id }); } catch { r = { status: 0 }; }
      if (r.status === 409) personChanged('Heart');
      const ok = r.status === 200;
      // The server's answer is the truth for this song even when a later click is still pending (its overlay wins).
      if (ok) ack(on ? { kind: 'fav', lang: l, on: true, fav: r.body?.favorite ? { tmdbId: r.body.favorite.tmdbId, songKey: r.body.favorite.songKey, videoId: r.body.favorite.videoId, addedAt: r.body.favorite.addedAt } : fav } : { kind: 'fav', lang: l, on: false, songKey: fav.songKey });
      if (favPending.get(k) !== p) return ok; // a later click on the same song owns the state now
      favPending.delete(k);
      o.changed('favorites', l);
      return ok;
    },

    // ---- Recent ----
    /** A language's Recent: unacknowledged starts on top (newest first), hiding the snapshot's entry for the same recipe. */
    recent(l) {
      const seen = new Set(), out = [];
      for (const e of [...(ops.get(l) ?? [])].reverse().concat(of(l).recent)) {
        if (seen.has(e.rkey)) continue;
        seen.add(e.rkey);
        out.push({ ...e.recipe, label: e.label, color: e.color, shuffle: e.shuffle, rkey: e.rkey });
      }
      return out.slice(0, RECENT_KEPT);
    },
    /** A queue started from `recipe`: on top at once, then written in start order. Never the Daily Mix or History. */
    startRecent(recipe, label, color, shuffle) {
      if (!recipe?.lang || recipe.lang === 'all' || NOT_RECENT.has(recipe.kind)) return; // Recent is per language
      const r = bareRecipe(recipe), l = r.lang;
      const q = ops.get(l) ?? ops.set(l, []).get(l);
      q.push({ opId: ++opSeq, recipe: r, rkey: recipeKeyOf(r), label, color, shuffle: !!shuffle });
      o.changed('recent', l);
      void pump(l);
    },
    // ---- Plays ----
    /** A play counted or grew (the play counter): into the outbox at once, then sent. */
    recordPlay(p) {
      const play = { ...p, person: me?.id ?? null, heardS: Math.min(OUTBOX.heardMaxS, Math.floor(p.heardS)) };
      if (play.heardS < 1 || !keep(play)) return;
      trimBox();
      persist();
      boxDirty = true;
      o.changed('plays', play.language);
      void pumpPlays();
    },
    /** A language's plays, newest first: the server's, with this person's unsent ones from every tab of theirs (the
     *  larger copy of each wins). Never another person's, nor legacy keys not yet adopted (§6.2). */
    plays(l) {
      const m = new Map(of(l).plays);
      const add = (p) => { if (p.language !== l || p.person !== me?.id) return; const old = m.get(p.playId); if (!old || old.heardS < p.heardS) m.set(p.playId, p); };
      for (const p of box.values()) add(p);
      if (o.store) for (const k of o.store.keys()) if (mine(k)) for (const p of readKey(k)?.entries ?? []) add(p);
      return [...m.values()].sort((a, b) => b.playedAt.localeCompare(a.playedAt));
    },
    /** Rewrite this tab's key (its heartbeat), and take in quiet tabs' outboxes. */
    beat() { adopt(); persist(); },
    /** The page is going away: mark the key closed (another tab may adopt it) and send once without waiting. Browsers
     *  cap keepalive bodies at 64 KB in all, so two batches at most; the rest go on the next load. */
    closeTab() {
      boxClosed = true;
      trimBox();
      persist();
      if (halted || !me) return;
      for (const b of batches().slice(0, 2)) void o.send('/api/plays', 'POST', { language: b.language, plays: b.plays.map(wire), as: me.id }, true).catch(() => {});
    },
    /** Back from the back-forward cache: the key is this tab's again. */
    reopenTab() { boxClosed = false; persist(); void pumpPlays(); },
    /** For tests and the console: what is waiting. */
    pending: () => ({ recent: [...ops].map(([l, q]) => [l, q.length]), favorites: favPending.size, acked: acked.length, retryMs: retry.ms, plays: box.size, playsRetryMs: boxRetry.ms, halted }),
  };
  return api;
}
