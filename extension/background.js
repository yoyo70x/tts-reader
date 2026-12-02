// TTS Reader - background service worker.
// Builds the context menus, injects the reader into normal pages, and falls
// back to a standalone reader window for pages that refuse script injection
// (built-in PDF viewer, chrome:// pages, the Web Store, ...).

var MENU_READ = 'tts-read-selection';
var MENU_STOP = 'tts-stop-reading';
var INJECT_FILES = ['tts-core.js', 'tts-ui.js', 'content.js'];

chrome.runtime.onInstalled.addListener(function () {
  chrome.contextMenus.removeAll(function () {
    chrome.contextMenus.create({
      id: MENU_READ,
      title: 'Read selection aloud',
      contexts: ['selection']
    });
    chrome.contextMenus.create({
      id: MENU_STOP,
      title: 'Stop reading',
      contexts: ['selection', 'page']
    });
  });
});

function getSettings() {
  return chrome.storage.local.get(['voice', 'rate']).then(function (s) {
    return {
      voice: s.voice || '',
      rate: Number(s.rate) || 1
    };
  });
}

chrome.contextMenus.onClicked.addListener(function (info, tab) {
  if (!tab || tab.id == null) return;

  if (info.menuItemId === MENU_STOP) {
    chrome.tabs
      .sendMessage(tab.id, { type: 'tts:stop' })
      .catch(function () {});
    return;
  }

  if (info.menuItemId !== MENU_READ) return;

  var text = String(info.selectionText || '').replace(/\s+/g, ' ').trim();
  if (!text) return;

  getSettings().then(function (settings) {
    readInTab(tab, text, settings);
  });
});

function readInTab(tab, text, settings) {
  chrome.scripting
    .executeScript({
      target: { tabId: tab.id },
      files: INJECT_FILES
    })
    .then(function () {
      return chrome.tabs.sendMessage(tab.id, {
        type: 'tts:read',
        text: text,
        settings: settings
      });
    })
    .then(function (res) {
      if (!res || !res.ok) throw new Error('content script did not accept');
    })
    .catch(function () {
      // PDF viewer / restricted origin: show the selection in our own window.
      openReaderWindow(text, settings);
    });
}

function openReaderWindow(text, settings) {
  var url = chrome.runtime.getURL('reader.html');
  chrome.storage.local
    .set({ pending: { text: text, settings: settings, ts: Date.now() } })
    .then(function () {
      return chrome.windows.getAll({ populate: true, windowTypes: ['popup'] });
    })
    .then(function (wins) {
      for (var i = 0; i < wins.length; i++) {
        var tabs = wins[i].tabs || [];
        for (var j = 0; j < tabs.length; j++) {
          if (tabs[j].url === url) {
            chrome.windows.update(wins[i].id, { focused: true });
            return;
          }
        }
      }
      return chrome.windows.create({
        url: url,
        type: 'popup',
        width: 480,
        height: 640
      });
    })
    .catch(function () {});
}
