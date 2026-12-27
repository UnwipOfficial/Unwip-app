// Unwip - practice arriving from another device (web, iPhone, iPad): what dropbox.js and serversync.js ask when a file
// in _Play comes in. The rules for joining are playmerge.js; this decides what is written on this device. Everything
// that reads and then writes a practice file goes through `one`, so a save and a sync can't slip in between each other.
window.UnwipPlaySync = (function () {
  'use strict';
  const M = window.UnwipPlayMerge, F = window.folio; if (!M || !F || !F.web || !F.__fs) return null;
  const HOME = 'Unwip/_Play/', INDEX = HOME + 'play.json';
  let q = Promise.resolve();
  const one = fn => { const p = q.then(fn, fn); q = p.catch(() => {}); return p; };
  const txt = v => v == null ? null : typeof v === 'string' ? v : new TextDecoder().decode(v);
  const words = h => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\u00a0|\u200b/g, ' ').trim();
  const pieceId = rel => { const m = /^_play\/pieces\/([\w-]+)\.html$/i.exec(rel); return m ? m[1] : null; };
  const isIndex = rel => /^_play\/play\.json$/i.test(rel);
  // a file from another device. io: read(path), write(path, text) = just this device, send(path, text) = this device and
  // the next sync, unchanged(text) = this is exactly what was last synced. Answers true when the file here now holds more
  // than theirs, so it has to go up again.
  const take = (rel, theirs, io, device) => one(async () => {
    if (isIndex(rel)) {
      const here = txt(await io.read(INDEX)), a = here == null ? null : M.parse(here), b = M.parse(theirs);
      if (!b) return a ? true : false;                         // theirs is damaged: ours stands, and goes up
      if (!a) { await io.write(INDEX, theirs); return false; }
      const m = M.merge(a, b);
      if (M.same(m, b)) { await io.write(INDEX, theirs); return false; }
      await io.write(INDEX, M.text(m)); return true;
    }
    const id = pieceId(rel); if (!id) return false;
    const at = `${HOME}pieces/${id}.html`, here = txt(await io.read(at));
    if (here === theirs) return false;
    // written on here as well since the last sync: this device's becomes a piece of its own, then theirs comes in
    if (here != null && words(here) && !await io.unchanged(here)) {
      const index = M.whole(M.parse(txt(await io.read(INDEX)) || '') || {}), p = index.pieces.find(x => x.id === id) || { created: Date.now(), updated: Date.now() };
      const nid = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      await io.send(`${HOME}pieces/${nid}.html`, here);
      index.pieces.push(M.other(p, nid, `${device}’s version`)); await io.send(INDEX, M.text(index));
      try { window.UnwipPlay.moved(id, index.pieces[index.pieces.length - 1], here); } catch {}   // open on this device: stay in your own words
      try { window.__unwip.toast(`A practice piece was changed on two devices, so both versions are kept in Play.`, 'warn', 9000); } catch {}
    }
    await io.write(at, theirs); return false;
  });
  // was this piece deleted on purpose? Only then may its file go from the other side
  const deleted = async rel => { const id = pieceId(rel); if (!id) return true; return one(async () => M.wasDeleted(M.parse(txt(await F.__fs.read(INDEX)) || '') || {}, id)); };
  return { one, take, deleted, isPlay: rel => isIndex(rel) || !!pieceId(rel) };
})();
