// TTS Reader - content script.
// Injected on demand by background.js (activeTab), never declared in the
// manifest, so no <all_urls> host permission is requested.

if (!globalThis.__ttsReaderContentInstalled) {
  globalThis.__ttsReaderContentInstalled = true;

  chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
    try {
      if (msg && msg.type === 'tts:read') {
        globalThis.TTSUI.open(msg.text, msg.settings || {});
        sendResponse({ ok: true });
      } else if (msg && msg.type === 'tts:stop') {
        globalThis.TTSUI.stop();
        sendResponse({ ok: true });
      } else {
        sendResponse({ ok: false, error: 'unknown message' });
      }
    } catch (e) {
      sendResponse({ ok: false, error: String(e) });
    }
    return false;
  });
}
