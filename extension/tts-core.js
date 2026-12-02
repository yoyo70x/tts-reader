// TTS Reader - shared speech engine.
// Loaded by both the content script (injected into pages) and reader.html.
// Depends on the browser Web Speech API (speechSynthesis).

globalThis.TTSReader = (function () {
  'use strict';

  // Keep each utterance short: Chromium drops utterances longer than ~15s.
  var CHUNK_CHARS = 160;

  function tokenize(text) {
    var out = [];
    var re = /\S+/g;
    var m;
    while ((m = re.exec(text)) !== null) {
      out.push({ text: m[0], start: m.index, end: m.index + m[0].length });
    }
    return out;
  }

  // Split the token list into groups whose text span is <= maxLen chars.
  // Each group carries `base`, the absolute char offset of its first token,
  // so boundary events (which are relative to the utterance) can be mapped
  // back onto the full text.
  function groupTokens(tokens, maxLen) {
    var groups = [];
    if (!tokens.length) return groups;
    var s = 0;
    for (var i = 1; i < tokens.length; i++) {
      if (tokens[i].end - tokens[s].start > maxLen) {
        groups.push({ first: s, last: i - 1, base: tokens[s].start });
        s = i;
      }
    }
    groups.push({ first: s, last: tokens.length - 1, base: tokens[s].start });
    return groups;
  }

  function getVoices() {
    try {
      return speechSynthesis.getVoices() || [];
    } catch (e) {
      return [];
    }
  }

  function pickVoice(voices, name) {
    if (!voices.length) return null;
    if (name) {
      for (var i = 0; i < voices.length; i++) {
        if (voices[i].name === name) return voices[i];
      }
    }
    for (var j = 0; j < voices.length; j++) {
      if (/^en[-_]/i.test(voices[j].lang)) return voices[j];
    }
    return voices[0];
  }

  function indexFor(tokens, charIndex) {
    for (var i = 0; i < tokens.length; i++) {
      if (charIndex >= tokens[i].start && charIndex < tokens[i].end) return i;
    }
    for (var k = tokens.length - 1; k >= 0; k--) {
      if (charIndex >= tokens[k].end) return k;
    }
    return -1;
  }

  // opts: { render(tokens), active(index), state(name) }
  function Controller(opts) {
    this.opts = opts;
    this.tokens = [];
    this.groups = [];
    this.active = -1;
    this.speaking = false;
    this.gotBoundary = false;
    this.chunkIndex = 0;
    this.base = 0;
    this.text = '';
    this.estTimers = [];
    this.nextTimer = 0;
  }

  Controller.prototype.speak = function (text, settings) {
    this.stop();
    settings = settings || {};
    this.text = String(text || '');
    this.rate = Number(settings.rate) || 1;
    this.voiceName = settings.voice || '';
    this.tokens = tokenize(this.text);
    if (!this.tokens.length) {
      this.opts.state('empty');
      return;
    }
    this.groups = groupTokens(this.tokens, CHUNK_CHARS);
    this.active = -1;
    this.gotBoundary = false;
    this.chunkIndex = 0;
    this.speaking = true;
    this.opts.render(this.tokens);
    this.opts.active(-1);
    this.opts.state('speaking');
    this.startChunk();
  };

  Controller.prototype.startChunk = function () {
    if (!this.speaking) return;
    if (this.chunkIndex >= this.groups.length) {
      this.speaking = false;
      this.opts.state('done');
      return;
    }
    var self = this;
    var g = this.groups[this.chunkIndex];
    this.base = g.base;
    var chunkText = this.text.slice(
      this.tokens[g.first].start,
      this.tokens[g.last].end
    );

    var u = new SpeechSynthesisUtterance(chunkText);
    var v = pickVoice(getVoices(), this.voiceName);
    if (v) {
      u.voice = v;
      u.lang = v.lang;
    }
    u.rate = this.rate;

    u.onboundary = function (e) {
      if (!self.speaking) return;
      var name = e && e.name;
      if (name && name !== 'word') return;
      self.gotBoundary = true;
      self.clearEstimator();
      self.setActive(indexFor(self.tokens, self.base + (e.charIndex || 0)));
    };

    u.onstart = function () {
      self.scheduleEstimator();
    };

    u.onend = function () {
      if (!self.speaking) return;
      self.clearEstimator();
      self.chunkIndex++;
      self.nextTimer = setTimeout(function () {
        self.startChunk();
      }, 60);
    };

    u.onerror = function (ev) {
      // 'interrupted'/'canceled' are raised by our own stop() call.
      if (!self.speaking) return;
      if (ev && (ev.error === 'interrupted' || ev.error === 'canceled')) return;
      self.clearEstimator();
      self.chunkIndex++;
      self.nextTimer = setTimeout(function () {
        self.startChunk();
      }, 60);
    };

    try {
      speechSynthesis.speak(u);
    } catch (e) {
      this.opts.state('error');
      this.speaking = false;
    }
  };

  // Some Chromium builds fire no boundary events at all. After a grace
  // period, drive the highlight from a rough per-word estimate instead.
  Controller.prototype.scheduleEstimator = function () {
    var self = this;
    this.clearEstimator();
    if (this.gotBoundary) return;
    var t = setTimeout(function () {
      if (!self.speaking || self.gotBoundary) return;
      self.runEstimator();
    }, 700);
    this.estTimers.push(t);
  };

  Controller.prototype.runEstimator = function () {
    var self = this;
    var g = this.groups[this.chunkIndex];
    if (!g) return;
    var acc = 0;
    var rate = this.rate;
    for (var i = g.first; i <= g.last; i++) {
      var w = this.tokens[i];
      acc += (70 + w.text.length * 55) / rate;
      (function (idx, delay) {
        var t = setTimeout(function () {
          if (!self.speaking || self.gotBoundary) return;
          self.setActive(idx);
        }, delay);
        self.estTimers.push(t);
      })(i, acc);
    }
  };

  Controller.prototype.clearEstimator = function () {
    for (var i = 0; i < this.estTimers.length; i++) clearTimeout(this.estTimers[i]);
    this.estTimers = [];
  };

  Controller.prototype.setActive = function (i) {
    if (i === this.active) return;
    this.active = i;
    this.opts.active(i);
  };

  Controller.prototype.stop = function () {
    this.speaking = false;
    this.clearEstimator();
    clearTimeout(this.nextTimer);
    this.nextTimer = 0;
    try {
      speechSynthesis.cancel();
    } catch (e) {}
    this.active = -1;
    this.tokens = [];
    this.groups = [];
    this.chunkIndex = 0;
    this.opts.render([]);
    this.opts.active(-1);
    this.opts.state('idle');
  };

  Controller.prototype.isSpeaking = function () {
    return this.speaking;
  };

  return {
    tokenize: tokenize,
    groupTokens: groupTokens,
    pickVoice: pickVoice,
    getVoices: getVoices,
    Controller: Controller
  };
})();
