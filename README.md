# TTS Reader

Two independent read-aloud tools in one repository. They share the same idea
(hear the text, watch each word light up green as it is spoken) but nothing
else — no shared code, no shared runtime.

| | Web app | Browser extension |
| --- | --- | --- |
| Path | repo root (`reader.py`) | `extension/` |
| Reads | text you paste into the page | the selection you make on any page, including PDFs |
| Voice engine | Microsoft Edge neural voices (server-side, needs internet) | the browser/OS voices already installed on your machine |
| Trigger | **Play** button | right-click → **Read selection aloud** |
| Needs a server | yes (`./start.sh`) | no — it is a plain MV3 extension |

## Web app

Paste text → pick a voice and speed → press **Play**. The spoken text appears
below, word by word, with the currently spoken word lit up in green and
auto-scrolled into view.

### Requirements

- Python 3.14 (a project-local virtualenv is used)
- Internet access — synthesis runs on Microsoft's servers
  (`wss://speech.platform.bing.com`). This app is **not** usable offline.

### Install

```bash
cd ~/tts-reader
python -m venv .venv
.venv/bin/pip install edge-tts fastapi uvicorn
```

### Run

```bash
./start.sh
```

Then open <http://127.0.0.1:8080>.

`start.sh` just activates the venv and runs:

```
uvicorn reader:app --host 127.0.0.1 --port 8080
```

To restart it:

```bash
python /path/to/kill_srv.py   # or kill the uvicorn process manually
./start.sh
```

### Voices and speeds

| Voices | Speeds |
| --- | --- |
| `en-US-AndrewMultilingualNeural` | `-10%` |
| `en-US-AvaMultilingualNeural` | `-4%` |
| `en-US-BrianMultilingualNeural` | `+0%` |
| `en-US-EmmaMultilingualNeural` | `+10%` |
| `hi-IN-MadhurNeural` | |
| `hi-IN-SwaraNeural` | |

### API

#### `GET /`

Returns the single-page UI (HTML + CSS + JS, no build step, no frontend deps).

#### `POST /tts`

Request:

```json
{ "text": "Hello friends.", "voice": "en-US-AvaMultilingualNeural", "rate": "+0%" }
```

Response:

```json
{
  "mime": "audio/mpeg",
  "audio": "<base64-encoded MP3>",
  "words": [ { "text": "Hello", "offset": 100.0, "duration": 262.5 } ]
}
```

`offset` and `duration` are milliseconds, derived from Edge TTS's
`WordBoundary` events (100-nanosecond ticks ÷ 10000).

Errors: `400` empty text, `502` service returned no audio, `500` upstream
connection failure.

### How the word highlighting works

1. The browser decodes the base64 MP3 into a `Blob` and plays it via `<audio>`.
2. A `requestAnimationFrame` loop reads `audio.currentTime * 1000` and finds the
   word whose `[offset, offset + duration)` window contains that timestamp.
3. The matching `<span class="word">` gets `.active`; the previous one is
   cleared. The active word is scrolled into view when it leaves the viewport.

There is no audio clock drift because the highlight is driven directly by the
media element's own clock — no separate timer to keep in sync.

### Files

| File | Purpose |
| --- | --- |
| `reader.py` | FastAPI app: `GET /`, `POST /tts`, and the whole UI as a Python string |
| `shims.py` | Import-time memory shims (see below) |
| `start.sh` | Launcher — starts uvicorn on `127.0.0.1:8080` |

### Memory budget (`shims.py`)

The whole stack must stay under 60 MB RSS. Naively importing
`edge-tts + aiohttp + fastapi + pydantic + uvicorn` lands at ~60 MB idle and
~64 MB after a request. `shims.install_all()` runs **before** any third-party
import and replaces modules this app never exercises with lazy placeholders,
bringing idle RSS to **≈56 MB**.

Each shim swaps a module for a placeholder whose attributes are materialised on
demand, so a wrong assumption costs a normal import instead of an
`AttributeError`:

| Shim | Why it is safe | Saving |
| --- | --- | --- |
| `attr` | aiohttp only uses `attr.s` / `attr.ib` / `attr.evolve` on frozen value objects; `dataclasses` models that exactly | — |
| `urllib.request` | aiohttp only imports `getproxies` / `proxy_bypass`; no proxy in use | — |
| `aiosignal` | Only `aiohttp.tracing` imports it, and only for trace callbacks this app never registers. Also drops the `frozenlist` C extension | **~1.9 MB** |
| `pydantic.v1` | `fastapi._compat` does `from pydantic import v1` for *every* annotation it inspects at route-registration time, purely so `is_pydantic_v1_model_class(...)` can return `False` | **~1.6 MB** |
| `pydantic.json_schema` | Only OpenAPI schema generation reads it, and `openapi_url=None` | ~0.5 MB |
| `fastapi.security` | Only instantiated for `Security()` parameters; this app has none | ~0.3 MB |
| `fastapi.openapi` | Imported eagerly by `applications.py` / `_compat`, executed only when building `/openapi.json`, which is disabled | ~0.3 MB |

