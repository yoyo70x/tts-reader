// TTS Reader - standalone reader window.
// Used when the selection came from a page the extension cannot inject into
// (built-in PDF viewer, chrome:// pages, ...). The payload is handed over
// through chrome.storage so no text has to travel in the URL.

(function () {
  'use strict';

  var fallback =
    'Nothing to read. Select text on a page, then right-click and choose ' +
    '"Read selection aloud".';

  chrome.storage.local
    .get(['pending'])
    .then(function (s) {
      var pending = s.pending;
      if (!pending || !pending.text) {
        showFallback();
        return null;
      }
      // One-shot: never replay a stale payload if the window is reopened.
      return chrome.storage.local.remove('pending').then(function () {
        globalThis.TTSUI.open(pending.text, pending.settings || {});
      });
    })
    .catch(function () {
      showFallback();
    });

  function showFallback() {
    var root = document.createElement('div');
    root.style.cssText =
      'padding:24px;font:14px/1.6 ui-sans-serif,system-ui,sans-serif;color:#8b949e';
    root.textContent = fallback;
    document.body.appendChild(root);
  }
})();
