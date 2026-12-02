// TTS Reader - floating reader panel (word-by-word highlight).
// Shared by the injected content script and by reader.html.

globalThis.TTSUI = (function () {
  'use strict';

  var CSS = [
    '#tts-reader-panel{',
    'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);',
    'width:min(720px,calc(100vw - 24px));max-height:min(46vh,420px);',
    'display:flex;flex-direction:column;z-index:2147483647;',
    'background:#161b22;border:1px solid #30363d;border-radius:10px;',
    'box-shadow:0 12px 40px rgba(0,0,0,.55);',
    'font-family:ui-sans-serif,system-ui,"Segoe UI",Helvetica,Arial,sans-serif;',
    'color:#c9d1d9;overflow:hidden;margin:0;padding:0;',
    '}',
    '#tts-reader-panel *{box-sizing:border-box}',
    '#tts-reader-panel .tr-bar{',
    'display:flex;align-items:center;gap:10px;padding:9px 12px;',
    'background:#0d1117;border-bottom:1px solid #30363d;flex:0 0 auto;',
    '}',
    '#tts-reader-panel .tr-dot{width:8px;height:8px;border-radius:50%;background:#238636;flex:0 0 auto}',
    '#tts-reader-panel .tr-title{font-size:12px;font-weight:600;color:#f0f6fc;letter-spacing:.3px}',
    '#tts-reader-panel .tr-status{font-size:11px;color:#8b949e;flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '#tts-reader-panel .tr-btn{',
    'background:#21262d;color:#c9d1d9;border:1px solid #30363d;border-radius:6px;',
    'padding:4px 10px;font-size:11px;cursor:pointer;font-family:inherit;',
    '}',
    '#tts-reader-panel .tr-btn:hover{background:#30363d;border-color:#8b949e}',
    '#tts-reader-panel .tr-body{',
    'flex:1 1 auto;overflow-y:auto;padding:12px 14px;scrollbar-width:thin;',
    '}',
    '#tts-reader-panel .tr-text{',
    'font-size:17px;line-height:2;color:#8b949e;white-space:pre-wrap;word-wrap:break-word;',
    '}',
    '#tts-reader-panel .tr-text.tr-empty{font-size:13px;font-style:italic;color:#484f58;line-height:1.6}',
    '#tts-reader-panel .tr-word{',
    'display:inline;padding:2px 3px;border-radius:4px;',
    'transition:background-color .08s linear,color .08s linear;',
    '}',
    '#tts-reader-panel .tr-word.tr-active{background:#238636;color:#fff;font-weight:600}',
    '#tts-reader-panel .tr-hint{font-size:11px;color:#484f58;padding:0 14px 10px;line-height:1.5}'
  ].join('');

  var root = null;
  var els = null;
  var ctrl = null;

  function ensureStyles() {
    if (document.getElementById('tts-reader-style')) return;
    var s = document.createElement('style');
    s.id = 'tts-reader-style';
    s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }

  function build() {
    if (root && document.contains(root)) return root;
    ensureStyles();

    root = document.createElement('div');
    root.id = 'tts-reader-panel';
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', 'TTS Reader');

    var bar = document.createElement('div');
    bar.className = 'tr-bar';

    var dot = document.createElement('span');
    dot.className = 'tr-dot';

    var title = document.createElement('span');
    title.className = 'tr-title';
    title.textContent = 'TTS Reader';

    var status = document.createElement('span');
    status.className = 'tr-status';
    status.textContent = 'Idle';

    var stopBtn = document.createElement('button');
    stopBtn.className = 'tr-btn';
    stopBtn.type = 'button';
    stopBtn.textContent = 'Stop';
    stopBtn.addEventListener('click', function () {
      if (ctrl) ctrl.stop();
    });

    var closeBtn = document.createElement('button');
    closeBtn.className = 'tr-btn';
    closeBtn.type = 'button';
    closeBtn.textContent = 'Close';
    closeBtn.addEventListener('click', close);

    bar.appendChild(dot);
    bar.appendChild(title);
    bar.appendChild(status);
    bar.appendChild(stopBtn);
    bar.appendChild(closeBtn);

    var body = document.createElement('div');
    body.className = 'tr-body';

    var text = document.createElement('div');
    text.className = 'tr-text tr-empty';
    text.textContent = 'Select text on any page, then right-click > "Read selection aloud".';
    body.appendChild(text);

    var hint = document.createElement('div');
    hint.className = 'tr-hint';
    hint.textContent =
      'Uses your browser/OS voices. Pick a different voice or speed from the toolbar icon.';

    root.appendChild(bar);
    root.appendChild(body);
    root.appendChild(hint);
    (document.documentElement || document.body).appendChild(root);

    els = {
      root: root,
      status: status,
      body: body,
      text: text,
      spans: [],
      activeSpan: null
    };

    ctrl = new globalThis.TTSReader.Controller({
      render: render,
      active: setActive,
      state: setState
    });

    return root;
  }

  function render(tokens) {
    if (!els) return;
    els.spans = [];
    els.activeSpan = null;
    els.text.textContent = '';
    if (!tokens.length) {
      els.text.classList.add('tr-empty');
      els.text.textContent = 'Nothing to read.';
      return;
    }
    els.text.classList.remove('tr-empty');
    var frag = document.createDocumentFragment();
    for (var i = 0; i < tokens.length; i++) {
      var s = document.createElement('span');
      s.className = 'tr-word';
      s.textContent = tokens[i].text;
      frag.appendChild(s);
      frag.appendChild(document.createTextNode(' '));
    }
    els.text.appendChild(frag);
    els.spans = els.text.getElementsByClassName('tr-word');
  }

  function setActive(i) {
    if (!els) return;
    if (els.activeSpan) {
      els.activeSpan.classList.remove('tr-active');
      els.activeSpan = null;
    }
    if (i < 0 || !els.spans || i >= els.spans.length) return;
    var s = els.spans[i];
    s.classList.add('tr-active');
    els.activeSpan = s;

    var body = els.body;
    var r = s.getBoundingClientRect();
    var b = body.getBoundingClientRect();
    if (r.top < b.top + 10 || r.bottom > b.bottom - 10) {
      body.scrollTop += r.top - b.top - b.height / 2 + 20;
    }
  }

  function setState(name) {
    if (!els) return;
    var map = {
      idle: 'Idle',
      speaking: 'Reading...',
      done: 'Done.',
      empty: 'Nothing to read.',
      error: 'Speech failed.'
    };
    els.status.textContent = map[name] || name;
  }

  function open(text, settings) {
    build();
    root.style.display = 'flex';
    setState('speaking');
    ctrl.speak(text, settings);
    root.scrollIntoView && root.scrollIntoView({ block: 'nearest' });
  }

  function stop() {
    if (ctrl) ctrl.stop();
  }

  function close() {
    stop();
    if (root && root.parentNode) root.parentNode.removeChild(root);
    root = null;
    els = null;
    ctrl = null;
  }

  function isOpen() {
    return !!(root && document.contains(root));
  }

  return { open: open, stop: stop, close: close, isOpen: isOpen };
})();
