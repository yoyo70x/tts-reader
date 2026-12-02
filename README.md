# TTS Reader

A tiny local web app that reads text aloud with Microsoft Edge neural voices and
highlights each word in real time as it is spoken.

Paste text → pick a voice and speed → press **Play**. The spoken text appears
below, word by word, with the currently spoken word lit up in green and
auto-scrolled into view.

## Requirements

- Python 3.14 (a project-local virtualenv is used)
- Internet access — synthesis runs on Microsoft's servers
  (`wss://speech.platform.bing.com`). This app is **not** usable offline.

## Install

```bash
cd ~/tts-reader
python -m venv .venv
.venv/bin/pip install edge-tts fastapi uvicorn
```

## Run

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

## Voices and speeds

| Voices | Speeds |
| --- | --- |
| `en-US-AndrewMultilingualNeural` | `-10%` |
| `en-US-AvaMultilingualNeural` | `-4%` |
| `en-US-BrianMultilingualNeural` | `+0%` |
| `en-US-EmmaMultilingualNeural` | `+10%` |
| `hi-IN-MadhurNeural` | |
| `hi-IN-SwaraNeural` | |

## API

### `GET /`

Returns the single-page UI (HTML + CSS + JS, no build step, no frontend deps).

### `POST /tts`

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

## How the word highlighting works

1. The browser decodes the base64 MP3 into a `Blob` and plays it via `<audio>`.
2. A `requestAnimationFrame` loop reads `audio.currentTime * 1000` and finds the
   word whose `[offset, offset + duration)` window contains that timestamp.
3. The matching `<span class="word">` gets `.active`; the previous one is
   cleared. The active word is scrolled into view when it leaves the viewport.

There is no audio clock drift because the highlight is driven directly by the
media element's own clock — no separate timer to keep in sync.

## Files

| File | Purpose |
| --- | --- |
| `reader.py` | FastAPI app: `GET /`, `POST /tts`, and the whole UI as a Python string |
| `shims.py` | Import-time memory shims (see below) |
| `start.sh` | Launcher — starts uvicorn on `127.0.0.1:8080` |

## Memory budget (`shims.py`)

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

## Known limitations

- Requires internet; Microsoft may rate-limit or transiently drop the WebSocket
  (`ConnectionClosedBeforeAudio`, close code 1006). Retrying usually works.
- Only the six voices and four speeds listed above are exposed.
- The MP3 is base64-encoded into the JSON response, so long texts mean large
  payloads.
