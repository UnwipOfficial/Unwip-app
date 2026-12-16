window.UNWIP_VERSION = "0.48.47";
window.UNWIP_LATEST_NOTES = "# 0.48.47\n\n- Typing unwip.app into a browser for the first time now shows the website. If you already use Unwip in your browser, nothing changes.\n- Report a problem \u203a Email it now goes to support@unwip.app, Unwip's new support address.\n- Simpler wording in About Unwip and on the privacy page about what Unwip keeps, which is nothing about you.\n- The privacy page now names Cloudflare (it answers when your device looks up unwip.app, and passes on email sent to support@unwip.app) and Porkbun (getunwip.com sends you on to unwip.app).\n- The privacy page now lists everything Report a problem fills in, and covers spell check on Windows, Send to Google Docs and dictation on Android.\n- The web version no longer listens for books handed over from the old address. Everyone has moved, and the old page is gone.\n- Behind-the-scenes infrastructure work.";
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
