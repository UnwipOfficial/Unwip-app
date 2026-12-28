// Sync with iCloud (docs/ICLOUD-PLAN.md): the iPhone and iPad app only. LOCKED: tools/icloud-freeze.py.
// SWITCHED OFF: nothing here runs unless window.UNWIP_ICLOUD is true, and no build of Unwip sets it yet (only the checks do).
// The Apple side is ios/ios/App/App/UnwipCloud.swift: it lists, reads, saves and moves, and decides nothing.
//
// The same rules as your own server's (serversync.js) and Dropbox's: nothing is ever thrown away; a chapter changed on
// two devices keeps both; shared settings are merged; a book deleted elsewhere goes to Deleted books here. The parts that
// join two versions of a book are copied from serversync.js word for word (tests/sync/iccopies.py checks they still match).
//
// What's different, because iCloud can't say "only save this if nobody has changed it since I looked":
//   - The Apple side can still promise that for this device's own copy, so nothing that has arrived is written over
//     unseen. Between devices, iCloud picks one version and puts the other aside. Unwip reads every version put aside,
//     keeps it (joined, or as a conflicted copy) and only then says it's settled.
//   - Words this device sent aren't safe until Apple says they're uploaded (`up`). If something else turns up in their
//     place before that, they're treated as changed here and kept.
//   - MISSING IS NEVER DELETED. A file goes from this device only when the device that deleted it says so, in its own
//     note (_Notes/gone-….json). A file that's missing with no note is waited for, then sent up again.
//   - A file that hasn't arrived, or is out of date, isn't read, written or counted as anything but "waiting".
//   - A book's file list isn't taken in until the chapters it names are here (HOLD), so half a book never opens.
//   - Another Apple Account, or signed out: everything stops, and nothing is sent.
//   - Two devices that make the same file offline can end up with "name 2.html": it's treated as a version put aside.
window.UnwipICloud = (function () {
  'use strict';
  const F = window.folio, N = window.UnwipNative && window.UnwipNative.icloud;
  if (window.UNWIP_ICLOUD !== true || !F || !F.web || !N) return null;
  const KEY = 'unwip-icloud';
  const U = () => window.__unwip;
  const load = () => { try { const c = JSON.parse(localStorage.getItem(KEY) || 'null'); return c && c.who ? c : null; } catch { return null; } };
  const save = c => { try { if (c) localStorage.setItem(KEY, JSON.stringify(c)); else localStorage.removeItem(KEY); } catch {} };
  const connected = () => !!load();
  // waits (the checks make them short)
  const T = Object.assign({ missing: 600000, hold: 1800000, settled: 3600000, first: 20000, again: 5000 }, window.UNWIP_ICLOUD_WAITS || {});

  // ---------------------------------------------------------------- one service at a time
  // syncchoice.js and dropbox.js are locked, so this wraps them from outside: while iCloud is connected it's the
  // service, and the other two can't be connected
  const C0 = window.UnwipSyncChoice;
  const Choice = { service: () => connected() ? self : C0.service(), active: () => connected() ? 'icloud' : C0.active(), canConnect: which => { const a = Choice.active(); return !a || a === which; } };
  if (C0) window.UnwipSyncChoice = Choice;
  function icloudFirst() {
    const u = U(); if (!u) return;
    return u.modal({ title: 'One sync service at a time', body: '<p>Unwip is syncing with iCloud. To use Dropbox or your own server instead, disconnect iCloud first in Settings › Where your books live.</p><p>Disconnecting deletes nothing.</p>', buttons: [{ label: 'OK', value: true, kind: 'primary' }] });
  }
  document.addEventListener('click', e => {
    if (!connected()) return;
    const t = e.target && e.target.closest && e.target.closest('[data-dbx="connect"], #dbx-pill, #dbx-mini, .sv-others [data-sv="nc"]'); if (!t) return;
    e.preventDefault(); e.stopImmediatePropagation(); icloudFirst();
  }, true);
  { const D = window.UnwipDropbox; if (D && !D.__icWrapped) { const raw = D.connect; D.connect = (...a) => connected() ? icloudFirst() : raw(...a); D.__icWrapped = true; } }

  const FS = F.__fs, emit = F.__emit, DEVICE = F.__device || 'phone';
  const LOCAL = 'Unwip/', STATE = 'app/icloud.json', LAYOUT = 2, NOTES = '_Notes/', LAYOUT_FILE = NOTES + 'layout.json';
  const CONFLICT = /\(([^()]*?)(?:['’]s)?\s*conflicted copy[^()]*\)/i;
  // which files travel: the same as your own server's
  const shaped = rel => {
    if (CONFLICT.test(rel)) return false;
    const m = /^([^/]+)\/(.+)$/.exec(rel); if (!m) return false;
    if (m[1].toLowerCase() === '_build') return /^items\/[\w-]+\.json$/.test(m[2]);
    if (m[1].toLowerCase() === '_settings') return m[2].toLowerCase() === 'shared.json';
    if (m[1].toLowerCase() === '_play') return /^(play\.json|pieces\/[\w-]+\.html|proof\/[\w-]+\.json)$/.test(m[2]);   // practice in Play (owner, 27 Dec)
    if (m[1].startsWith('_')) return false;
    if (/(^|\/)(desktop\.ini|thumbs\.db|\.ds_store|icon\r|~\$[^/]*|\.[^/]*)$/i.test(m[2])) return false;
    return /^project\.json$|^docs\/[\w-]+\.html$|^media\/[^/]+$|^snapshots\/[\w-]+\/[^/]+$|^proof\/[\w-]+\.json$/.test(m[2]);
  };
  const PROJECT = /^[^/]+\/project\.json$/;
  const skips = rel => !!(st && [...(st.localOnly || []), ...(st.removedHere || [])].some(n => n.toLowerCase() === rel.split('/')[0].toLowerCase()));
  const tracked = rel => shaped(rel) && !skips(rel);
  const isText = rel => /\.(html|json)$/.test(rel);
  const asBytes = v => v == null ? null : typeof v === 'string' ? new TextEncoder().encode(v) : v instanceof Uint8Array ? v : new Uint8Array(v);
  const asText = v => typeof v === 'string' ? v : new TextDecoder().decode(v);
  const sha = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
  const sleep = ms => new Promise(res => setTimeout(res, ms));
  const ec = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------------------------------------------------------------- state (kept on this device only)
  // records: what each file was when it was last the same here and in iCloud
  //   { hash, up, mine, past, prev, shape, extra, missAt, noteAt }
  //   up: Apple has said it's uploaded. mine: this device wrote it. prev: what it was before that (to join versions)
  //   past: deletion notes up to this time are about an older file of the same name
  let st = null;
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const fresh = who => ({ who, me: newId(), records: {}, localOnly: [], removedHere: [], gone: { files: [], books: [] }, toBin: [], held: {}, since: Date.now() });
  async function loadSt() { if (!st) { const was = await FS.json(STATE, null); st = was && was.records ? { ...fresh(was.who), ...was } : fresh(''); } return st; }
  // saving goes through the other services' hooks too, which do nothing while they aren't connected
  const prevWrite = FS.write, prevRemove = FS.remove;
  const rawWrite = (p, d) => prevWrite(p, d), rawRemove = p => prevRemove(p);
  const persist = () => rawWrite(STATE, JSON.stringify(st));
  const on = () => connected() && !!st;

  // every save marks the file as changed, and a sync follows a few seconds later (when syncing by itself)
  const dirty = new Set(), dropping = new Set();
  let firstRound = true;
  const marked = p => {
    if (!connected() || !st || !p.startsWith(LOCAL)) return;   // a device not on iCloud: nothing at all happens here
    const rel = p.slice(LOCAL.length); dirty.add(rel.toLowerCase());
    if (tracked(rel)) {
      const book = rel.split('/')[0], waiting = st.waiting || [];
      if (!st.pending || !waiting.includes(book)) { st.pending = true; st.waiting = [...new Set([...waiting, book])]; persist(); renderSoon(); bookMarks(); }
    }
    soon();
  };
  FS.write = async (p, d) => { const r = await prevWrite(p, d); marked(p); return r; };
  FS.remove = async p => { const r = await prevRemove(p); marked(p); return r; };
  let marksT = null;
  const bookMarks = () => { clearTimeout(marksT); marksT = setTimeout(() => { const lib = document.getElementById('library'); if (lib && !lib.classList.contains('hidden') && U() && !U().S.slug) U().showLibrary(); }, 400); };
  const auto = () => !!(st && st.auto);
  let news = false, newsBooks = new Set();
  let holds = 0, heldBack = false, soonT = null, firstDirtyAt = 0;
  async function hold(fn) {
    holds++;
    try { return await fn(); }
    finally { if (--holds === 0 && heldBack) { heldBack = false; firstDirtyAt = 0; soon(); } }
  }
  function soon() {
    if (!on() || !auto()) return;
    if (holds) { heldBack = true; return; }
    if (!firstDirtyAt) firstDirtyAt = Date.now();
    clearTimeout(soonT);
    const wait = Date.now() - firstDirtyAt > 20000 ? 0 : 4000;
    soonT = setTimeout(() => { firstDirtyAt = 0; sync({ quiet: true }); }, wait);
  }

  // ---------------------------------------------------------------- talking to iCloud
  let progress = null, lastError = '', arriving = 0, sending = 0, full = false;
  class Waiting extends Error {}
  const OFF = 'iCloud isn’t available. Check that you’re signed in to iCloud on this device, and that iCloud Drive is on for Unwip.';
  // an Apple call that never comes back would hold everything up: it's given up on, and the next sync starts again
  const within = (p, ms, what) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`iCloud took too long (${what})`)), ms); })]).finally(() => clearTimeout(t)); };
  async function account() {
    const s = await within(N.status(), 20000, 'opening');
    if (!s || !s.available) throw new Error(OFF);
    if (st.who !== s.who) { st.other = true; await persist(); throw new Error('This device is signed in to a different Apple Account now. To be safe, nothing was sent or changed. Sign back in, or disconnect iCloud in Settings and connect again.'); }
    if (st.other) { st.other = false; await persist(); }
  }
  async function listing(wait) {
    const until = Date.now() + (wait == null ? T.first : wait);
    for (;;) {
      const r = await within(N.list(), 90000, 'looking');
      if (r && r.ready) { full = !!r.full; return r.files || []; }
      if (Date.now() >= until) throw new Waiting('Waiting for iCloud');
      await sleep(Math.min(700, T.again));
    }
  }
  // null: it hasn't arrived yet
  async function getFile(rel) { const r = await within(N.read(rel), 120000, 'fetching'); return r && r.bytes ? r : null; }
  const putFile = (rel, bytes, expect) => within(N.write(rel, bytes, expect), 120000, 'saving');

  // what's in iCloud: files that travel, by lowercase name; other names for the same file (twins); this app's own notes
  const TWIN = /^(.+) (\d{1,3})(\.(?:html|json))$/;
  function sorted(rows) {
    const files = {}, twins = {}, notes = {};
    for (const x of rows) {
      const k = x.rel.toLowerCase();
      if (x.rel.startsWith(NOTES)) { notes[x.rel] = x; continue; }
      if (shaped(x.rel)) { if (files[k]) { console.warn('iCloud has two files whose names differ only in upper and lower case; the second is left alone'); continue; } files[k] = { ...x }; continue; }
      const m = TWIN.exec(x.rel);
      if (m && shaped(m[1] + m[3])) (twins[(m[1] + m[3]).toLowerCase()] = twins[(m[1] + m[3]).toLowerCase()] || []).push({ ...x, base: m[1] + m[3] });
    }
    return { files, twins, notes };
  }
  const here_ = R => !!(R && R.state === 'current' && R.hash);   // in iCloud, and the newest version is on this device
  const bookless = cache => { const books = new Set(Object.keys(cache).filter(k => PROJECT.test(k)).map(k => k.split('/')[0])); return k => !/^_(build|settings|play)\//.test(k) && !books.has(k.split('/')[0]); };

  // ---------------------------------------------------------------- "I deleted this": one note per device, written only by that device
  let noted = { files: {}, books: {} };   // what every device's notes say, newest first where two speak of one file
  const noteCache = {};
  async function readNotes(notes) {
    const out = { files: {}, books: {} }, mine = `${NOTES}gone-${st.me}.json`, late = [];
    const take = (j, own) => {
      for (const [rel, hash, at] of (j && j.files) || []) { const k = String(rel).toLowerCase(); (out.files[k] = out.files[k] || []).push({ hash, at: +at || 0, own }); }
      for (const [slug, at, by] of (j && j.books) || []) { const k = String(slug).toLowerCase(); if (!out.books[k] || out.books[k].at < at) out.books[k] = { at: +at || 0, by, own }; }
    };
    take(st.gone, true);
    for (const x of Object.values(notes)) {
      if (x.rel === mine || !/^_Notes\/gone-[\w-]+\.json$/.test(x.rel)) continue;
      if (!here_(x)) { late.push(x.rel); continue; }
      let c = noteCache[x.rel];
      if (!c || c.hash !== x.hash) { const got = await getFile(x.rel); if (!got) { late.push(x.rel); continue; } try { c = noteCache[x.rel] = { hash: got.hash, j: JSON.parse(asText(got.bytes)) }; } catch { continue; } }
      take(c.j);
    }
    noted = out;
    return late;
  }
  const newestNote = k => Math.max(0, ...(noted.files[k] || []).map(n => n.at), PROJECT.test(k) && noted.books[k.split('/')[0]] ? noted.books[k.split('/')[0]].at : 0);
  const fileGone = (k, rec) => !!rec && (noted.files[k] || []).some(n => n.hash === rec.hash && n.at > (rec.past || 0));
  const bookGone = (book, rec) => { const n = noted.books[book]; return !!(n && rec && n.at > (rec.past || 0)); };
  let goneChanged = false;
  function noteGone(rel, hash) { st.gone.files = st.gone.files.filter(f => f[0].toLowerCase() !== rel.toLowerCase()); st.gone.files.push([rel, hash, Date.now()]); goneChanged = true; }
  function noteBook(slug) { st.gone.books = st.gone.books.filter(b => b[0].toLowerCase() !== slug.toLowerCase()); st.gone.books.push([slug, Date.now(), DEVICE]); goneChanged = true; }
  function backAgain(k) {   // this device has put a file (or book) of that name back: its own note about it goes
    const f = st.gone.files.length, b = st.gone.books.length;
    st.gone.files = st.gone.files.filter(x => x[0].toLowerCase() !== k); if (PROJECT.test(k)) st.gone.books = st.gone.books.filter(x => x[0].toLowerCase() !== k.split('/')[0]);
    if (f !== st.gone.files.length || b !== st.gone.books.length) goneChanged = true;
  }
  async function sendNotes() {
    if (!goneChanged && !st.goneWaiting) return;
    const old = Date.now() - 400 * 86400000;
    st.gone.files = st.gone.files.filter(f => f[2] > old).slice(-20000); st.gone.books = st.gone.books.filter(b => b[1] > old);
    st.goneWaiting = true; goneChanged = false; await persist();
    await putFile(`${NOTES}gone-${st.me}.json`, asBytes(JSON.stringify({ v: 1, ...st.gone })), null);
    st.goneWaiting = false; await persist();
  }
  // a file goes to _Deleted/<date> files/ in iCloud, never a real delete
  let binStamp = 0;
  async function binFile(rel) {
    if (!binStamp) binStamp = Date.now();
    await within(N.move(rel, `_Deleted/${binStamp} files/${rel}`), 60000, 'moving'); return true;
  }
  async function moveBook(slug) {
    try { await within(N.move(slug, `_Deleted/${Date.now()} ${slug}`), 120000, 'moving'); } catch (e) { return e.message || String(e); }
    noteBook(slug); await persist();
    try { await sendNotes(); } catch {}   // it goes with the next sync
    return true;
  }

  // ---------------------------------------------------------------- the sync itself
  let running = null, renderT = 0, againT = null, filedAt = 0;
  const renderSoon = () => { if (!renderT) renderT = setTimeout(() => { renderT = 0; render(); }, 250); };
  function progressText(short) {
    const p = progress; if (!p) return 'Syncing…';
    if (p.phase === 'list') return short ? 'Checking…' : 'Checking iCloud…';
    const left = Math.max(0, p.todo - p.done);
    if (short) return !p.todo || !left ? 'Syncing…' : `Syncing ${Math.min(p.done + 1, p.todo).toLocaleString()} of ${p.todo.toLocaleString()}…`;
    return left ? `Syncing… ${left.toLocaleString()} file${left === 1 ? '' : 's'} left` : 'Syncing… finishing';
  }
  function sync(opts = {}) {
    if (!connected() || !st) return Promise.resolve(false);
    if (running) { running.again = true; return running.p; }
    running = { again: false };
    running.p = (async () => {
      // before every round, not only the first: the open book files a kept version into its list a moment after it's
      // told, and a round that wrote the list before that was saved dropped it again (icstress.py, 28 Dec)
      const flush = async () => { if (filedAt) { const left = 700 - (Date.now() - filedAt); filedAt = 0; if (left > 0) await sleep(left); } try { if (U() && U().flushAll) await U().flushAll(); } catch {} };
      try { let rounds = 0; do { running.again = false; await flush(); await syncOnce(opts); } while (running.again && ++rounds < 3); lastError = ''; return true; }
      catch (e) {
        if (e instanceof Waiting) { lastError = ''; arriving = Math.max(1, arriving); later(); return false; }
        lastError = e.message || String(e); console.warn('iCloud sync:', e); return false;
      }
      finally { running = null; progress = null; binStamp = 0; render(); }
    })();
    render();
    return running.p;
  }
  // things still on their way: look again shortly (Apple also says when something has changed)
  function later() { clearTimeout(againT); if (!arriving) return; againT = setTimeout(() => { if (on() && !document.hidden) sync({ quiet: true }); }, T.again); }
  async function syncOnce(opts) {
    await loadSt(); await account();
    progress = { phase: 'list' }; renderSoon();
    const changedNow = new Set(dirty); dirty.clear();
    try {
      const rows = await listing(), all = sorted(rows);
      const lay = all.notes[LAYOUT_FILE];
      if (lay) {
        const got = here_(lay) ? await getFile(LAYOUT_FILE) : null;
        if (!got) { N.fetch([LAYOUT_FILE]); throw new Waiting('Waiting for iCloud'); }
        let j = {}; try { j = JSON.parse(asText(got.bytes)); } catch {}
        if ((j.layout || 0) > LAYOUT) { st.needsUpdate = true; throw new Error('Your books in iCloud were set up by a newer version of Unwip. Update this one to keep syncing.'); }
        st.needsUpdate = false;
      }
      await syncFiles(all, changedNow); firstRound = false;
      if (!lay) await putFile(LAYOUT_FILE, asBytes(JSON.stringify({ layout: LAYOUT, note: 'Written by Unwip. Tells older versions of Unwip to update before syncing.', by: window.UNWIP_VERSION || '' })), '');
      await sendNotes();
    } catch (e) { for (const k of changedNow) dirty.add(k); st.pending = true; try { await persist(); } catch {} throw e; }
  }
  async function syncFiles(all, changedNow) {
    const wants = new Set(), waits = new Set();
    for (const rel of await readNotes(all.notes)) { wants.add(rel); waits.add(rel); }
    // the same file under another name, and nothing under its own: it gets its own name back
    for (const [k, list] of Object.entries(all.twins)) if (!all.files[k]) { const t = list[0]; if (tracked(t.base)) { try { await within(N.move(t.rel, t.base), 60000, 'moving'); running && (running.again = true); } catch (e) { console.warn('iCloud twin', e); } waits.add(t.rel); } }
    // an emptied Unwip folder, while this device has synced books with it that no device says it deleted
    const synced = Object.keys(st.records).filter(k => PROJECT.test(k));
    if (synced.some(k => !bookGone(k.split('/')[0], st.records[k])) && !Object.keys(all.files).some(k => PROJECT.test(k))) throw new Error('Unwip’s folder in iCloud is empty. To be safe, nothing was changed on this device. If you emptied it on purpose, disconnect iCloud and connect again.');
    const remote = {}, orphan = bookless(all.files);
    for (const [k, v] of Object.entries(all.files)) if (tracked(v.rel) && !orphan(k)) remote[k] = v;
    // a whole book deleted on this device stays in iCloud (and on other devices); it just stops syncing here
    const hereList = (await FS.list('Unwip')).dirs, hereDirs = new Set(hereList.map(x => x.toLowerCase())), hereNow = new Set();
    for (const d of hereList) if (await FS.exists(LOCAL + d + '/project.json').catch(() => false)) hereNow.add(d.toLowerCase());
    if ((st.removedHere || []).some(n => hereNow.has(n.toLowerCase()))) { st.removedHere = st.removedHere.filter(n => !hereNow.has(n.toLowerCase())); await persist(); }
    for (const k of Object.keys(st.records)) {
      const m = /^([^/]+)\/project\.json$/.exec(k);
      if (m && !hereDirs.has(m[1])) {
        const name = (remote[k] && remote[k].rel.split('/')[0]) || m[1];
        st.removedHere = [...new Set([...(st.removedHere || []), name])];
        for (const r of Object.keys(st.records)) if (r.startsWith(m[1] + '/')) delete st.records[r];
        for (const r of Object.keys(remote)) if (r.startsWith(m[1] + '/')) delete remote[r];
      }
    }
    const local = {};
    for (const p of await FS.keys(LOCAL)) { const rel = p.slice(LOCAL.length); if (tracked(rel)) local[rel.toLowerCase()] = { rel }; }
    if (firstRound) { const wait = new Set((st.waiting || []).map(x => String(x).toLowerCase())); if (wait.size) for (const k of Object.keys(local)) if (wait.has(k.split('/')[0])) changedNow.add(k); }
    // practice: its list missing on either side is never read as "delete it all" (as serversync.js)
    if (st.records['_play/play.json'] && (!remote['_play/play.json'] || !local['_play/play.json'])) for (const k of Object.keys(st.records)) if (k.startsWith('_play/')) delete st.records[k];
    await binDeletedElsewhere(remote, local);
    // what Apple has said about each file: uploaded or not, and whether a deletion note is about an older file
    const now = Date.now();
    for (const [k, rec] of Object.entries(st.records)) {
      const R = remote[k]; if (!R) continue;
      delete rec.missAt;
      if (here_(R) && R.hash === rec.hash && R.up && !R.aside) rec.up = true;
      if (newestNote(k) > (rec.past || 0)) { if (!rec.noteAt) rec.noteAt = now; else if (now - rec.noteAt > T.settled) { rec.past = newestNote(k); delete rec.noteAt; } } else delete rec.noteAt;
    }
    // half-arrived books: their file list and new files wait until every chapter it names is on this device
    const held = {}, putBack = new Set();
    for (const k of Object.keys(remote).filter(k => PROJECT.test(k))) {
      const book = k.split('/')[0], R = remote[k], rec = st.records[k];
      if (rec && here_(R) && R.hash === rec.hash) { delete st.held[book]; continue; }
      let missing = -1;
      if (here_(R)) {
        const got = await getFile(R.rel); if (got) { missing = 0;
          // a chapter gone from their list, with its words still in iCloud and no note: the note may be on its way. If
          // none comes, the chapter stays in the list
          const lost = local[k] && rec && !R.aside ? dropped(book, rec, asText(got.bytes), remote) : [];
          if (lost.length) { const h = st.held[book] || {}; if (now - (h.lostAt || now) < T.missing) { st.held[book] = { ...h, n: h.n || 0, at: h.at || now, lostAt: h.lostAt || now }; held[book] = lost.length; waits.add(R.rel); continue; } putBack.add(k); }
          for (const id of chaptersOf(asText(got.bytes))) { const d = `${book}/docs/${id.toLowerCase()}.html`; if (!local[d] && !here_(remote[d])) { missing++; if (remote[d]) wants.add(remote[d].rel); } } }
      }
      if (!missing) { delete st.held[book]; continue; }
      const h = st.held[book];
      if (!h || h.n !== missing || navigator.onLine === false) st.held[book] = { ...(h && h.lostAt ? { lostAt: h.lostAt } : {}), n: missing, at: now };
      // nothing more has come for a long time: carry on with what's here rather than hide the book for good
      if (missing > 0 && now - st.held[book].at > T.hold) continue;
      held[book] = missing; waits.add(R.rel);
      for (const [rk, rv] of Object.entries(remote)) if (rk.startsWith(book + '/') && !here_(rv)) wants.add(rv.rel);
    }
    const isBook = k => PROJECT.test(k) || k === '_play/play.json';
    const keys = [...new Set([...Object.keys(remote), ...Object.keys(local), ...Object.keys(st.records)])].sort((a, b) => (/\/docs\//.test(b) ? 1 : 0) - (/\/docs\//.test(a) ? 1 : 0));
    const idle = k => { const rec = st.records[k], R = remote[k]; return !!(local[k] && here_(R) && rec && rec.hash && !changedNow.has(k) && rec.hash === R.hash && !R.aside && !all.twins[k]); };
    const todo = keys.filter(k => !idle(k) && !dropping.has(k.split('/')[0])).length; let done = 0;
    progress = { phase: 'files', done, todo }; renderSoon();
    const touched = new Set(), last = [];
    const tellNow = () => { if (touched.size) { tell(touched); touched.clear(); } };
    // end: this device's own changed file lists go up after everything else, so another device is less likely to see a
    // book that names chapters still on their way
    const one = async (k, end) => {
      if (dropping.has(k.split('/')[0])) return;
      const R = remote[k], L = local[k], rec = st.records[k];
      if (idle(k)) return;
      if (!end) { progress.done = Math.min(todo, ++done); renderSoon(); if (done % 40 === 0) { await persist(); tellNow(); } }
      if (R && !here_(R)) { wants.add(R.rel); waits.add(R.rel); return; }   // not here yet, or a newer one is coming
      if (R && PROJECT.test(k) && L && !(rec && rec.hash === R.hash && !R.aside)) await openSaved(k.split('/')[0]);
      const twins = all.twins[k] || [];
      const mayTake = !(k.split('/')[0] in held);
      if (R && (R.aside || twins.length)) { if (mayTake) { if (!await settleOne(k, R, L, twins, touched)) waits.add(R.rel); } else waits.add(R.rel); return; }
      let lb = null, lh = null;
      if (L) { lb = asBytes(await FS.read(LOCAL + L.rel)); if (lb == null) return; lh = await sha(lb); }
      const send = async expect => { if (isBook(k) && !end) { last.push(k); return; } if (await push(k, L.rel, lb, lh, expect) === 'waiting') waits.add(L.rel); };
      if (R && L) {
        if (rec && rec.hash === R.hash) { if (lh !== rec.hash) await send(R.hash); return; }   // only this device changed it
        if (R.hash === lh) { st.records[k] = record(k, lh, { up: !!R.up, bytes: lb }); return; }   // the same on both
        if (!mayTake) return;
        const got = await getFile(R.rel); if (!got) { wants.add(R.rel); waits.add(R.rel); return; }
        // sent from here but never seen uploaded: whoever wrote the other one may not have had it, so it's kept
        const unsent = !!(rec && rec.mine && !rec.up && rec.hash === lh);
        await pull(k, { ...R, hash: got.hash }, got.bytes, touched, !rec || rec.hash !== lh || unsent || putBack.has(k) ? lb : null, unsent || putBack.has(k));
      } else if (R && !L) {
        if (rec && rec.hash === R.hash && await playGone(R.rel)) {   // deleted here: into _Deleted in iCloud, and a note
          st.toBin = [...new Set([...st.toBin, R.rel])]; await persist();
          await binFile(R.rel); noteGone(R.rel, rec.hash); st.toBin = st.toBin.filter(x => x !== R.rel); delete st.records[k]; await persist();
        } else if (mayTake) { const got = await getFile(R.rel); if (!got) { wants.add(R.rel); waits.add(R.rel); return; } await pull(k, { ...R, hash: got.hash }, got.bytes, touched, null); }
      } else if (L && !R) {
        if (!rec) { await send(''); return; }
        if (fileGone(k, rec)) {
          if (rec.hash === lh && await playGone(L.rel)) { await rawRemove(LOCAL + L.rel); delete st.records[k]; touched.add(L.rel); }   // deleted on another device
          else await send('');   // deleted there, but changed here since: it stays, and goes back up
          return;
        }
        // missing, and no device says it deleted it: wait for it, then send it up again
        if (!rec.missAt) rec.missAt = now;
        if (now - rec.missAt >= T.missing) await send(''); else waits.add(L.rel);
      } else {
        // moved into _Deleted, and Unwip closed before the note was written: it's written now
        if (st.toBin.some(r => r.toLowerCase() === k)) { noteGone(st.toBin.find(r => r.toLowerCase() === k), rec.hash); st.toBin = st.toBin.filter(r => r.toLowerCase() !== k); }
        else if (rec && !fileGone(k, rec)) noteGone(k, rec.hash);   // deleted here while it was missing there
        delete st.records[k];
      }
    };
    try {
      for (const k of keys.filter(isBook)) await one(k);
      tellNow();
      const rest = keys.filter(k => !isBook(k)); let next = 0;
      const worker = async () => { while (next < rest.length) await one(rest[next++]); };
      await Promise.all([worker(), worker(), worker(), worker()]);
      for (const k of last) await one(k, true);
    } catch (e) { tellNow(); await persist().catch(() => {}); throw e; }
    if (wants.size) { try { await N.fetch([...wants]); } catch {} }
    arriving = waits.size; sending = Object.values(st.records).filter(r => r.mine && !r.up).length;
    st.last = Date.now(); progress = null; if (!arriving) { news = false; newsBooks = new Set(); }
    if (!dirty.size && !arriving) { st.pending = false; st.waiting = []; } else st.waiting = [...new Set([...[...dirty].map(r => r.split('/')[0]), ...(arriving ? st.waiting || [] : [])])];
    bookMarks(); later();
    await persist();
    tellNow();
  }
  const record = (k, hash, o) => ({ hash, up: !!o.up, mine: !!o.mine, past: newestNote(k), ...(st.records[k] && st.records[k].hash === hash && st.records[k].sameAt ? { sameAt: st.records[k].sameAt } : {}), ...(o.prev ? { prev: o.prev } : {}), ...(o.bytes ? shapeOf(k, o.bytes) : {}) });
  const chaptersOf = json => { const out = []; try { const w = l => (l || []).forEach(n => { if (n.type === 'doc' && n.words > 0 && !n.map) out.push(String(n.id)); w(n.children); }); w(JSON.parse(json).binder); } catch {} return out; };
  async function push(k, rel, bytes, hash, expect) {
    const old = st.records[k], res = await putFile(rel, bytes, expect);
    if (res.waiting) return 'waiting';
    if (res.changed) { running && (running.again = true); dirty.add(k); return 'changed'; }   // something newer has arrived: the next round deals with it
    // what this was before, for joining versions later. While the last one sent hasn't been uploaded, no other device
    // has it, so what counts as "before" is still the one before that
    const prev = !old ? null : old.mine && !old.up && old.prev ? old.prev : { hash: old.hash, shape: old.shape, extra: old.extra };
    st.records[k] = record(k, hash, { mine: true, prev, bytes });
    backAgain(k);
  }
  const binderShape = json => { try { const p = JSON.parse(json); const walk = l => (l || []).map(n => [n.id, n.type, n.title || '', n.synopsis || '', n.status || '', n.label ? n.label.n : '', n.icon || '', n.noBook ? 1 : 0, n.type === 'folder' ? walk(n.children) : 0]); return JSON.stringify([p.title, walk(p.binder)]); } catch { return null; } };
  const sheetsOf = p => { const out = []; const walk = l => (l || []).forEach(n => { if (n.csheet) out.push([n.id, n.csheet]); if (n.children) walk(n.children); }); walk(p.binder); return out.length ? out : null; };
  // plot threads and points of view (the Outline), 28 Dec: null when a book has none, so nothing changes for it
  const threadsOf = p => { const out = []; const walk = l => (l || []).forEach(n => { const plot = Object.entries(n.plot || {}).filter(e => String(e[1] || '').trim()).sort((x, y) => x[0] < y[0] ? -1 : 1), pov = String(n.pov || '').trim(); if (plot.length || pov) out.push([n.id, pov, plot]); if (n.children) walk(n.children); }); walk(p.binder); const names = Array.isArray(p.plots) && p.plots.length ? p.plots : null; return out.length || names ? [names, out] : null; };
  const extrasOf = json => { try { const p = JSON.parse(json); const t = p.timeline || {}; return JSON.stringify([t.events || null, t.calendar || null, (p.continuity && p.continuity.facts) || null, p.links || null, sheetsOf(p), p.bible || null, ...(threadsOf(p) ? [threadsOf(p)] : [])]); } catch { return null; } };
  const shapeOf = (k, bytes) => { if (!/^[^/]+\/project\.json$/.test(k)) return {}; const t = new TextDecoder().decode(bytes); return { shape: binderShape(t), extra: extrasOf(t) }; };
  // practice (playsync.js): may this piece's file go from the other side, and joining what comes in
  const PS = () => window.UnwipPlaySync, playGone = async rel => !PS() || !PS().isPlay(rel) || PS().deleted(rel);
  const isSettings = rel => /^_settings\/shared\.json$/i.test(rel);
  const sendBack = k => { dirty.add(k); running && (running.again = true); };
  function mergeSettings(texts) {   // the newest change of each setting wins
    const P = t => { try { const j = JSON.parse(t); return j && j.keys ? j : { keys: {} }; } catch { return { keys: {} }; } }, out = { v: 1, keys: {} };
    for (const t of texts) for (const [key, e] of Object.entries(P(t).keys)) if (!out.keys[key] || (e.at || 0) > (out.keys[key].at || 0)) out.keys[key] = e;
    return JSON.stringify(out);
  }
  // a chapter's list of snapshots, added to on two devices: both lists, by time. One only this device lists stays only
  // if its words are still here, so a snapshot deleted on purpose doesn't come back as an empty line
  const isSnaps = rel => /^[^/]+\/snapshots\/[\w-]+\/snapshots\.json$/.test(rel);
  async function mergeSnaps(rel, theirs, mine, aside = []) {
    const L = t => { try { const j = JSON.parse(asText(t)); return Array.isArray(j) ? j : []; } catch { return []; } }, out = L(theirs), have = new Set(out.map(x => x.ts));
    for (const m of mine) for (const x of L(m)) if (!have.has(x.ts) && await FS.exists(`${LOCAL}${rel.replace(/snapshots\.json$/, '')}${x.ts}.html`)) { have.add(x.ts); out.push(x); }
    for (const v of aside) for (const x of L(v)) if (!have.has(x.ts)) { have.add(x.ts); out.push(x); }   // another device's: its words may still be on their way
    return JSON.stringify(out.sort((a, b) => a.ts - b.ts));
  }
  const takePlay = (k, rel, bytes) => PS().take(rel, asText(bytes), { read: FS.read, write: rawWrite, send: async (p, t) => { await prevWrite(p, t); sendBack(p.slice(LOCAL.length).toLowerCase()); }, unchanged: async t => { const rec = st.records[k]; return !!rec && await sha(asBytes(t)) === rec.hash; } }, DEVICE);
  // The book's list, joined. mergeBook tells "added here" from "deleted there" by what the list was before, but in iCloud
  // two devices can both have moved on several times since they last agreed, so "before" may be too late (icstress.py,
  // 28 Dec: a chapter the other device had never heard of looked deleted). So an entry missing from their list only
  // counts as deleted if a device's note says its chapter was; otherwise it's put back.
  const idsOf = json => { const out = new Set(); try { const w = l => (l || []).forEach(n => { out.add(String(n.id)); w(n.children); }); w(JSON.parse(json).binder); } catch {} return out; };
  // The same the other way round, for a version put aside: what it lacks may simply be newer than it (28 Dec too). For
  // this device's own list, a chapter it lacks was deleted here if its file has gone from here as well.
  // apart: the two were changed without either knowing about the other. When they weren't, mergeBook is right as it is
  function joinBook(book, base, here, theirs, apart, own) {
    if (apart && base && base.shape) {
      const a = idsOf(asText(here)), b = idsOf(asText(theirs)), file = id => `${book}/docs/${id.toLowerCase()}.html`;
      const left = l => (l || []).filter(n => { const id = String(n[0]); return noted.files[file(id)] || (b.has(id) && (a.has(id) || (own && !own.has(file(id))))); }).map(n => Array.isArray(n[8]) ? [...n.slice(0, 8), left(n[8])] : n);
      try { const [t, l] = JSON.parse(base.shape); base = { ...base, shape: JSON.stringify([t, left(l)]) }; } catch {}
    }
    return mergeBook(base, here, theirs);
  }
  const ownFiles = async book => new Set((await FS.keys(`${LOCAL}`)).map(p => p.slice(LOCAL.length).toLowerCase()).filter(k => k.startsWith(book + '/docs/')));
  // entries both sides had last time that their list hasn't got now, though the chapter's words are still in iCloud and
  // nobody says they deleted it (one just added here is simply news to them)
  function dropped(book, rec, theirs, remote) {
    const have = idsOf(theirs), was = []; try { const w = l => (l || []).forEach(n => { was.push(String(n[0])); if (Array.isArray(n[8])) w(n[8]); }); w(JSON.parse(rec.shape)[1]); } catch {}
    return was.filter(id => { const k = `${book}/docs/${id.toLowerCase()}.html`; return !have.has(id) && remote[k] && !noted.files[k]; });
  }
  // The open book: a small change to its list still waiting to be saved would go over the joined list a moment later (the
  // app then keeps the other as a copy to compare). So it's saved before the two are joined, and told straight after.
  const openSaved = async book => { try { const u = U(); if (u && u.S.slug && u.S.slug.toLowerCase() === book && (u.S.metaTimer || u.S.metaWaiting)) await u.saveMetaNow(); } catch {} };
  const tellBook = (rel, touched) => { touched.delete(rel); tell(new Set([rel])); };
  const baseOf = rec => rec && rec.mine && !rec.up && rec.prev ? rec.prev : rec;
  async function pull(k, R, b, touched, mine, apart) {
    const localRel = R.rel, rec = st.records[k];
    if (isSettings(localRel) && (mine || dirty.has(k))) {
      const now = await FS.read(LOCAL + localRel), here = now != null ? asText(now) : mine ? asText(mine) : '{}';
      await prevWrite(LOCAL + localRel, mergeSettings([asText(b), here]));
      st.records[k] = record(k, R.hash, { up: R.up }); sendBack(k); touched.add(localRel); return;
    }
    if (mine && isSnaps(localRel)) {
      const now = await FS.read(LOCAL + localRel), text = await mergeSnaps(localRel, b, [now != null ? now : mine]);
      await rawWrite(LOCAL + localRel, text); st.records[k] = record(k, R.hash, { up: R.up }); touched.add(localRel);
      if (await sha(asBytes(text)) !== R.hash) sendBack(k);
      return;
    }
    if (mine && PROJECT.test(localRel)) {
      const now = await FS.read(LOCAL + localRel), here = now != null ? asBytes(now) : mine;
      const mg = joinBook(k.split('/')[0], baseOf(rec), here, b, apart, apart && await ownFiles(k.split('/')[0]));
      if (mg) {
        if (mg.clash) await keepMine(localRel, here, b);   // something else changed both sides: Compare as before
        await rawWrite(LOCAL + localRel, mg.text); tellBook(localRel, touched);
        st.records[k] = record(k, R.hash, { up: R.up, bytes: b }); sendBack(k); return;
      }
    }
    if (PS() && PS().isPlay(localRel)) {
      const again = await takePlay(k, localRel, b);
      st.records[k] = record(k, R.hash, { up: R.up }); touched.add(localRel);
      if (again) sendBack(k);
      return;
    }
    if (mine) await keepMine(localRel, mine, b);
    { const dm = /^([^/]+)\/docs\/([\w-]+)\.html$/.exec(localRel);
      if (dm && F.__keepLonger) { try { const here = await FS.read(LOCAL + localRel); const h = here == null ? null : asText(here); if (h != null && F.__shrinks(h, asText(b))) await F.__keepLonger(dm[1], dm[2], h, 'Kept before a shorter copy came in from iCloud'); } catch {} } }
    if (dirty.has(k)) { const now = await FS.read(LOCAL + localRel); if (now != null && (!mine || await sha(asBytes(now)) !== await sha(mine))) await keepMine(localRel, asBytes(now), b); }
    await rawWrite(LOCAL + localRel, isText(localRel) ? asText(b) : b);
    st.records[k] = record(k, R.hash, { up: R.up, bytes: b });
    if (PROJECT.test(localRel)) tellBook(localRel, touched); else touched.add(localRel);
  }
  // Versions iCloud put aside (two devices changed one file). Every one is read and kept before any is settled. false:
  // one of them hasn't arrived, or something changed meanwhile, so they stay put aside until next time.
  async function settleOne(k, R, L, twins, touched) {
    const versions = [];
    if (R.aside) versions.push(...((await within(N.aside(R.rel), 120000, 'fetching')) || []));
    for (const t of twins) { if (!here_(t)) { N.fetch([t.rel]); return false; } const got = await getFile(t.rel); if (!got) return false; versions.push({ ...got, by: '', twin: t.rel }); }
    const cur = await getFile(R.rel); if (!cur) return false;
    const rec = st.records[k], rel = R.rel;
    let lb = L ? asBytes(await FS.read(LOCAL + L.rel)) : null; const lh = lb ? await sha(lb) : null;
    // the ones with words nobody has seen: not what's current, not what's here (kept below), not what came before either
    const known = new Set([cur.hash, lh, lb && rec ? rec.hash : null, rec && rec.mine && rec.prev && cur.hash === rec.hash ? rec.prev.hash : null]);
    const news_ = []; for (const v of versions) if (!known.has(v.hash)) { known.add(v.hash); news_.push(v); }
    const hereChanged = !!lb && lh !== cur.hash && (!rec || lh !== rec.hash || versions.some(v => v.hash === lh) || (rec.mine && !rec.up));
    const settled = async () => {
      // One put aside that's the same as what's here most likely means the one that won hasn't reached this device yet
      // (icstress.py, 28 Dec: settling it then left those words nowhere in iCloud). It stays put aside, and this
      // device's words count as not safely sent, so they're kept when the other one comes. If it's still so an hour
      // later, it really is the same
      const rec = st.records[k], twinned = versions.some(v => !v.twin && v.hash === cur.hash);
      if (twinned && !rec.sameAt) rec.sameAt = Date.now();
      const wait = twinned && Date.now() - rec.sameAt < T.settled;
      if (wait) { rec.mine = true; rec.up = false; await persist(); }
      const hashes = [...new Set(versions.filter(v => !v.twin && !(wait && v.hash === cur.hash)).map(v => v.hash))];
      if (hashes.length) await within(N.settle(rel, hashes), 60000, 'settling');
      for (const v of versions) if (v.twin) await binFile(v.twin);
    };
    if (PROJECT.test(rel)) {
      const lost = !!rec && versions.some(v => v.hash === rec.hash), base = rec && rec.mine && rec.prev && (cur.hash === rec.hash || lost) ? rec.prev : baseOf(rec);
      let out = cur.bytes; const add = [...(hereChanged ? [{ bytes: lb, own: true }] : []), ...news_];
      for (const v of add) {
        const mg = joinBook(k.split('/')[0], base, v.bytes, out, true, v.own && await ownFiles(k.split('/')[0]));
        if (!mg || mg.clash) await keepMine(rel, v.bytes, out, v.by, true);
        if (mg) out = asBytes(mg.text);
      }
      const nh = await sha(out);
      if (!await stillSame(L, lh)) return false;   // typed into meanwhile: next time
      if (nh !== lh) { await rawWrite(LOCAL + rel, asText(out)); tellBook(rel, touched); }
      st.records[k] = record(k, cur.hash, { up: R.up, mine: rec && rec.hash === cur.hash && rec.mine, prev: base && { hash: base.hash, shape: base.shape, extra: base.extra }, bytes: cur.bytes });
      await persist();
      if (nh !== cur.hash) { const res = await putFile(rel, out, cur.hash); if (!res.hash) { sendBack(k); return false; } st.records[k] = record(k, res.hash, { mine: true, prev: { hash: cur.hash, ...shapeOf(k, cur.bytes) }, bytes: out }); await persist(); }
      await settled(); return true;
    }
    if (isSettings(rel)) {
      const text = mergeSettings([asText(cur.bytes), ...(lb ? [asText(lb)] : []), ...versions.map(v => asText(v.bytes))]);
      await prevWrite(LOCAL + rel, text); touched.add(rel); st.records[k] = record(k, cur.hash, { up: R.up }); sendBack(k); await persist(); await settled(); return true;
    }
    if (isSnaps(rel)) {
      const text = await mergeSnaps(rel, cur.bytes, lb ? [lb] : [], versions.map(v => v.bytes)), nh = await sha(asBytes(text));
      if (!await stillSame(L, lh)) return false;
      if (nh !== lh) { await rawWrite(LOCAL + rel, text); touched.add(rel); }
      st.records[k] = record(k, cur.hash, { up: R.up }); await persist();
      if (nh !== cur.hash) { const res = await putFile(rel, asBytes(text), cur.hash); if (!res.hash) { sendBack(k); return false; } st.records[k] = record(k, res.hash, { mine: true, prev: { hash: cur.hash } }); await persist(); }
      await settled(); return true;
    }
    if (PS() && PS().isPlay(rel)) {
      for (const v of [cur, ...news_]) if (await takePlay(k, rel, v.bytes)) sendBack(k);
      st.records[k] = record(k, cur.hash, { up: R.up }); touched.add(rel); await persist(); await settled(); return true;
    }
    for (const v of news_) await keepMine(rel, v.bytes, cur.bytes, v.by);
    if (lh !== cur.hash) await pull(k, { ...R, hash: cur.hash }, cur.bytes, touched, hereChanged ? lb : null);
    else st.records[k] = record(k, cur.hash, { up: R.up, mine: rec && rec.hash === cur.hash && rec.mine, bytes: cur.bytes });
    if (news_.length) touched.add(rel);
    await persist(); await settled(); return true;
  }
  const stillSame = async (L, lh) => { if (!L) return true; const b = await FS.read(LOCAL + L.rel); return b == null ? lh == null : await sha(asBytes(b)) === lh; };
  // Merging a book file changed on both sides: copied from serversync.js, where it's explained
  function mergeBook(rec, hereBytes, theirBytes) {
    try {
      if (!rec || !rec.shape) return null;
      const ht = new TextDecoder().decode(hereBytes), tt = new TextDecoder().decode(theirBytes);
      const here = JSON.parse(ht), theirs = JSON.parse(tt);
      if (!Array.isArray(here.binder) || !Array.isArray(theirs.binder)) return null;
      const ids = l => { const out = new Set(); const w = ns => (ns || []).forEach(n => { out.add(n.id); w(n.children); }); w(l); return out; };
      const was = new Set(); const wk = l => (l || []).forEach(n => { was.add(n[0]); if (Array.isArray(n[8])) wk(n[8]); }); wk(JSON.parse(rec.shape)[1]);   // the entries at the last sync
      const theirsQuiet = binderShape(tt) === rec.shape && extrasOf(tt) === rec.extra;
      let out, added = 0;
      if (theirsQuiet) out = here;
      else {
        out = JSON.parse(tt); const have = ids(out.binder);
        const find = (ns, id) => { for (const n of ns || []) { if (n.id === id) return n; const f = find(n.children, id); if (f) return f; } return null; };
        const strip = n => { n.children = (n.children || []).filter(c => !have.has(c.id)).map(strip); return n; };   // its contents that the other side already has stay where they are
        const graft = (list, parentId) => list.forEach((n, i) => {
          if (n.id && !have.has(n.id) && !was.has(n.id)) {
            const copy = strip(JSON.parse(JSON.stringify(n))); if (!n.children) delete copy.children;
            const par = parentId ? find(out.binder, parentId) : null;
            let into, at;
            if (!parentId || par) {   // its folder (or the top level) is still there: after the same entry, or first if it was first
              into = par ? (par.children = par.children || []) : out.binder;
              const prev = i > 0 ? into.findIndex(x => x.id === list[i - 1].id) : -1;
              at = i === 0 ? 0 : prev >= 0 ? prev + 1 : into.length;
            } else {   // its folder went on the other device: the end of the manuscript, so it's never out of sight
              const ms = out.binder.find(r => r.kind === 'manuscript') || out.binder[0];
              into = ms ? (ms.children = ms.children || []) : out.binder; at = into.length;
            }
            into.splice(at, 0, copy);
            ids([copy]).forEach(x => have.add(x)); added++;
          } else if (n.children) graft(n.children, n.id);
        });
        graft(here.binder, null);
      }
      // writing stats from both devices
      const hs = here.stats || {}, ts = theirs.stats || {};
      if (hs.days || ts.days) { out.stats = out.stats || {}; const days = { ...(ts.days || {}) }; for (const [d, v] of Object.entries(hs.days || {})) days[d] = Math.max(days[d] || 0, v || 0); out.stats.days = days; }
      if (hs.sprints || ts.sprints) { const seen = new Set(), all = []; for (const s of [...(ts.sprints || []), ...(hs.sprints || [])]) { const j = JSON.stringify(s); if (!seen.has(j)) { seen.add(j); all.push(s); } } out.stats = out.stats || {}; out.stats.sprints = all; }
      // did this device change more than adding entries?
      let clash = false;
      if (!theirsQuiet) {
        const mineOnly = JSON.parse(ht); const drop = ns => (ns || []).filter(n => was.has(n.id)).map(n => { if (n.children) n.children = drop(n.children); return n; });
        mineOnly.binder = drop(mineOnly.binder);
        clash = binderShape(JSON.stringify(mineOnly)) !== rec.shape || extrasOf(ht) !== rec.extra;
      }
      return { text: JSON.stringify(out), clash, added };
    } catch { return null; }
  }
  // by: the device it came from, when it's another device's version and not this one's
  async function keepMine(rel, bytes, theirs, by, apart) {
    const who = String(by == null ? DEVICE : by || 'another device').replace(/[()/\\:]/g, '').trim() || 'another device';
    const bm = /^_build\/items\/([\w-]+)\.json$/i.exec(rel);
    if (bm) {
      try {
        const mine = JSON.parse(asText(bytes)), other = theirs ? JSON.parse(asText(theirs)) : null;
        if (other && JSON.stringify({ ...mine, updated: 0, thumb: '' }) === JSON.stringify({ ...other, updated: 0, thumb: '' })) return;
        const id = 'c' + (await sha(bytes)).slice(0, 14);   // the same piece kept by two devices gets the same name, so it's kept once
        if (await FS.exists(`${LOCAL}_Build/items/${id}.json`)) return;
        mine.id = id; mine.title = `${mine.title || 'Untitled'} (${who}’s version)`;
        await prevWrite(`${LOCAL}_Build/items/${id}.json`, JSON.stringify(mine)); sendBack(`_build/items/${id}.json`);
        try { U().toast(`“${ec(mine.title)}”: it was changed on two devices, so both versions are kept in Build.`, 'warn', 9000); } catch {}
      } catch {
        await rawWrite(`${LOCAL}_Deleted/unreadable-${Date.now()}-${bm[1]}.json`, bytes);   // can't be read as a piece: kept as it is
      }
      return;
    }
    if (PROJECT.test(rel) && theirs) {
      const a = binderShape(asText(bytes)), b = binderShape(asText(theirs)), rec = st.records[rel.toLowerCase()];
      const xa = extrasOf(asText(bytes)), xb = extrasOf(asText(theirs));
      const extrasClash = xa !== xb && !(rec && rec.extra && xa === rec.extra);
      if (apart ? xa === xb && a && a === b : !extrasClash && a && (a === b || (rec && rec.shape && a === rec.shape))) return;
    }
    const ts = Date.now(), day = new Date(ts).toLocaleDateString('en-CA');
    const m = /^(.*\/)?([^/]+?)(\.[^./]+)$/.exec(rel), stem = `${m[1] || ''}${m[2]} (`;
    // kept already (a sync cut off before iCloud was told)
    const h = await sha(bytes);
    for (const p of await FS.keys(LOCAL + stem)) if (CONFLICT.test(p) && await sha(asBytes(await FS.read(p))) === h) return;
    let name = `${stem}${who}'s conflicted copy ${day})${m[3]}`;
    if (await FS.exists(LOCAL + name)) name = name.replace(/\)(\.[^./]+)$/, ` ${newId()})$1`);
    await rawWrite(LOCAL + name, isText(rel) ? asText(bytes) : bytes);
    const d = /^([^/]+)\/(docs\/[\w-]+\.html|project\.json)$/.exec(rel);
    if (d) conflicts.push({ slug: d[1] });
  }
  const conflicts = [];
  function tell(touched) {
    let play = false;
    for (const rel of touched) {
      const b = /^_build\/items\/([\w-]+)\.json$/i.exec(rel); if (b) { emit('build', { id: b[1] }); continue; }
      if (/^_settings\/shared\.json$/i.test(rel)) { emit('prefs', {}); continue; }
      if (/^_play\//i.test(rel)) { play = true; continue; }
      const m = /^([^/]+)\/(project\.json|docs\/([\w-]+)\.html)$/.exec(rel); if (!m) continue;
      emit('external', { slug: m[1], file: m[2], id: m[3] || null });
    }
    if (play) emit('play', {});
    try { if (U() && !U().S.slug && !document.getElementById('library').classList.contains('hidden')) U().showLibrary(); } catch {}
    if (conflicts.length) { filedAt = Date.now(); const slugs = [...new Set(conflicts.map(c => c.slug))]; conflicts.length = 0; for (const slug of slugs) emit('external', { slug, file: 'conflict', id: null }); }
  }
  // what has changed in iCloud since the last sync (brings nothing in); true when the answer is fresh
  let lookP = null;
  function look() {
    if (lookP) return lookP;
    lookP = (async () => {
      if (!on() || running || !st.last) return false;
      try {
        await account();
        const all = sorted(await listing(3000)), orphan = bookless(all.files), before = [...newsBooks].join('|'), out = new Set();
        for (const [k, R] of Object.entries(all.files)) { if (!tracked(R.rel) || orphan(k)) continue; const rec = st.records[k]; if (!rec || !here_(R) || rec.hash !== R.hash || R.aside || all.twins[k]) out.add(k.split('/')[0]); else if (R.up) { rec.up = true; delete rec.sameAt; } }
        await readNotes(all.notes);
        for (const [k, rec] of Object.entries(st.records)) if (!all.files[k] && (fileGone(k, rec) || (PROJECT.test(k) && bookGone(k.split('/')[0], rec)))) out.add(k.split('/')[0]);
        newsBooks = out; news = out.size > 0; sending = Object.values(st.records).filter(r => r.mine && !r.up).length;
        if ([...out].join('|') !== before) bookMarks();
        await persist(); lastError = ''; render(); return true;
      } catch (e) { if (!(e instanceof Waiting)) { lastError = e.message || String(e); render(); } return false; }
    })().finally(() => { lookP = null; });
    return lookP;
  }
  async function check() { if (!on() || running || !st.last || (auto() && !sending)) return news; await look(); return news; }
  // a whole book deleted on another device, by that device's own note: this device's copy goes to Deleted books
  async function binDeletedElsewhere(remote, local) {
    const gone = [];
    for (const k of Object.keys(st.records)) {
      const m = /^([^/]+)\/project\.json$/.exec(k); if (!m || remote[k] || !local[k] || !bookGone(m[1], st.records[k])) continue;
      const slug = local[k].rel.split('/')[0], by = noted.books[m[1]].by;
      let wasOpen = false; try { if (U() && U().S.slug && U().S.slug.toLowerCase() === slug.toLowerCase()) { wasOpen = true; await U().leaveProject(); } } catch {}
      const title = ((await FS.json(`${LOCAL}${slug}/project.json`, {})) || {}).title || slug;
      const to = `${LOCAL}_Deleted/${Date.now()} ${slug}`;
      await FS.copyTree(`${LOCAL}${slug}`, to); await rawWrite(`${to}/.deleted.json`, JSON.stringify({ title, at: Date.now(), by: 'another device' }));
      await FS.removeTree(`${LOCAL}${slug}`);
      for (const r of Object.keys(st.records)) if (r.startsWith(m[1] + '/')) delete st.records[r];
      for (const r of Object.keys(local)) if (r.startsWith(m[1] + '/')) delete local[r];
      gone.push([title, by]);
      if (wasOpen) try { U().showLibrary(); } catch {}
    }
    if (gone.length) {
      await persist();
      try { if (!U().S.slug) U().showLibrary(); U().toast(`${gone.map(t => `“${ec(t[0])}”`).join(', ')} ${gone.length === 1 ? 'was' : 'were'} deleted on another device. ${gone.length === 1 ? 'It’s' : 'They’re'} in Deleted books here too, to bring back if you need.`, 'warn', 12000); } catch {}
    }
    return gone;
  }

  // ---------------------------------------------------------------- two devices on one book
  // One note per device, written only by that device: which book it has open, and any "may I have it" it's asking. iCloud
  // can take a while, so this is only ever a courtesy: nothing depends on it.
  const pPresence = F.presence, pOthers = F.othersOpen, pReq = F.requestTakeover, pCheck = F.checkTakeover;
  let openNote = { slug: '', take: '' }, openAt = 0, presQ = Promise.resolve();
  const sayOpen = () => { presQ = presQ.then(() => putFile(`${NOTES}open-${st.me}.json`, asBytes(JSON.stringify({ device: DEVICE, at: Date.now(), ...openNote })), null)).catch(() => {}); return presQ.then(() => true); };
  async function openNotes() {
    const out = [];
    try { for (const x of await listing(0)) { if (!/^_Notes\/open-[\w-]+\.json$/.test(x.rel) || x.rel === `${NOTES}open-${st.me}.json` || !here_(x)) continue; const got = await getFile(x.rel); if (got) try { out.push(JSON.parse(asText(got.bytes))); } catch {} } } catch {}
    return out.filter(j => j && Date.now() - j.at < 300000);
  }
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  F.presence = (slug, onNow) => {
    if (!on()) return pPresence(slug, onNow);
    if (onNow) { if (same(openNote.slug, slug) && Date.now() - openAt < 120000) return Promise.resolve(true); openNote.slug = slug; openAt = Date.now(); }
    else { if (!same(openNote.slug, slug)) return Promise.resolve(true); openNote.slug = ''; openAt = 0; }
    return sayOpen();
  };
  F.othersOpen = async slug => on() ? (await Promise.race([openNotes(), sleep(8000).then(() => [])])).filter(j => same(j.slug, slug)).map(j => ({ device: j.device, at: j.at })) : pOthers(slug);
  F.requestTakeover = async (slug, onNow) => { if (!on()) return pReq(slug, onNow); openNote.take = onNow ? slug : ''; return sayOpen(); };
  F.checkTakeover = async slug => { if (!on()) return pCheck(slug); const t = (await openNotes()).find(j => same(j.take, slug) && Date.now() - j.at < 180000); return t ? { by: t.device, at: t.at } : null; };

  // ---------------------------------------------------------------- where books go, and deleting them
  const pCreate = F.createProject, pDelete = F.deleteProject, pRestore = F.restoreDeleted, pList = F.listProjects, pPlaces = F.projectPlaces, pMove = F.moveProject, pChoices = F.deleteChoices;
  const onCloud = slug => on() && !st.localOnly.some(x => x.toLowerCase() === String(slug).toLowerCase());
  F.listProjects = async () => {
    const all = await pList(); if (!on()) return all;
    const waiting = new Set((st.waiting || []).map(x => x.toLowerCase()));
    return all.map(p => onCloud(p.slug)
      ? { ...p, place: 'iCloud', placeRank: 0, placePath: 'icloud', unsynced: waiting.has(String(p.slug).toLowerCase()) ? DEVICE : '', elsewhere: !auto() && (newsBooks.has('*') || newsBooks.has(String(p.slug).toLowerCase())) }
      : { ...p, place: `This ${DEVICE}`, placeRank: 3, placePath: 'local' });
  };
  F.projectPlaces = async () => on() ? [{ path: 'icloud', label: 'iCloud', note: 'also on your other devices', main: true }, { path: 'local', label: `This ${DEVICE} only`, note: 'not synced' }] : (pPlaces ? pPlaces() : []);
  F.createProject = async (title, template, place) => {
    const slug = await pCreate(title, template, place);
    if (on()) {
      st.removedHere = st.removedHere.filter(x => x.toLowerCase() !== String(slug).toLowerCase());
      if (place === 'local') st.localOnly = [...new Set([...st.localOnly, slug])];
      await persist();
    }
    return slug;
  };
  F.moveProject = async (slug, place) => {
    if (!on()) return pMove ? pMove(slug, place) : slug;
    const low = String(slug).toLowerCase();
    if (place === 'icloud') { st.localOnly = st.localOnly.filter(x => x.toLowerCase() !== low); st.removedHere = st.removedHere.filter(x => x.toLowerCase() !== low); await persist(); await sync(); return slug; }
    await sync().catch(() => {});
    st.localOnly = [...new Set([...st.localOnly, slug])];
    for (const k of Object.keys(st.records)) if (k.startsWith(low + '/')) delete st.records[k];
    await persist();
    const r = await moveBook(slug);
    if (r !== true) throw new Error('It’s kept on this device only now, but iCloud couldn’t be told (' + r + ').');
    return slug;
  };
  F.deleteChoices = async slug => onCloud(slug) ? { note: `It’s also in iCloud. Delete it on this ${DEVICE} only (it stays on your other devices), or everywhere (they keep it in their Deleted books).`, buttons: [`This ${DEVICE} only`, 'Everywhere'] } : (pChoices ? pChoices(slug) : null);
  F.deleteProject = async (slug, opts = {}) => {
    if (!on()) return pDelete(slug, opts);
    const synced = onCloud(slug), low = String(slug).toLowerCase();
    if (synced && opts.how === 1) { dropping.add(low); try { if (running) await running.p.catch(() => {}); } catch {} }
    else if (synced) {
      if (running && U()) U().toast('Sending this book’s latest changes to iCloud first, so your other devices keep it. It’s deleted here as soon as that’s done.');
      await sync().catch(() => {});
    }
    try { await pDelete(slug, opts); } finally { if (!(synced && opts.how === 1)) dropping.delete(low); }
    if (synced && opts.how === 1) {
      for (const k of Object.keys(st.records)) if (k.startsWith(low + '/')) delete st.records[k];
      await persist();
      const r = await moveBook(slug).catch(e => e.message);
      dropping.delete(low);
      if (r !== true) throw new Error('Deleted here, but iCloud couldn’t be told (' + r + '). Try again later from Deleted books.');
    }
    st.localOnly = st.localOnly.filter(x => x.toLowerCase() !== low); await persist();
    return true;
  };
  F.restoreDeleted = async id => {
    if (!on()) return pRestore(id);
    const name = String(id).replace(/^\d{12,}\s/, ''), here = (st.removedHere || []).find(x => x.toLowerCase() === name.toLowerCase());
    if (here) { st.removedHere = st.removedHere.filter(x => x !== here); await persist(); await F.purgeDeleted(id); await sync(); return here; }
    return pRestore(id);
  };

  // ---------------------------------------------------------------- connecting and disconnecting (both delete nothing)
  async function connect() {
    if (!Choice.canConnect('icloud')) return { ok: false, problem: 'other' };
    let s; try { s = await within(N.status(), 20000, 'opening'); } catch { s = null; }
    if (!s || !s.available || !s.who) return { ok: false, problem: 'off' };
    if (!Choice.canConnect('icloud')) return { ok: false, problem: 'other' };
    await loadSt();
    if (st.who !== s.who) st = fresh(s.who);   // the same account as before keeps what was synced
    st.other = false; await persist(); save({ who: s.who, at: Date.now() });
    changed(); render(); return { ok: true };
  }
  async function disconnect() { save(null); clearTimeout(againT); clearTimeout(soonT); if (running) await running.p.catch(() => {}); news = false; newsBooks = new Set(); lastError = ''; arriving = sending = 0; await loadSt(); st = fresh(''); await persist(); changed(); render(); }
  function changed() {
    try { document.documentElement.classList.toggle('sync-icloud', connected()); } catch {}
    try { U().emit('syncservice'); } catch {}
  }
  async function firstSync() {
    const u = U(); await loadSt();
    // a new device's list can be empty for a moment although there are books: give iCloud time to say so
    let rows = []; const until = Date.now() + T.first;
    do { rows = await listing().catch(() => []); if (rows.length) break; await sleep(Math.min(1000, T.again)); } while (Date.now() < until);
    const there = new Set(rows.map(x => x.rel.split('/')[0].toLowerCase()));
    const onlyHere = (await FS.list('Unwip')).dirs.filter(d => !d.startsWith('_') && !there.has(d.toLowerCase()));
    if (onlyHere.length && u) {
      const body = document.createElement('div');
      body.innerHTML = `<p>${onlyHere.length === 1 ? 'This book is' : 'These books are'} only on this ${ec(DEVICE)}:</p><ul class="dbx-list">${onlyHere.map(d => `<li><label class="check"><input type="checkbox" value="${ec(d)}" checked> ${ec(d)}</label></li>`).join('')}</ul>
        <p class="sy-note">Ticked ones go to iCloud, so your other devices get them too. Unticked ones stay on this ${ec(DEVICE)} only.</p>`;
      await u.modal({ title: 'Add these to iCloud?', body, buttons: [{ label: 'Continue', value: true, kind: 'primary' }] });
      st.localOnly = [...body.querySelectorAll('input:not(:checked)')].map(i => i.value);
      await persist();
    }
    const ok = await sync();
    if (u) u.toast(ok ? (arriving ? 'iCloud is connected. Some of your books are still arriving.' : 'iCloud is connected.') : lastError ? 'Connected, but the first sync hit a problem: ' + lastError : 'iCloud is connected. Waiting for it to answer.', lastError ? 'warn' : '', 9000);
    try { if (u && !u.S.slug) u.showLibrary(); } catch {}
    return ok;
  }

  // ---------------------------------------------------------------- what you see: a status pill on the main screen
  const ago = t => { if (!t) return 'not yet'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString(); };
  function statusText(short) {
    if (!on()) return { cls: 'off', text: 'Not connected' };
    if (st.other) return { cls: 'warn', text: short ? 'Check account' : 'This device is signed in to a different Apple Account' };
    if (st.needsUpdate && !running) return { cls: 'warn', text: short ? 'Update Unwip to sync' : 'Update Unwip to keep syncing' };
    if (running) return { cls: 'busy', text: progressText(short) };
    if (full) return { cls: 'warn', text: short ? 'iCloud is full' : 'iCloud is full. Your words are saved on this device, and go up once there’s room.' };
    if (lastError) return { cls: 'warn', text: short ? 'Couldn’t sync' : 'iCloud: couldn’t sync' };
    if (arriving) return { cls: 'pending', text: short ? 'Waiting…' : 'Waiting for iCloud' };
    if (!auto() && news) return { cls: 'news', text: short ? 'Changed elsewhere · Sync' : 'Changed on another device. Sync to bring it in.' };
    if (!auto() && st.pending) return { cls: 'pending', text: short ? 'Not synced · Sync' : 'Changes on this device aren’t in iCloud yet.' };
    if (sending) return { cls: 'pending', text: short ? 'Sending…' : 'Saved here, and on its way to iCloud' };
    if (!st.last) return { cls: 'pending', text: short ? 'Waiting…' : 'Waiting for iCloud' };
    return { cls: 'ok', text: `Synced ${ago(st.last)}` };
  }
  const CLOUD = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 9.2 4.4 4.4 0 0 0 7 18z"/></svg>';
  function render() {
    const head = document.querySelector('.lib-head-right');
    let pill = document.getElementById('ic-pill'), mini = document.getElementById('ic-mini');
    if (!on()) { if (pill) pill.remove(); if (mini) mini.remove(); return; }
    if (head && !pill) { pill = document.createElement('button'); pill.id = 'ic-pill'; pill.className = 'dbx-pill'; head.insertBefore(pill, head.firstChild); pill.onclick = pillClick; }
    const s = statusText(true);
    const mark = s.cls === 'news' ? '<b class="dbx-warn">⚠</b>' : s.cls === 'pending' ? '<i class="dbx-dot"></i>' : '';
    const pct = running && progress && progress.todo ? Math.round(100 * Math.min(1, (progress.done || 0) / progress.todo)) : -1;
    if (pill) { pill.className = 'dbx-pill ' + s.cls; pill.innerHTML = CLOUD + mark + `<span>${ec(s.text)}</span>` + (pct >= 0 ? `<i class="dbx-bar"><b style="width:${pct}%"></b></i>` : ''); pill.title = 'iCloud. Tap to sync now.'; }
    const tb = document.querySelector('#workspace .tb-left');
    if (tb && !mini) { mini = document.createElement('button'); mini.id = 'ic-mini'; mini.className = 'icon-btn dbx-mini'; tb.appendChild(mini); mini.onclick = pillClick; }
    if (mini) { mini.className = 'icon-btn dbx-mini ' + s.cls; mini.innerHTML = CLOUD + mark; mini.title = statusText().text + (running ? '' : ' Tap to sync.'); }
  }
  function pillClick() { if (on()) sync(); }

  // ---------------------------------------------------------------- opening a book: other devices' changes first
  const offlineWarned = new Set();
  window.addEventListener('online', () => offlineWarned.clear());
  async function waitFor(text, promise) {
    const u = U(), body = document.createElement('div');
    body.innerHTML = `<div class="sy-wait"><span class="sy-spin"></span><div><b>${ec(text)}</b><span>${ec(progressText(false))}</span></div></div>`;
    const tick = setInterval(() => { const sp = body.querySelector('.sy-wait span:last-child'); if (sp) sp.textContent = progressText(false); }, 400);
    let back = null;
    const asked = u.modal({ title: 'One moment', body, onOpen: b => { back = b; }, buttons: [{ label: 'Open without waiting', value: 'skip', kind: 'ghost' }] });
    const r = await Promise.race([promise.then(v => ({ v })), asked.then(v => ({ skip: v === 'skip' || v === null }))]);
    clearInterval(tick); if (back && back.isConnected) back.remove();
    return r;
  }
  const pGate = window.UnwipOpenGate;
  async function openGate(slug) {
    if (!on()) return pGate ? pGate(slug) : true;
    if (!onCloud(slug)) return true;
    const u = U(), key = String(slug).toLowerCase();
    const title = (((await FS.json(`${LOCAL}${slug}/project.json`, null)) || {}).title) || slug;
    if (running) { const r = await waitFor('Finishing the sync first…', running.p); if (r.skip) return true; }
    const online = navigator.onLine !== false;
    const fresh = online && (st.last ? await look() : false);
    const needs = !st.last || newsBooks.has('*') || newsBooks.has(key);
    if (online && (fresh || !st.last) && needs) {
      const r = await waitFor(`Bringing in changes to “${title}” from your other devices…`, sync());
      if (r.skip || r.v) return true;
      return !!(await u.modal({ title: 'Couldn’t sync first', body: `<p>“${ec(title)}” was changed on another device, and those changes couldn’t be brought in just now${lastError ? ` (${ec(lastError)})` : ''}.</p><p>If you write in it now, you may have two versions to choose between later.</p>`,
        buttons: [{ label: 'Cancel', value: false, kind: 'ghost' }, { label: 'Open anyway', value: true, kind: 'primary' }] }));
    }
    if (fresh) return true;
    if (offlineWarned.has(key)) return true;
    offlineWarned.add(key);
    return !!(await u.modal({ title: online ? 'Couldn’t check iCloud' : 'You’re offline', body: `<p>Unwip can’t reach iCloud right now, so if “${ec(title)}” was changed on another device, those changes aren’t on this ${ec(DEVICE)} yet.</p><p>You can still write. If the other device changed it too, you’ll get both versions to choose between when you’re back online.</p>`,
      buttons: [{ label: 'Cancel', value: false, kind: 'ghost' }, { label: 'Open anyway', value: true, kind: 'primary' }] }));
  }
  window.UnwipOpenGate = openGate;

  // ---------------------------------------------------------------- start up
  (async () => {
    await loadSt(); changed(); render();
    const wake = () => { if (!on()) return render(); if (auto() || arriving) sync({ quiet: true }); else check().then(render); };
    if (connected()) setTimeout(wake, 1500);
    setInterval(() => { if (!document.hidden) wake(); else render(); }, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
    window.addEventListener('online', wake);
    // Apple says something in iCloud has changed (this device's own saves too)
    let t = null; try { N.onChange(() => { if (!on()) return; clearTimeout(t); t = setTimeout(() => { if (running || document.hidden) return; if (auto() || arriving) look().then(ok => { if (ok && (news || arriving)) sync({ quiet: true }); }); else look(); }, 1500); }); } catch {}
    try {
      const u = U();
      u.on('leave', () => { if (on() && !auto() && st.pending) setTimeout(() => u.toastAction(`Some changes are only on this ${DEVICE} so far.`, 'Sync now', () => sync()), 400); render(); });
      u.on('project', async () => { render(); if (on() && !auto() && (news || await check())) u.toastAction('Another device has changed things since you last synced.', 'Sync now', () => sync(), 15000); });
      u.on('library', render);
    } catch {}
  })();

  const self = { label: 'iCloud', connected, connect, disconnect, sync, check, look, hold, render, firstSync, statusText, setAuto: async v => { st.auto = !!v; await persist(); render(); },
    pending: () => !!(st && st.pending), get state() { return st; }, get lastError() { return lastError; }, get progress() { return progress; }, get arriving() { return arriving; }, get sending() { return sending; } };
  return self;
})();
