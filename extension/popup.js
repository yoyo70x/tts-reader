// TTS Reader - toolbar popup: choose voice and speed, or stop playback.

(function () {
  'use strict';

  var voiceSel = document.getElementById('voice');
  var rateSel = document.getElementById('rate');
  var stopBtn = document.getElementById('stop');
  var applyBtn = document.getElementById('apply');

  var voices = [];
  var savedVoice = '';
  var savedRate = 1;

  chrome.storage.local.get(['voice', 'rate']).then(function (s) {
    savedVoice = s.voice || '';
    savedRate = Number(s.rate) || 1;
    rateSel.value = String(savedRate);
    fillVoices();
  });

  function getVoices() {
    try {
      return speechSynthesis.getVoices() || [];
    } catch (e) {
      return [];
    }
  }

  function fillVoices() {
    voices = getVoices();
    voiceSel.textContent = '';

    var placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = voices.length
      ? 'Default (browser choice)'
      : 'Loading voices...';
    voiceSel.appendChild(placeholder);

    for (var i = 0; i < voices.length; i++) {
      var opt = document.createElement('option');
      opt.value = voices[i].name;
      var label = voices[i].name;
      if (voices[i].lang) label += ' (' + voices[i].lang + ')';
      opt.textContent = label;
      voiceSel.appendChild(opt);
    }

    if (savedVoice) voiceSel.value = savedVoice;
  }

  // Voices load asynchronously in Chrome.
  if (!voices.length) {
    setTimeout(fillVoices, 120);
    setTimeout(fillVoices, 600);
    try {
      speechSynthesis.onvoiceschanged = fillVoices;
    } catch (e) {}
  }

  applyBtn.addEventListener('click', function () {
    chrome.storage.local
      .set({ voice: voiceSel.value, rate: Number(rateSel.value) || 1 })
      .then(function () {
        applyBtn.textContent = 'Saved';
        setTimeout(function () {
          applyBtn.textContent = 'Save';
        }, 900);
      });
  });

  stopBtn.addEventListener('click', function () {
    chrome.tabs.query({ active: true, currentWindow: true }).then(function (tabs) {
      var tab = tabs && tabs[0];
      if (tab && tab.id != null) {
        chrome.tabs
          .sendMessage(tab.id, { type: 'tts:stop' })
          .catch(function () {});
      }
      stopBtn.textContent = 'Stopped';
      setTimeout(function () {
        stopBtn.textContent = 'Stop';
      }, 900);
    });
  });
})();
