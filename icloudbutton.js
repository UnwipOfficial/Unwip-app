// Settings › Where your books live: the iCloud button, its card, and the warning before you switch (owner, 28 Dec).
// iPhone and iPad app only (tools/ios-build.py), and nothing at all until iCloud is switched on (icloudsync.js answers).
// It decides nothing about books: connecting, syncing and disconnecting are icloudsync.js's. sync.js and serversync.js
// draw this page and are locked, so it adds to the page after they've drawn it.
// The picture is Apple's own iCloud symbol, drawn by the iPhone or iPad itself (CapacitorView.swift): Unwip ships no copy,
// it isn't changed, and it's only ever used here, for iCloud, as Apple's terms ask.
(function () {
  'use strict';
  const I = window.UnwipICloud, Y = window.UnwipSync;
  if (!I || !Y) return;
  const U = () => window.__unwip, C = () => window.UnwipSyncChoice, Dv = () => window.UnwipDevices;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const here = () => (Dv() ? Dv().here() : 'device'), sleep = ms => new Promise(r => setTimeout(r, ms));
  const mark = big => /^data:image\/png;base64,/.test(window.UNWIP_ICLOUD_MARK || '') ? `<img class="ic-mark${big ? ' big' : ''}" src="${window.UNWIP_ICLOUD_MARK}" alt="">` : '☁';
  const NAMES = { dropbox: 'Dropbox', server: 'your server' };

  const draw = Y.settingsSection;
  Y.settingsSection = async body => { await draw(body); try { add(body); } catch (e) { console.warn('iCloud button', e); } };
  function redraw() { const s = document.getElementById('s-lib'), m = s && s.closest('.modal'); if (m) Y.settingsSection(m); }

  function add(body) {
    const box = body.querySelector('#s-lib'), others = box && box.querySelector('#sv-others'); if (!others) return;
    const a = C().active();
    if (a === 'icloud') {
      const old = box.querySelector('#dbx-card, #sv-card'), card = document.createElement('div'); card.id = 'ic-card'; card.className = 'dbx-card';
      if (old) old.replaceWith(card); else box.prepend(card);
      fill(card);
      others.innerHTML = '<p class="sy-note">You’re syncing with iCloud. To use Dropbox or your own server instead, disconnect iCloud first.</p>';
      return;
    }
    const row = document.createElement('button'); row.type = 'button'; row.className = 'sv-row ic-row'; row.id = 'ic-row';
    row.innerHTML = `<span class="sv-ic">${mark()}</span><span><b>iCloud</b><small>For your iPhone and iPad. No password needed.</small></span><span class="sv-go">›</span>`;
    row.onclick = () => start(a);
    const first = others.querySelector('.sv-row'); if (first) first.before(row); else others.append(row);
  }

  // ---------------------------------------------------------------- the card while iCloud is connected
  function fill(card) {
    const st = I.state || {};
    card.innerHTML = `<div class="sy-cur"><span class="sy-ic">${mark(true)}</span><div><b>iCloud</b> <em class="sy-badge">connected</em><span class="sy-path" id="ic-status"></span></div></div>
      <p class="sy-note" id="ic-trouble"></p>
      ${(st.localOnly || []).length ? `<p class="sy-note">Kept on this ${esc(here())} only: ${st.localOnly.map(esc).join(', ')}</p>` : ''}
      ${(st.removedHere || []).length ? `<p class="sy-note">Deleted on this ${esc(here())} but still in iCloud: ${st.removedHere.map(esc).join(', ')}. <button class="link-btn" type="button" data-ic="restore">Bring back</button></p>` : ''}
      <label class="check sy-auto"><input type="checkbox" id="ic-auto" ${st.auto ? 'checked' : ''}><span>Sync by itself while I write. Off: tap <b>Sync</b> when you want to, and a ⚠ shows when another device has changed something.</span></label>
      <div class="sy-moves"><button class="btn primary" type="button" data-ic="sync">Sync now</button><button class="btn ghost" type="button" data-ic="off">Disconnect</button></div>
      <p class="sy-note">Chapters, the binder, pictures and snapshots sync through your iCloud. If a chapter is changed on two devices at once, nothing is lost: the other version is kept too.</p>`;
    const now = () => { const s = card.querySelector('#ic-status'), t = card.querySelector('#ic-trouble'); if (s) s.textContent = I.statusText().text; if (t) { t.textContent = I.lastError ? `Last problem: ${I.lastError}` : ''; t.hidden = !I.lastError; } };
    now(); const tick = setInterval(() => { if (!card.isConnected) return clearInterval(tick); now(); }, 1000);
    const act = {
      sync: () => { I.sync(); now(); },
      restore: () => { I.state.removedHere = []; I.sync().then(redraw); },
      off: async () => {
        const ok = await U().modal({ title: 'Disconnect iCloud?', body: `<p>Your books stay on this ${esc(here())} and in iCloud. They just stop syncing until you connect again.</p>`, buttons: [{ label: 'Cancel', value: false, kind: 'ghost' }, { label: 'Disconnect', value: true, kind: 'primary' }] });
        if (ok) { await I.disconnect(); redraw(); }
      },
    };
    card.querySelectorAll('[data-ic]').forEach(b => { b.onclick = act[b.dataset.ic]; });
    card.querySelector('#ic-auto').onchange = async e => { await I.setAuto(e.target.checked); if (e.target.checked) I.sync(); now(); };
  }

  // ---------------------------------------------------------------- turning it on, with the warning first
  // Every device has to be on the same service. So before anything changes it says which of your devices would be left
  // behind, every time; and those devices are told through the old service, which is only then disconnected.
  let busy = false;
  async function start(from) {
    if (busy) return; busy = true;
    try { await go(from); } finally { busy = false; }
  }
  async function go(from) {
    const u = U(), dev = here(), left = Dv() ? await Dv().mismatches('icloud').catch(() => []) : [];
    const cant = left.filter(d => d.kind === 'pc' || d.kind === 'web'), old = NAMES[from];
    const list = left.map(d => `<li>${d.kind === 'pc' ? '💻' : '📱'} ${esc(Dv().name(d))} · <span class="sv-small">${esc(d.service === 'none' ? 'not syncing' : Dv().LABEL[d.service])}, ${esc(Dv().when(d.seen))}</span></li>`).join('');
    const body = `${left.length ? `<p>These devices aren’t on iCloud:</p><ul class="sv-list">${list}</ul>` : ''}
      <p>${left.length ? `They won’t see what you write on this ${esc(dev)}, and it won’t see theirs, until they use iCloud too.` : 'All your devices need to use the same service. One that isn’t on iCloud won’t see what you write here.'} For now iCloud only works in Unwip’s iPhone and iPad app.</p>
      ${cant.length ? `<p><b>${cant.map(d => esc(Dv().name(d))).join(' and ')} can’t use iCloud yet.</b> If you write there too, ${from ? `stay with ${esc(old)}` : 'Dropbox suits you better'}.</p>` : ''}
      ${from ? `<p>Unwip syncs with one service at a time, so ${esc(old)} is disconnected first. That deletes nothing: your books stay on this ${esc(dev)} and ${from === 'dropbox' ? 'in Dropbox' : 'on your server'}.</p>` : '<p>Nothing is deleted anywhere, and you choose which books go to iCloud.</p>'}`;
    const ok = await u.modal({ title: from ? `Switch this ${dev} to iCloud?` : 'Sync with iCloud?', body, buttons: [{ label: from ? `Keep ${from === 'dropbox' ? 'Dropbox' : 'my server'}` : 'Cancel', value: false, kind: 'ghost' }, { label: from ? `Switch this ${dev}` : 'Use iCloud', value: true, kind: 'primary' }] });
    if (!ok) return;
    // iCloud has to be there before anything is disconnected
    const s = await Promise.race([window.UnwipNative.icloud.status().catch(() => null), sleep(20000)]);
    if (!s || !s.available) return void await u.modal({ title: 'iCloud isn’t ready', body: `<p>Unwip can’t reach iCloud on this ${esc(dev)}, so nothing was changed.</p><p>In the ${esc(dev)}’s Settings, tap your name, then iCloud. Check that you’re signed in and that iCloud Drive is on for Unwip.</p>`, buttons: [{ label: 'OK', value: true, kind: 'primary' }] });
    if (from && !await leave(from, dev)) return;
    const w = progress(dev); w.say('Connecting to iCloud…');
    const r = await I.connect().catch(() => ({ ok: false })); if (!r.ok) w.close();
    if (!r.ok) { u.toast('iCloud couldn’t be connected. Your books are safe on this ' + esc(dev) + '.', 'warn', 9000); return redraw(); }
    redraw(); w.watch(); try {
      await I.firstSync();
      // this device's note, saying it's on iCloud now, is written as it connects and missed the sync above: without it the
      // other devices say it "stopped syncing" (found 28 Dec)
      if (Dv()) await Dv().write(true); if (window.UnwipPrefs) await window.UnwipPrefs.push(); await I.sync({ quiet: true });
    } catch (e) { console.warn('iCloud setup', e); } finally { w.close(); } redraw();
  }
  // What's happening while it sets up. The first real try (owner's iPhone, 28 Dec) looked frozen: looking in iCloud and
  // sending every book took a while with nothing on screen. It can be put away; the syncing carries on either way.
  function progress(dev) {
    const body = document.createElement('div'); let back = null, tick = null, shut = false;
    body.innerHTML = `<div class="dbx-first"><span class="sy-spin"></span><div><b id="ic-say"></b><span id="ic-count"></span></div></div><p class="sy-note">Your books stay on this ${esc(dev)} the whole time. The first time can take a few minutes.</p>`;
    const say = (t, n) => { body.querySelector('#ic-say').textContent = t; body.querySelector('#ic-count').textContent = n || ''; };
    U().modal({ title: 'Setting up iCloud', body, onOpen: b => { back = b; }, buttons: [{ label: 'Carry on in the background', value: true, kind: 'ghost' }] });
    return {
      say,
      watch() {
        let sent = false;
        const now = () => {
          // the "Add these to iCloud?" question comes up on its own: this steps aside for it
          if (back) back.hidden = [...document.querySelectorAll('.modal-back')].some(m => m !== back && back.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING);
          const p = I.progress;
          if (p && p.phase === 'files' && p.todo) { sent = true; say('Syncing your books with iCloud…', `${Math.min(p.done, p.todo).toLocaleString()} of ${p.todo.toLocaleString()} files`); }
          else say(sent ? 'Nearly there…' : 'Looking for your books in iCloud…');
        };
        now(); tick = setInterval(now, 250);
      },
      close() { if (shut) return; shut = true; clearInterval(tick); if (back && back.isConnected) back.querySelector('.m-foot .btn').click(); },
    };
  }
  // the last changes, and the note saying where this device went, go to the old service while it's still connected
  async function leave(from, dev) {
    const u = U(), svc = from === 'dropbox' ? window.UnwipDropbox : window.UnwipServer, P = window.UnwipPrefs;
    let told = false;
    const w = progress(dev); w.say(`Sending your latest changes to ${NAMES[from]} first…`);
    try { if (Dv()) await Dv().write(true, 'icloud'); if (P) await P.push(); told = (await Promise.race([svc.sync({ quiet: true }), sleep(45000).then(() => 'slow')])) === true; } catch {}
    w.close();
    if (!told) {
      const on = await u.modal({ title: from === 'dropbox' ? 'Dropbox didn’t answer' : 'Your server didn’t answer', body: `<p>Unwip couldn’t tell your other devices about the switch, or send the last changes from this ${esc(dev)}. Anything not sent yet stays on this ${esc(dev)}, and nothing is lost.</p><p>It’s safest to wait until you’re online.</p>`, buttons: [{ label: 'Wait', value: false, kind: 'primary' }, { label: 'Switch anyway', value: true, kind: 'ghost' }] });
      if (!on) { try { if (Dv()) await Dv().write(true); } catch {} return false; }   // staying: the note says so again
    }
    await svc.disconnect();   // Dropbox asks once more; deletes nothing
    if (svc.connected()) { try { if (Dv()) await Dv().write(true); } catch {} return false; }
    return true;
  }
  window.UnwipICloudButton = { start, redraw };
})();