Notes:

- `attr` is shimmed with `dataclasses`, so `dataclasses` is loaded either way —
  the shim costs nothing extra (pydantic imports it regardless).
- OpenAPI, Swagger UI and ReDoc are turned off via
  `FastAPI(openapi_url=None, docs_url=None, redoc_url=None)`.
- Do **not** reorder `shims.install_all()` below the third-party imports.

### Known limitations (web app)

- Requires internet; Microsoft may rate-limit or transiently drop the WebSocket
  (`ConnectionClosedBeforeAudio`, close code 1006). Retrying usually works.
- Only the six voices and four speeds listed above are exposed.
- The MP3 is base64-encoded into the JSON response, so long texts mean large
  payloads.

## Browser extension

A separate, standalone MV3 extension for Brave and Chrome. It does **not** use
the web app, its server, `reader.py`, `shims.py` or `edge-tts` — it is a
second, independent implementation that runs entirely inside the browser.

### Install (load unpacked)

1. Open `brave://extensions` (or `chrome://extensions`).
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the `extension/` folder of this repo.
4. Pin the **TTS Reader** icon if you want quick access to the voice settings.

There is no build step and no dependencies — the folder is the extension.

### Use it

1. Select any text on a website **or** inside a PDF.
2. Right-click the selection.
3. Choose **Read selection aloud** (it appears in the normal context menu,
   alongside the browser's own items).
4. A dark panel slides in at the bottom of the page and reads the selection
   word by word, highlighting the current word in green and scrolling it into
   view.

**Stop reading** (also in the context menu, or the **Stop** button) halts
playback. The toolbar icon opens the settings popup: **Voice** (every voice
your browser/OS exposes) and **Speed** (0.5x – 2x), which are saved in
`chrome.storage.local`.

### How it works

| Step | File | What happens |
| --- | --- | --- |
| Menu created | `background.js` | `contextMenus.create` registers `Read selection aloud` (`contexts: ['selection']`) and `Stop reading` |
| You click it | `background.js` | `chrome.scripting.executeScript` injects `tts-core.js`, `tts-ui.js`, `content.js` into the active tab — granted by `activeTab`, so **no host permissions** are needed |
| Message | `content.js` | forwards `{ type: 'tts:read', text, settings }` to the injected reader |
| Read | `tts-core.js` | tokenises the text, splits it into ≤160-character chunks and speaks them one by one with `speechSynthesis` |
| Highlight | `tts-ui.js` | `onboundary` events give the exact character offset of each spoken word; the matching `<span>` is lit up |
| PDF / restricted page | `background.js` → `reader.js` | if injection fails (built-in PDF viewer, `chrome://`, Web Store), the text is handed over via `chrome.storage.local` and shown in a standalone popup window |

Why the chunking: Chromium drops utterances longer than about 15 seconds, so
long selections are split at word boundaries. Each chunk reports its own
absolute base offset, so `onboundary` character indices still map back to the
right word in the full text.

Why no `<all_urls>`: the extension never ships a static content script. It
asks for `contextMenus`, `activeTab`, `scripting` and `storage` only, and
injects the reader at the moment you use it — which is also why the browser
prompts you for permission the first time.

### Extension files

| File | Purpose |
| --- | --- |
| `manifest.json` | MV3 manifest: permissions, service worker, popup, icons |
| `background.js` | Context menus, script injection, fallback reader window |
| `content.js` | Message listener installed into the page on demand |
| `tts-core.js` | Shared speech engine: tokenizer, chunker, `speechSynthesis` controller |
| `tts-ui.js` | Floating reader panel + word-highlight styles |
| `reader.html` / `reader.js` | Standalone reader window for PDFs and restricted pages |
| `popup.html` / `popup.js` | Toolbar popup: voice and speed |
| `icons/` | 16 / 48 / 128 px PNG icons |

### Known limitations (extension)

- Word highlighting needs `speechSynthesis.onboundary`, which most Chromium
  voices provide. If a voice never emits boundary events, a timing estimator
  drives the highlight instead — close, but not sample-accurate.
- Voices come from the browser/OS. They are not the Edge neural voices used by
  the web app, and quality varies by platform.
- The first use in a tab may ask for permission to read that site (that is
  `activeTab` working as intended).
- Chrome's built-in PDF viewer cannot host a content script, so PDF selections
  open in the standalone reader window rather than an inline panel.
- The web app and the extension share nothing: settings in one do not carry
  over to the other.
