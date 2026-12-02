import base64

import shims

shims.install_all()

import edge_tts
from fastapi import FastAPI
from fastapi.responses import HTMLResponse, JSONResponse
from pydantic import BaseModel

app = FastAPI(
    title="TTS Reader",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

VOICES = [
    "en-US-AndrewMultilingualNeural",
    "en-US-AvaMultilingualNeural",
    "en-US-BrianMultilingualNeural",
    "en-US-EmmaMultilingualNeural",
    "hi-IN-MadhurNeural",
    "hi-IN-SwaraNeural",
]
RATES = ["-10%", "-4%", "+0%", "+10%"]


class TTSRequest(BaseModel):
    text: str
    voice: str = "en-US-AndrewMultilingualNeural"
    rate: str = "+0%"


@app.get("/", response_class=HTMLResponse)
async def index() -> str:
    return PAGE


@app.post("/tts")
async def tts(req: TTSRequest) -> JSONResponse:
    text = req.text.strip()
    if not text:
        return JSONResponse({"error": "empty text"}, status_code=400)
    voice = req.voice if req.voice in VOICES else VOICES[0]
    rate = req.rate if req.rate in RATES else "+0%"

    communicate = edge_tts.Communicate(text, voice, rate=rate, boundary="WordBoundary")
    audio = bytearray()
    words = []
    async for chunk in communicate.stream():
        if chunk["type"] == "audio":
            audio.extend(chunk["data"])
        elif chunk["type"] == "WordBoundary":
            words.append(
                {
                    "text": chunk["text"],
                    "offset": chunk["offset"] / 10000.0,
                    "duration": chunk["duration"] / 10000.0,
                }
            )

    if not audio:
        return JSONResponse({"error": "no audio generated"}, status_code=502)

    return JSONResponse(
        {
            "mime": "audio/mpeg",
            "audio": base64.b64encode(bytes(audio)).decode("ascii"),
            "words": words,
        }
    )


PAGE = r"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TTS Reader</title>
<style>
  :root{
    --bg:#0d1117;
    --card:#161b22;
    --border:#30363d;
    --fg:#c9d1d9;
    --muted:#8b949e;
    --accent:#238636;
  }
  *{box-sizing:border-box}
  body{
    margin:0;background:var(--bg);color:var(--fg);
    font-family:ui-sans-serif,system-ui,"Segoe UI",Helvetica,Arial,sans-serif;
    min-height:100vh;display:flex;justify-content:center;padding:32px 16px;
  }
  .wrap{width:100%;max-width:840px}
  h1{font-size:18px;font-weight:600;margin:0 0 20px;color:#f0f6fc;letter-spacing:.3px}
  .card{
    background:var(--card);border:1px solid var(--border);
    border-radius:8px;padding:16px;margin-bottom:16px;
  }
  textarea{
    width:100%;min-height:130px;resize:vertical;background:#0d1117;
    color:var(--fg);border:1px solid var(--border);border-radius:6px;
    padding:12px;font:14px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;
  }
  textarea:focus{outline:none;border-color:var(--accent)}
  .row{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end}
  label{display:block;font-size:12px;color:var(--muted);margin-bottom:6px}
  select{
    background:#0d1117;color:var(--fg);border:1px solid var(--border);
    border-radius:6px;padding:8px 10px;font-size:13px;min-width:150px;
  }
  select:focus{outline:none;border-color:var(--accent)}
  .grow{flex:1;min-width:220px}
  button{
    background:#21262d;color:var(--fg);border:1px solid var(--border);
    border-radius:6px;padding:9px 18px;font-size:13px;cursor:pointer;
  }
  button:hover:not(:disabled){background:#30363d;border-color:#8b949e}
  button:disabled{opacity:.45;cursor:not-allowed}
  button.primary{background:var(--accent);border-color:#2ea043;color:#fff;font-weight:600}
  button.primary:hover:not(:disabled){background:#2ea043}
  .status{font-size:12px;color:var(--muted);margin-top:12px;min-height:16px}
  #reader{
    font-size:19px;line-height:2.05;color:#8b949e;
    max-height:45vh;overflow-y:auto;padding:4px 2px;
  }
  #reader.idle{color:#484f58;font-size:15px;font-style:italic}
  .word{
    padding:2px 3px;border-radius:4px;transition:background-color .08s linear,color .08s linear;
    display:inline-block;
  }
  .word.active{background:var(--accent);color:#fff;font-weight:600}
  .hidden{display:none}
</style>
</head>
<body>
<div class="wrap">
  <h1>TTS Reader</h1>

  <div class="card">
    <textarea id="text" placeholder="Paste text here...">The quick brown fox jumps over the lazy dog. Reading aloud makes any text easier to follow word by word.</textarea>
  </div>

  <div class="card">
    <div class="row">
      <div>
        <label for="voice">Voice</label>
        <select id="voice">
          <option>en-US-AndrewMultilingualNeural</option>
          <option>en-US-AvaMultilingualNeural</option>
          <option>en-US-BrianMultilingualNeural</option>
          <option>en-US-EmmaMultilingualNeural</option>
          <option>hi-IN-MadhurNeural</option>
          <option>hi-IN-SwaraNeural</option>
        </select>
      </div>
      <div>
        <label for="rate">Speed</label>
        <select id="rate">
          <option>-10%</option>
          <option>-4%</option>
          <option selected>+0%</option>
          <option>+10%</option>
        </select>
      </div>
      <div class="row" style="gap:8px">
        <button id="play" class="primary">Play</button>
        <button id="toggle" disabled>Pause</button>
      </div>
    </div>
    <div class="status" id="status">Ready.</div>
  </div>

  <div class="card">
    <div id="reader" class="idle">Speech output will appear here, highlighted word by word.</div>
  </div>
</div>

<audio id="audio" preload="auto"></audio>

<script>
const $ = id => document.getElementById(id);
const textEl = $('text'), voiceEl = $('voice'), rateEl = $('rate');
const playBtn = $('play'), toggleBtn = $('toggle'), statusEl = $('status');
const readerEl = $('reader'), audio = $('audio');

let spans = [], timings = [], rafId = 0, playing = false, lastIndex = -1;

function setStatus(s){ statusEl.textContent = s; }

function toSpans(words){
  const raw = textEl.value.trim().split(/\s+/).filter(Boolean);
  const use = raw.length === words.length ? raw : words.map(w => w.text);
  readerEl.classList.remove('idle');
  readerEl.innerHTML = '';
  spans = []; timings = words; lastIndex = -1;
  use.forEach((w, i) => {
    const s = document.createElement('span');
    s.className = 'word';
    s.textContent = w;
    readerEl.appendChild(s);
    readerEl.appendChild(document.createTextNode(' '));
    spans.push(s);
  });
}

function highlight(t){
  let idx = -1;
  for (let i = 0; i < timings.length; i++){
    if (t >= timings[i].offset && t < timings[i].offset + timings[i].duration){ idx = i; break; }
  }
  if (idx === -1){
    for (let i = timings.length - 1; i >= 0; i--){
      if (t >= timings[i].offset){ idx = t < timings[i].offset + timings[i].duration + 120 ? i : -1; break; }
    }
  }
  if (idx === lastIndex) return;
  if (lastIndex >= 0 && spans[lastIndex]) spans[lastIndex].classList.remove('active');
  if (idx >= 0 && spans[idx]){
    spans[idx].classList.add('active');
    const el = spans[idx];
    const r = el.getBoundingClientRect();
    if (r.top < 80 || r.bottom > innerHeight - 40)
      el.scrollIntoView({block:'center', behavior:'smooth'});
  }
  lastIndex = idx;
}

function tick(){
  highlight(audio.currentTime * 1000);
  rafId = requestAnimationFrame(tick);
}

function stopLoop(){
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
  if (lastIndex >= 0 && spans[lastIndex]) spans[lastIndex].classList.remove('active');
  lastIndex = -1;
}

playBtn.addEventListener('click', async () => {
  const text = textEl.value.trim();
  if (!text){ setStatus('Nothing to read.'); return; }
  playBtn.disabled = true; toggleBtn.disabled = true;
  setStatus('Synthesizing...');
  try {
    const res = await fetch('/tts', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({text, voice: voiceEl.value, rate: rateEl.value})
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    const bytes = Uint8Array.from(atob(data.audio), c => c.charCodeAt(0));
    audio.src = URL.createObjectURL(new Blob([bytes], {type: data.mime || 'audio/mpeg'}));
    toSpans(data.words || []);
    setStatus(`Ready: ${(bytes.length/1024).toFixed(1)} KB audio, ${(data.words||[]).length} words.`);
    await audio.play();
    playing = true;
    toggleBtn.disabled = false;
    toggleBtn.textContent = 'Pause';
    stopLoop(); rafId = requestAnimationFrame(tick);
  } catch(e){
    setStatus('Error: ' + e.message);
    playBtn.disabled = false;
  }
});

toggleBtn.addEventListener('click', () => {
  if (playing){
    audio.pause(); playing = false;
    toggleBtn.textContent = 'Resume';
    setStatus('Paused.');
  } else {
    audio.play();
    playing = true;
    toggleBtn.textContent = 'Pause';
    setStatus('Playing...');
  }
});

audio.addEventListener('ended', () => {
  playing = false;
  stopLoop();
  toggleBtn.disabled = true;
  toggleBtn.textContent = 'Pause';
  playBtn.disabled = false;
  setStatus('Done.');
});
</script>
</body>
</html>
"""
