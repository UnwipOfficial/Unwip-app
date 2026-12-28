window.UNWIP_VERSION = "0.48.67";
window.UNWIP_LATEST_NOTES = "# 0.48.67\n\n- When another device's changes to a chapter arrive just as you open a different one, each chapter keeps its own words.\n- Magic systems: a kind of magic gets a symbol that fits its name, like flames for Fire. You can still pick your own.\n- Choosing a symbol: your insignias and coats of arms are big tiles with their names, and library symbols are bigger too. Rest the mouse on one, or hold your finger on it, to see it large.\n- Maps: Join up trees and Join up mountains are brushes. Only what you paint while one is on gets joined, and a separate button joins or separates the ones already there. Maps you've already joined look the same.\n- Character sheets: Start from stays on the sheet you picked, the page doesn't jump when you switch, and you can undo it.\n- Open World lists them as Character sheets.\n- When one of your devices has never synced, the reminder says it isn't on your sync service yet.\n- About has an Apple trademark line.\n- Behind-the-scenes infrastructure work.";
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
