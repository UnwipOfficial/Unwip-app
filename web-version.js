window.UNWIP_VERSION = "0.48.30";
window.UNWIP_LATEST_NOTES = "- Comment tags: \"#wording\" followed by Enter now becomes a tag straight away (it waited until you reopened the comments), and a tag on its own line colours the highlight in the page (it stayed yellow).\n- A comment can have more than one tag: #fix #wording make better. Click the \u00d7 on a tag to take it off, or Manage tags in the comments pane to rename, recolour or delete tags.\n- Clicking commented words in the page opens the comments, and the comment moves to the middle of the pane and flashes, so you can see which one it is.\n- Deleting words that had a comment now says the comment went with them, and that Ctrl+Z (\u2318Z on a Mac) brings both back.\n- Ctrl+K actions (a snapshot, the ledger and so on) keep your place in the chapter instead of jumping to the top.\n- Click Sprint while a sprint is running to see this round so far: words, time left, your pace and what you're on track for. Keep writing or end it from there.\n- Sprint history: tidier columns, with dates on one line and no squashed text.\n- LitRPG ledger: a \"What counts as a ledger entry?\" explainer under the results.\n- Drag the binder or the right-hand panel wider: on a PC, Mac or a computer's browser, drag the inside edge of either. Double-click the edge to put it back. Unwip remembers the size on that computer. iPhone and iPad stay as they are.\n- PC and Mac: Settings \u203a Where your books live \u203a Sync with external service lists the Nextcloud, ownCloud and Syncthing folders on your computer, or you pick the folder yourself. Your books move there the same way as with Dropbox (nothing is deleted), and Settings says which app keeps them in sync.\n- Your devices: Settings \u203a Where your books live lists which service each of your devices syncs with. If one of them moves to another (your PC to Syncthing, say), the others say so when you open a book, so changes don't quietly stop reaching it. Writing always saves as usual.\n- The web version on a computer now says \"On this browser only\" (it said \"On this This browser only\").";
if ('serviceWorker' in navigator && location.protocol === 'https:') addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
(function () {
  if (location.protocol !== 'https:') return;
  let last = 0, offered = '';
  async function check() {
    if (Date.now() - last < 60000) return; last = Date.now();
    try {
      const t = await (await fetch('web-version.js?v=' + Date.now(), { cache: 'no-store' })).text();
      const m = t.match(/UNWIP_VERSION = "([^"]+)"/); const v = m && m[1];
      const U = window.__unwip; if (!v || v === window.UNWIP_VERSION || v === offered || !U || !U.toastAction) return;
      offered = v;
      let notes = ''; try { const n = t.match(/UNWIP_LATEST_NOTES = ("(?:[^"\\]|\\.)*");/); if (n) notes = JSON.parse(n[1]); } catch (e) {}
      const go = () => U.safeRestart ? U.safeRestart(() => location.reload()) : location.reload();
      if (window.UnwipUpdates && window.UnwipUpdates.notice) window.UnwipUpdates.notice({ title: 'A new version of Unwip is ready', version: v, notes, action: 'Update now', run: go });
      else U.toastAction('A new version of Unwip is ready (' + v + ').', 'Update now', go, 60000);
    } catch (e) {}
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  addEventListener('load', () => setTimeout(check, 20000)); setInterval(check, 3600000);
})();
