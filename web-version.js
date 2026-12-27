window.UNWIP_VERSION = "0.48.66";
window.UNWIP_LATEST_NOTES = "# 0.48.66\n\n- Each chapter opens where you left it, on that device. Open one from the list and a faint cursor marks your place; start typing and it carries on from there.\n- Practice pieces from Play sync between your devices. Their words count towards your daily goal, streak and history, and you can replay them.\n- Copy for Royal Road matches the message boxes on your page: colours, corners and side. Use Copy HTML code and paste it into Royal Road's source code view.\n- Sprints: pick Custom under Rounds or Start to type your own number.\n- Add to\u2026 can make a new character, place or thing from the words you've selected.\n- iPhone and iPad: first-line indents stay put while you type, the bottom bar sits right above the keyboard bar, and typing after a comment keeps the space before the next word.\n- System messages: letters land where they should as you type, and text joined to a box no longer keeps its font and colours. The samples in Settings can be read in a dark theme.\n- Letter animations follow a word when it moves down to the next line.\n- The bottom bar is shorter and stays on one line.\n- Timeline threads: events on the same day sit side by side, and the names stay in view.\n- Headings on character, place and item sheets end with a colon.\n- The rune maker fits an upright iPad.\n- Unwip tells you when Dropbox is signed out on your computer.\n- \"Set up Unwip\" goes from the main screen once you've skipped it. It's still in Settings under About Unwip.\n- The Rounds buttons in the sprint window no longer lose their words.\n- Extra backup copies keep books with the same title apart.\n- Behind-the-scenes infrastructure work.";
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
