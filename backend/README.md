# ZeroHand backend

FastAPI backend for hands-free ambulance-to-ER clinical handover.

## Run locally

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate          # Windows PowerShell
pip install -r requirements.txt
cp .env.example .env            # then add API keys (optional)
uvicorn main:app --reload --port 8000
```

API docs: <http://localhost:8000/docs>

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Liveness + configured providers |
| `POST` | `/api/transcribe` | Audio upload (`webm`/`wav`/`mp3`), optional `siren_filter` |
| `POST` | `/api/extract` | Extract clinical fields, apply rules, broadcast update |
| `GET` | `/api/cases/{case_id}` | Live card, transcript history, sync log, audit log |
| `GET` | `/api/hospitals` | Bengaluru trauma-centre registry |
| `POST` | `/api/hospitals/{case_id}/select/{hospital_id}` | Confirm receiving facility |
| `POST` | `/api/sync/batch` | Deduplicate + merge offline `SyncPacket`s |
| `GET` | `/api/cases/{case_id}/mlc` | Medico-legal summary with SHA-256 integrity hash |
| `POST` | `/api/tts` | Sarvam Bulbul earpiece prompt (base64 WAV) |
| `WS` | `/ws/er/{case_id}` | Live TraumaCard updates for the ER desk |

## Provider fallbacks

- **Transcription:** Sarvam Saaras v3 → Groq Whisper large-v3-turbo → deterministic offline demo transcript.
- **Extraction:** Groq `openai/gpt-oss-120b` (`response_format=json_object`) → offline Tanglish/Kanglish/Hinglish regex parser.
- **TTS:** Sarvam Bulbul v3 → `null` audio with `fallback: "window.speechSynthesis"`.

No endpoint fails because an API key is missing or a provider is rate-limited.

## Verification

```bash
python -m py_compile main.py schemas.py state.py config.py utils.py services/*.py
python smoke_test.py
```
