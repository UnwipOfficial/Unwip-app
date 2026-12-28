// Unwip - Build › Character (Open World, at Lore). Someone who belongs to your world before they belong to a book:
// the same fields and headings as a character page in a book, kept in Build like a map or a coat of arms. Add to
// book… (top bar) puts a copy in a book's Characters folder, where the character sheet and the Story Bible take over.
(function () {
  'use strict';
  const B = window.UnwipBuild; if (!B) return;
  const U = window.__unwip;
  const { $, esc } = U;
  let it = null, box = null;
  const blank = () => ({ html: '' });
  // the first lines of the page, as plain text, for the card's picture
  const lines = item => {
    const d = document.createElement('div'); d.innerHTML = (item.data && item.data.html) || '';
    return [...d.querySelectorAll('p, h1, h2, h3, li')].map(p => ({ head: /^H/.test(p.tagName), text: p.textContent.replace(/\s+/g, ' ').trim() })).filter(x => x.text).slice(0, 9);
  };
  function cardSVG(item, W = 640, H = 400) {
    const L = lines(item), x = s => esc(String(s || '')).slice(0, 70);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" rx="18" fill="#fbf8f1"/><rect x="10" y="10" width="${W - 20}" height="${H - 20}" rx="12" fill="none" stroke="#d8cfbd" stroke-width="2"/>
      <circle cx="74" cy="78" r="38" fill="#e6dfd1"/><text x="74" y="91" text-anchor="middle" font-family="Bookhaven, Georgia, serif" font-size="34" fill="#34528a">${x((item.title || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase())}</text>
      <text x="130" y="72" font-family="Bookhaven, Georgia, serif" font-size="34" fill="#22262e">${x(item.title || 'Untitled')}</text>
      <text x="130" y="100" font-family="Georgia, serif" font-style="italic" font-size="17" fill="#7a7368">A character of the world</text>
      ${L.map((l, i) => `<text x="44" y="${158 + i * 26}" font-family="Georgia, serif" font-size="${l.head ? 17 : 16}" ${l.head ? 'font-weight="bold" ' : ''}fill="${l.head ? '#34528a' : '#3a3530'}">${x(l.text)}</text>`).join('')}</svg>`;
  }
  const sheetOpts = () => { const l = U.sheetChoices('characters'), on = it && it.data && l.some(c => c.id === it.data.sheet) ? it.data.sheet : ''; return `${on ? '' : '<option value="" selected>Start from…</option>'}${l.map(c => `<option value="${esc(c.id)}" ${c.id === on ? 'selected' : ''}>${esc(c.title)}</option>`).join('')}`; };
  B.editors.person = {
    blank,
    open(item, main, ctx) {
      it = item; it.data = Object.assign(blank(), it.data || {});
      main.innerHTML = `<div class="bp-page"><p class="hint bp-lead">A character of your world, not in a book yet. When you want them in one, use <b>Add to book…</b> at the top: there they get a character sheet and a place in the Story Bible.</p>
        <p class="bp-gearrow"><button type="button" class="btn small" id="bp-gear" title="The sheet with the figure: gear slot by slot, stats, inventory and skills, chapter by chapter. It opens in the book this character is in">Gear and stats…</button></p>
        ${U.sheetChoices ? `<div class="bp-sheetbar"><label>Sheet <select id="bp-start">${sheetOpts()}</select></label><button type="button" class="btn small ghost" id="bp-savesheet">Save as my sheet…</button></div>` : ''}
        <div class="bp-sheet" contenteditable="true" spellcheck="true">${it.data.html || '<p><br></p>'}</div></div>`;
      box = $('.bp-sheet', main);
      { const gb = $('#bp-gear', main); if (gb) gb.onclick = () => window.UnwipBuild.gearFor(it); }
      box.oninput = () => { it.data.html = box.innerHTML; ctx.changed(); };
      // Start from a ready-made sheet or one of yours, and save this page's layout as one of yours (owner, 18 Dec)
      const st = $('#bp-start', main);
      if (st) st.onchange = async () => {
        const c = U.sheetChoices('characters').find(x => x.id === st.value), was = it.data.sheet || ''; if (!c) { st.innerHTML = sheetOpts(); return; }   // it stays on what was picked (owner, 27 Dec)
        const filled = [...box.querySelectorAll('p')].some(p => { const b = p.querySelector('b'); const rest = (b ? p.textContent.slice(b.textContent.length) : p.textContent).trim(); return rest && rest !== (it.title || '').trim(); });
        if (filled && !await U.confirmBox(`Start from ${esc(c.title.replace(/^★ /, ''))}?`, 'This page has writing on it. It will be replaced by the new sheet. You can undo it straight after.', 'Replace it')) { st.innerHTML = sheetOpts(); return; }
        const nameF = c.fields.find(f => /\bname\b/i.test(f));
        const html = c.fields.map(f => `<p><b>${esc(f)}:</b> ${f === nameF ? esc(it.title || '') : ''}</p>`).join('') + c.sections.map(x => U.sheetHead(x) + '<p><br></p>').join('');
        // put in without the cursor going into the page: that scrolled to the bottom and back, and brought up the iPad's
        // keyboard bar, every time (the stutter: owner, 27 Dec)
        const before = box.innerHTML, mine = it;
        const put = (h, sheet) => { if (it !== mine) return; box.innerHTML = h; it.data.html = box.innerHTML; if (sheet) it.data.sheet = sheet; else delete it.data.sheet; st.innerHTML = sheetOpts(); ctx.changed(); };
        put(html, c.id);
        if (filled) U.toastAction('The page starts from the new sheet.', 'Undo', () => put(before, was));
      };
      const sv = $('#bp-savesheet', main);
      if (sv) sv.onclick = async () => {
        const fields = [...box.querySelectorAll('p > b:first-child')].map(b => b.textContent.replace(/:\s*$/, '').trim()).filter(Boolean);
        const sections = [...box.querySelectorAll('h1, h2, h3')].map(h => U.headName(h.textContent)).filter(Boolean);
        if (!fields.length && !sections.length) { U.toast('Add some fields (a bold label like <b>Weapon:</b>) or headings first, then save them as your sheet.'); return; }
        const body = document.createElement('div');
        body.innerHTML = `<p class="hint">Saves the fields and headings of this page (not what's written in them), to start other characters from, here and in any book.</p><div class="field"><label>Name</label><input type="text" id="bp-sheetname" maxlength="60" placeholder="e.g. My fantasy sheet"></div><p class="hint">Fields: ${esc(fields.join(', ') || 'none')}<br>Headings: ${esc(sections.join(', ') || 'none')}</p>`;
        const ok = await U.modal({ title: 'Save as my sheet', body, buttons: [{ label: 'Cancel', value: false, kind: 'ghost' }, { label: 'Save', value: true, kind: 'primary' }], onOpen: back => setTimeout(() => back.querySelector('#bp-sheetname').focus(), 50) });
        const name = ok ? body.querySelector('#bp-sheetname').value.trim() || 'My character sheet' : ''; if (!name) return;
        await U.saveMySheet('characters', name, fields, sections);
        U.toast(`Saved “${esc(name)}”. It’s under Sheet when you make a character, and Start from in any book.`, '', 5000);
        { const c = U.sheetChoices('characters').filter(x => x.title.replace(/^★ /, '') === name).pop(); if (c && it) { it.data.sheet = c.id; ctx.changed(); } }
        if (st) st.innerHTML = sheetOpts();
      };
    },
    thumb: item => B.svgURL(cardSVG(item)),
    picture: item => B.svgCanvas(cardSVG(item), 640, 400),
    toBook: item => (item.data && item.data.html) || `<p>${esc(item.title || '')}</p>`,
    close: () => { if (box) box.oninput = null; it = null; box = null; }
  };
})();
