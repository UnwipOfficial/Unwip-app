window.UNWIP_VERSION = "0.48.41";
window.UNWIP_LATEST_NOTES = "# 0.48.41\n\n- Unwip is no longer labelled beta. It's free until launch, then a one-time purchase.\n- Your own server (WebDAV) is ready for everyone: Settings \u203a Where your books live \u203a Other ways to sync. Nextcloud, ownCloud and other WebDAV servers, on iPhone, iPad and the web version. The address must start with https://.\n- On an iPhone or iPad, pull down from the top of the main screen or the binder to sync now, like refreshing in other apps. It does the same as tapping the Sync button.\n- Your own server: a chapter added on one device while another device is typing no longer drops out of the chapter list. The book's chapter list is now combined from both devices, and you're only asked to compare when both changed the same thing. Each device's words-written-today count is kept too.\n- Dropbox and your own server: if the connection drops part-way through a sync, the open book now picks up what had already come in. Before, a chapter added on another device could drop out of the chapter list when this device saved next (its words were kept, but out of sight).\n- PC and Mac: when your books are in a folder another app keeps in step (Nextcloud, ownCloud, Syncthing), Build pieces and your shared settings now live beside the books too, so that app carries them to your other computers. Syncthing's copies of the shared settings are now merged like Dropbox's.\n- PC and Mac: if Dropbox is also on the computer, it still hears which service this computer now uses, so a phone or iPad on Dropbox knows it moved.\n- Fixed a rare problem when opening a chapter: if Unwip saved at the exact moment a chapter was opening (sync, for example), the chapter you'd just left could be saved over the one you were opening.\n- If one book's file is damaged, your other books still show on the main screen, and the damaged book says so and opens Backups instead of saying it was deleted. A book file with an invisible mark at the start (some editors and sync tools add one) now opens normally.\n- If a chapter opens empty when it had words, Unwip tells you and points you to Snapshots and Backups.\n- Two books whose names differ only in capital letters now get separate folders, so Dropbox can't mix them up.\n- Licence keys can now be Founder keys, as well as beta tester and purchased keys.\n- Help has new topics on syncing with your own server, with Nextcloud, ownCloud or Syncthing on a PC or Mac, and on Your devices. The privacy policy now covers your own server.\n- Getting started on the web version now mentions Dropbox only, the setup screen calls Snapshots the clock button, and the \"Used Unwip at the old address?\" strip is gone.\n- Groundwork for launch, switched off: Unwip accounts, the free trial for the App Store version, and Dropbox and your own server inside the App Store app. Nothing changes in this version for anyone.";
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
