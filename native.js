// Unwip - the App Store app's native bridge (docs/IOS-PLAN.md A5). Only in the iPhone/iPad app's bundle
// (tools/ios-build.py); never in the web version or the PC app. It fills in window.UnwipNative, which the rest of Unwip
// asks for when it's there and does without when it isn't:
//   authSession(url, scheme)  a sign-in (Dropbox, later the Unwip account) in Apple's own browser sheet; resolves with
//                             the unwip://… address it came back to, or null if it was closed (dropbox.js, dbximport.js)
//   fetch(url, init)          a request through the app's own connection, so a Nextcloud server doesn't have to allow
//                             browsers in (serversync.js)
//   save(blob, filename)      a file the app made (an export, a backup) goes to the share sheet: Save to Files, Mail…
//                             (web-api.js download)
//   keepCopy(slug, name, archive)  an extra copy of a book in the Files app, On My iPhone › Unwip (web-api.js backup)
//   store                     buying through Apple (ios/…/UnwipStore.swift): licence.js reads it for the unlock and the
//                             day the free trial began. buy, restore and price are only there once Apple has the item,
//                             so nothing offers a purchase that can't be made.
(function () {
  'use strict';
  const C = window.Capacitor;
  if (!C || typeof C.isNativePlatform !== 'function' || !C.isNativePlatform()) return;
  const P = C.Plugins || {};
  // Dropbox's reminder that Safari clears websites' data (and to use the Home Screen) isn't about this app, which keeps
  // its own data. Counted as just shown at every start, the way serversync.js does it, so dropbox.js stays locked.
  try { localStorage.setItem('unwip-safari-warned', String(Date.now())); } catch {}
  const b64 = bytes => { let s = ''; const u = new Uint8Array(bytes); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s || ''), c => c.charCodeAt(0));

  function authSession(url, scheme) {
    return new Promise(async resolve => {
      let done = false; const hs = [];
      const finish = v => { if (done) return; done = true; hs.forEach(h => { try { h.remove(); } catch {} }); resolve(v); };
      try {
        hs.push(await P.App.addListener('appUrlOpen', e => { if (String(e && e.url || '').startsWith(scheme + ':')) { P.Browser.close().catch(() => {}); finish(e.url); } }));
        hs.push(await P.Browser.addListener('browserFinished', () => setTimeout(() => finish(null), 600)));   // closed by the person
        // an iPad shows the "popover" kind as a tiny window (owner's iPad, 26 Dec); there it fills the screen
        const big = Math.min(screen.width, screen.height) >= 600;
        await P.Browser.open({ url, presentationStyle: big ? 'fullscreen' : 'popover' });
      } catch { finish(null); }
    });
  }

  async function nativeFetch(url, init) {
    init = init || {};
    const headers = {}; new Headers(init.headers || {}).forEach((v, k) => { headers[k] = v; });
    const opt = { url: String(url), method: (init.method || 'GET').toUpperCase(), headers, responseType: 'arraybuffer' };
    const body = init.body;
    if (typeof body === 'string') opt.data = body;
    else if (body != null) { const buf = body instanceof Blob ? await body.arrayBuffer() : body instanceof ArrayBuffer ? body : body.buffer ? body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) : null; if (buf) { opt.data = b64(buf); opt.dataType = 'file'; } }
    // a time limit or a cancel from the caller (init.signal) ends the wait, as a browser's fetch would
    const sig = init.signal;
    if (sig && sig.aborted) throw new DOMException('Aborted', 'AbortError');
    const r = await (sig ? Promise.race([P.CapacitorHttp.request(opt), new Promise((_, no) => sig.addEventListener('abort', () => no(new DOMException('Aborted', 'AbortError')), { once: true }))]) : P.CapacitorHttp.request(opt));
    const bytes = typeof r.data === 'string' ? unb64(r.data) : new TextEncoder().encode(JSON.stringify(r.data == null ? '' : r.data));
    // 1xx/204/304 can't carry a body in a Response
    return new Response([101, 204, 205, 304].includes(r.status) ? null : bytes, { status: r.status, headers: r.headers || {} });
  }

  async function save(blob, filename) {
    const name = String(filename || 'Unwip file').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Unwip file';
    const data = b64(await blob.arrayBuffer());
    const w = await P.Filesystem.writeFile({ path: name, data, directory: 'CACHE' });
    try { await P.Share.share({ title: name, files: [w.uri] }); } catch (e) { if (!/cancel/i.test(String(e && e.message || e))) throw e; }
    return name;
  }

  // ---- buying through Apple
  const K = P.UnwipStore, SEEN = 'unwip-apple-seen', LAST = 'unwip-apple-last';
  const U = () => window.__unwip;
  let items = {}, have = {}, busy = false;
  const told = () => { try { window.dispatchEvent(new Event('unwip-store')); } catch {} };
  const ask = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('slow')), ms))]);
  // what this Apple Account has. If Apple can't answer, what it said last time stands: a buyer is never locked out by that
  async function status() {
    if (!K) return have;
    try { have = (await ask(K.status(), 5000)) || {}; try { localStorage.setItem(LAST, JSON.stringify(have)); } catch {} }
    catch { try { have = JSON.parse(localStorage.getItem(LAST) || '{}') || {}; } catch { have = {}; } }
    return have;
  }
  let loading = null;
  function load() {
    if (!K) return Promise.resolve();
    if (!loading) loading = ask(K.products(), 15000).then(r => { items = r || {}; if (items.unlock) { try { localStorage.setItem(SEEN, '1'); } catch {} } told(); }).catch(() => {}).finally(() => { loading = null; });
    return loading;
  }
  const link = () => { const A = window.UnwipAccount; return A && A.linkApple && have.owned && !have.family ? A.linkApple(have.transactionId) : null; };
  const relock = () => window.UnwipLicence ? window.UnwipLicence.refresh() : null;
  const cant = 'The App Store didn’t answer. Check you’re online and try again.';
  async function buy() {
    if (busy) return false; busy = true;
    try {
      const r = (await K.purchase({ item: 'unlock' })).result;
      if (r === 'pending') U().toast('Your purchase is waiting for approval. Unwip unlocks by itself once it goes through.', '', 9000);
      else if (r === 'missing') U().toast(cant, 'warn');
      if (r !== 'ok') return false;
      have.owned = true; await status(); have.owned = true;   // Apple said yes a moment ago
      U().toast('Thank you! Unwip is unlocked.');
      Promise.resolve(link()).catch(() => {});
      return true;
    } catch { U().toast(cant, 'warn'); return false; }
    finally { busy = false; }
  }
  async function restore() {
    if (busy) return false; busy = true;
    try {
      const r = await K.restore(); if (r.cancelled) return false;
      await status();
      U().toast(have.owned ? 'Unwip is unlocked.' : 'There’s no Unwip purchase on this Apple Account.');
      if (have.owned) Promise.resolve(link()).catch(() => {});
      return !!have.owned;
    } catch { U().toast(cant, 'warn'); return false; }
    finally { busy = false; }
  }
  // the free "30-day Trial" item: 'ok', 'cancelled', or 'none' (Apple can't be reached or hasn't the item yet: the
  // trial then runs from this device's own date, so nobody is kept from writing)
  async function startTrial() {
    if (!K) return 'none';
    await load(); if (!items.trial) return 'none';
    try {
      const r = (await K.purchase({ item: 'trial' })).result;
      if (r === 'ok') { await status(); return have.trialStart ? 'ok' : 'none'; }
      return r === 'cancelled' ? 'cancelled' : 'none';
    } catch { return 'none'; }
  }
  if (K) {
    load(); addEventListener('online', load);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !items.unlock) load(); });
    try { Promise.resolve(K.addListener('changed', () => relock())).catch(() => {}); } catch {}
  }

  // ---- iCloud (ios/…/UnwipCloud.swift), for icloudsync.js, which is switched off. LOCKED with it: tools/icloud-freeze.py.
  const L = P.UnwipCloud;
  const icloud = !L ? null : {
    status: () => L.status(), list: () => L.list(), move: (rel, to) => L.move({ rel, to }), settle: (rel, hashes) => L.settle({ rel, hashes }),
    fetch: rels => rels.length ? L.fetch({ rels }).catch(() => {}) : Promise.resolve(),
    read: async rel => { const r = await L.read({ rel }); return r && r.data != null ? { bytes: unb64(r.data), hash: r.hash } : null; },
    // expect: the version it should be replacing, '' for "nothing there yet", null for "whatever is there"
    write: (rel, bytes, expect) => L.write(expect == null ? { rel, data: b64(bytes) } : { rel, data: b64(bytes), expect }),
    aside: async rel => ((await L.aside({ rel })).versions || []).map(v => ({ bytes: unb64(v.data), hash: v.hash, by: v.by, at: v.at })),
    onChange: cb => { try { Promise.resolve(L.addListener('changed', cb)).catch(() => {}); } catch {} },
  };

  // ---- a copy of each book in the Files app: On My iPhone (or iPad) › Unwip (owner, 26 Dec). Extra copies only: books
  // are still kept and synced exactly as before, and nothing here is ever read back by Unwip on its own.
  // One full backup file per book per day, brought up to date at most hourly while you write; the last 10 are kept. The
  // new copy is written beside the old one and checked before it takes its place. A book that has suddenly shrunk never
  // replaces the day's copy: it's saved next to it with the time in its name.
  const DOCS = 'DOCUMENTS', DATED = /^ \d{4}-\d{2}-\d{2}( \d{4})?\.unwip$/, two = n => String(n).padStart(2, '0');
  const copied = {}; let queue = Promise.resolve();
  const sizeOf = async path => { try { return (await P.Filesystem.stat({ path, directory: DOCS })).size; } catch { return -1; } };
  function keepCopy(slug, name, archive) {
    if (copied[slug] && Date.now() - copied[slug] < 36e5) return queue;
    copied[slug] = Date.now();
    queue = queue.then(() => writeCopy(name, archive)).catch(e => { delete copied[slug]; console.warn('files copy', e); });
    return queue;
  }
  async function writeCopy(name, archive) {
    const blob = await archive(); if (!blob || !blob.size) return;
    const d = new Date(), day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, part = '.saving.unwip';
    let to = `${name} ${day}.unwip`; const old = await sizeOf(to);
    if (old > 0 && blob.size < old * 0.9) to = `${name} ${day} ${two(d.getHours())}${two(d.getMinutes())}.unwip`;
    await P.Filesystem.writeFile({ path: part, data: b64(await blob.arrayBuffer()), directory: DOCS });
    if (await sizeOf(part) !== blob.size) throw new Error('the copy came out the wrong size');   // a full phone: the old copy stays
    if (await sizeOf(to) >= 0) await P.Filesystem.deleteFile({ path: to, directory: DOCS });
    await P.Filesystem.rename({ from: part, to, directory: DOCS, toDirectory: DOCS });
    const names = (await P.Filesystem.readdir({ path: '', directory: DOCS })).files.map(f => f.name || f);
    const mine = names.filter(f => f.startsWith(name) && DATED.test(f.slice(name.length))).sort();
    for (const f of mine.slice(0, -10)) await P.Filesystem.deleteFile({ path: f, directory: DOCS });
  }

  window.UnwipNative = { platform: 'ios', icloud, keepCopy, authSession, fetch: nativeFetch, save,
    get buy() { return items.unlock ? buy : null; }, get restore() { return items.unlock ? restore : null; }, price: () => items.unlock || '',
    store: {
      source: async () => { await status(); return have.owned ? { ok: true, kind: 2, label: 'Purchased', via: 'apple' } : null; },
      startTrial, link, get trialStart() { return +have.trialStart || 0; },
      // nothing is ever locked on a device where Unwip has never been for sale: there'd be no way to unlock it
      get canSell() { let s = false; try { s = !!localStorage.getItem(SEEN); } catch {} return s || !!items.unlock; }
    } };
})();
