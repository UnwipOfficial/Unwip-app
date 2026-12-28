window.UNWIP_VERSION = "0.48.68";
window.UNWIP_LATEST_NOTES = "# 0.48.68\n\n- Type @ and a few letters to put in a name from your characters, places and items. It goes in as ordinary words. On a phone, the names show in a row above the keyboard, and there's an @ button in the formatting row.\n- Outline: a chapter can have several points of view, in the order they take over. It counts the switches, and each character has the same colour down the page.\n- Outline: + Plot thread is at the top now. Threads shows just your chapters and their plot threads in full colour, so you can see the whole book at once.\n- Plot threads: mark a chapter with a tap, with or without a note. A thread's heading also says how many chapters running it's been in.\n- When two devices change a book before syncing, plot threads and points of view from both are kept, and Compare brings them in.\n- When two saves of a chapter happen at the same moment, the newest is always the one kept.\n- Insights and the Outline show the same name for a chapter's point of view.\n- The \"Not recording\" reminder and its red border show on iPads again. Where Unwip can't record the screen itself, tap I'm recording once your own recorder is running.\n- Behind-the-scenes infrastructure work.";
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
