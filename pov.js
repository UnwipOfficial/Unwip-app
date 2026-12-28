// Unwip - point of view: one name, or several in the order they take over (beta tester, 28 Dec: he tracks how often he
// switches inside a chapter, and wants to see it at a glance in the Outline).
// Kept in the same place as before, node.pov, as one line of text: "Mina Murray → Jonathan Harker → Mina Murray". So a
// device still on an older version shows the whole line in its box instead of losing it. Insights used to keep a sheet's
// id (or "first") there: read as that character's name, so both screens show the same thing.
window.UnwipPov = (function () {
  'use strict';
  const U = window.__unwip; if (!U) return null;
  const { esc, S } = U;
  const ARROW = ' → ', FIRST = 'First person';
  const names = () => [...new Set(((window.FolioNames && window.FolioNames.entries) || []).filter(e => e.kind === 'Character' && !e.primary).map(e => e.text))];
  const known = t => names().some(n => n.toLowerCase() === t.toLowerCase());
  function one(t) {
    if (/^(first|first person)$/i.test(t)) return FIRST;
    const f = /^[\w-]{6,}$/.test(t) && !known(t) && U.findNode(t);   // a sheet's id, from Insights
    return (f && f.node && f.node.title) || t;
  }
  // a comma separates names too, unless it's part of one ("Voss, King" with a sheet of that name)
  function parse(text) {
    const t = String(text || '').trim(); if (!t) return [];
    const parts = t.includes('→') ? t.split('→') : known(t) ? [t] : t.split(/[,;]/);
    const out = []; for (const p of parts.map(x => x.trim()).filter(Boolean).map(one)) if (p !== out[out.length - 1]) out.push(p);   // the same name twice running isn't a switch
    return out;
  }
  const list = n => parse(n && n.pov);
  function set(n, arr) {
    const out = arr.filter((x, i) => x && x !== arr[i - 1]);
    if (out.length) n.pov = out.join(ARROW); else delete n.pov;
    U.scheduleMeta();
  }
  const COLOURS = ['#4a7fd0', '#c2577a', '#3f9a5a', '#d39b2a', '#7a5cc7', '#13a1a1', '#c0392b', '#6b6b6b'];
  // the same character has the same dot all down the page, in the order they first appear in the book
  function colours() {
    const seen = new Map(), ms = U.findNode('root-manuscript');
    U.walkTree((ms && ms.node.children) || [], n => { if (n.pov) list(n).forEach(p => { const k = p.toLowerCase(); if (!seen.has(k)) seen.set(k, COLOURS[seen.size % COLOURS.length]); }); });
    return seen;
  }
  const inner = (n, col) => { const l = list(n), sw = l.length - 1;
    return `${l.map((p, i) => `<button type="button" class="ol-pv" data-i="${i}" style="--pv:${col.get(p.toLowerCase()) || COLOURS[0]}" title="${esc(p)}: click to move or remove">${esc(p)}</button>`).join('')}<input class="ol-pov" placeholder="${l.length ? '+ POV' : 'POV'}" title="${l.length ? 'Add the next point of view, if it switches in this chapter' : 'POV (point of view): the character this chapter is told through'}" aria-label="Add a point of view" list="ol-pov-list">${sw > 0 ? `<small class="ol-sw">${sw} switch${sw === 1 ? '' : 'es'}</small>` : ''}`; };
  const cell = (n, col) => `<span class="ol-povs">${inner(n, col)}</span>`;
  const datalist = () => names().map(t => `<option value="${esc(t)}">`).join('');
  function wire(ov) {
    const node = el => { const f = U.findNode(el.closest('.ol-row').dataset.id); return f && f.node; };
    // only this chapter's names are drawn again; the others just get their dots' colours, so a click that's on its way to
    // something in another row still lands
    const redraw = c => { const n = node(c), col = colours(); if (n) c.innerHTML = inner(n, col);
      ov.querySelectorAll('.ol-pv').forEach(b => { const m = node(b), p = m && list(m)[+b.dataset.i]; if (p) b.style.setProperty('--pv', col.get(p.toLowerCase())); }); };
    const add = (t, stay) => {
      const c = t.closest('.ol-povs'), n = node(t), v = parse(t.value); t.value = ''; if (!n || !v.length) return;
      set(n, [...list(n), ...v]); redraw(c);
      if (stay) { const i = c.querySelector('.ol-pov'); if (i) i.focus({ preventScroll: true }); }
    };
    ov.querySelectorAll('.ol-povs').forEach(c => {
      c.addEventListener('input', e => { const t = e.target;   // picked from the list (not typed): in it goes
        if (t.matches('.ol-pov') && (!e.inputType || e.inputType === 'insertReplacementText') && known(t.value.trim())) add(t, true); });
      c.addEventListener('keydown', e => { const t = e.target; if (!t.matches('.ol-pov') || e.isComposing) return;
        if (e.key === 'Enter') { e.preventDefault(); add(t, true); }
        else if (e.key === 'Escape' && t.value) { e.preventDefault(); e.stopPropagation(); t.value = ''; } });
      c.addEventListener('focusout', e => { const t = e.target; if (t.matches('.ol-pov') && t.isConnected && t.value.trim()) add(t, false); });
      c.addEventListener('click', e => { const b = e.target.closest('.ol-pv'); if (!b) return;
        const n = node(b), i = +b.dataset.i, l = list(n), r = b.getBoundingClientRect(), to = a => { set(n, a); redraw(c); };
        const swap = (a, b2) => { const x = [...l]; [x[a], x[b2]] = [x[b2], x[a]]; to(x); };
        U.showMenu(r.left, r.bottom + 4, [
          ...(i > 0 ? [{ label: 'Move up', action: () => swap(i, i - 1) }] : []),
          ...(i < l.length - 1 ? [{ label: 'Move down', action: () => swap(i, i + 1) }] : []),
          ...(l.length > 1 ? [{ sep: true }] : []),
          { label: 'Remove', danger: true, action: () => to(l.filter((x, k) => k !== i)) }]); });
    });
  }
  return { list, set, cell, colours, datalist, wire, FIRST, label: n => list(n).join(ARROW) };
})();
