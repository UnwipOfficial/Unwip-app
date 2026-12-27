// Unwip - joining two devices' practice (owner, 27 Dec: practice syncs). Used by Play, by both syncs (dropbox.js,
// serversync.js) and by the PC (main.js), so there is one set of rules. Pure functions: nothing here touches a file.
//
// _Play/play.json:  pieces  one entry a piece (its words are in _Play/pieces/<id>.html)
//                   gone    { id: updated }  pieces deleted on purpose, and which version the person was looking at when
//                           they deleted it: words written since, or on a device they hadn't seen, outlive the deletion. A piece is only ever removed on another device when
//                           it is in here, so a file that went missing by accident comes back instead of spreading
//                   dev     { device: { day: [words, when] } }  each device only ever changes its own counts, so two
//                           devices practising on one day add up, and nothing is counted twice
//                   days    the total of dev for each day: what the rest of Unwip (and versions before this) reads
// Joining is safe to repeat and gives the same answer whichever side it starts from.
(function (root, make) { const M = make(); if (typeof module === 'object' && module.exports) module.exports = M; else root.UnwipPlayMerge = M; })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const num = v => typeof v === 'number' && isFinite(v) ? v : 0;
  const DAY = /^\d{4}-\d\d-\d\d$/;
  const total = dev => { const out = {}; for (const d of Object.keys(dev).sort()) for (const [day, c] of Object.entries(dev[d])) if (c[0] > 0) out[day] = (out[day] || 0) + c[0]; return sorted(out); };
  const sorted = o => { const out = {}; for (const k of Object.keys(o).sort()) out[k] = o[k]; return out; };
  // anything read from a file, made whole. Counts written by a version without `dev` are kept under a name made from
  // the file itself, so two computers sharing one folder give them the same name and they aren't doubled
  function whole(x) {
    const a = obj(x), out = { ...a }, dev = {}, days = obj(a.days);
    const seen = new Set(); out.pieces = (Array.isArray(a.pieces) ? a.pieces : []).filter(p => p && typeof p === 'object' && p.id && !seen.has(p.id) && seen.add(p.id));
    out.gone = {}; for (const [id, at] of Object.entries(obj(a.gone))) if (num(at)) out.gone[id] = at;
    for (const [d, ds] of Object.entries(obj(a.dev))) { const m = {}; for (const [day, c] of Object.entries(obj(ds))) if (DAY.test(day) && Array.isArray(c)) m[day] = [num(c[0]), num(c[1])]; dev[d] = m; }
    const have = total(dev), first = Object.keys(days).filter(d => DAY.test(d) && num(days[d]) > 0).sort()[0];
    if (first) { const name = 'before-' + first + '-' + num(days[first]); for (const [day, n] of Object.entries(days)) { const extra = DAY.test(day) ? num(n) - (have[day] || 0) : 0; if (extra > 0) { const m = dev[name] = dev[name] || {}; m[day] = [((m[day] || [0])[0] || 0) + extra, 0]; } } }
    out.dev = dev; out.days = total(dev); return out;
  }
  const alive = (p, gone) => !gone[p.id] || num(p.updated) > gone[p.id];
  const newer = (p, q) => { const a = num(p.updated), b = num(q.updated); if (a !== b) return a > b ? p : q; return JSON.stringify(p) >= JSON.stringify(q) ? p : q; };
  function merge(x, y) {
    const a = whole(x), b = whole(y), out = { ...sorted({ ...a, ...b }) }, by = new Map();
    out.gone = {}; for (const g of [a.gone, b.gone]) for (const [id, at] of Object.entries(g)) out.gone[id] = Math.max(out.gone[id] || 0, at);
    out.gone = sorted(out.gone);
    for (const p of [...a.pieces, ...b.pieces]) by.set(p.id, by.has(p.id) ? newer(by.get(p.id), p) : p);
    out.pieces = [...by.values()].filter(p => alive(p, out.gone)).sort((p, q) => num(p.created) - num(q.created) || (p.id < q.id ? -1 : 1));
    const dev = {}; for (const s of [a.dev, b.dev]) for (const [d, ds] of Object.entries(s)) { const m = dev[d] = dev[d] || {}; for (const [day, c] of Object.entries(ds)) if (!m[day] || c[1] > m[day][1] || (c[1] === m[day][1] && c[0] > m[day][0])) m[day] = c; }
    out.dev = sorted(dev); for (const d of Object.keys(out.dev)) out.dev[d] = sorted(out.dev[d]);
    out.days = total(out.dev); return out;
  }
  const text = i => JSON.stringify(i, null, 2);
  // a file's text → what it holds, or null when it isn't one (cut off or damaged): never treated as "no practice"
  const parse = t => { try { const j = JSON.parse(t); return j && typeof j === 'object' && !Array.isArray(j) && (Array.isArray(j.pieces) || j.days || j.dev) ? j : null; } catch { return null; } };
  // words typed on this device
  function count(index, device, day, d, now) { const m = index.dev[device] = index.dev[device] || {}; m[day] = [((m[day] || [0])[0] || 0) + d, now]; index.days = total(index.dev); }
  // the piece's next change, always later than the version it was made from (whatever this device's clock says)
  const touch = p => { p.updated = Math.max(Date.now(), num(p.updated) + 1); return p; };
  const bury = (index, p) => { index.gone[p.id] = Math.max(index.gone[p.id] || 0, num(p.updated), 1); };
  const wasDeleted = (index, id) => { const i = whole(index); return !!i.gone[id] && !i.pieces.some(p => p.id === id && alive(p, i.gone)); };
  // the copy of a piece changed on two devices
  const other = (p, id, name) => ({ ...p, id, title: `${p.title || 'Untitled practice'} (${name})`, updated: num(p.updated) + 1 });
  return { touch, bury, whole, merge, parse, text, count, wasDeleted, other, same: (a, b) => text(merge(a, a)) === text(merge(b, b)) };
});
