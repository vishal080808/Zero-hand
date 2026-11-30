# ZeroHand

Voice-first, hands-free ambulance-to-ER clinical handover platform.

- `backend/` — FastAPI service (Python 3.11+). See [backend/README.md](backend/README.md).
- `frontend/` — your React + TypeScript + Tailwind app, wired to the backend via `src/services/api.ts`. See [frontend/README.md](frontend/README.md).

## Quick start

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

```bash
cd frontend
npm install
npm run dev
```

Copy `frontend/.env.example` to `frontend/.env` and set `VITE_API_URL` if the
backend is not running on `http://localhost:8000`.

API keys are optional: without them the backend uses deterministic offline
fallbacks for transcription, extraction and TTS. The frontend also keeps its
local parser, offline queue and browser speech synthesis when the backend is
unreachable.

## Hackathon features

- **Voice-first capture** — Web Speech API mic input, audio upload to Sarvam/Groq
  STT, siren noise filter, waveform monitor and code-mixed parsing.
- **Scene GPS fix** — `Use my location` reads the current coordinates, adds a
  keyless best-effort place label, and embeds the fix into packets and the MLC
  receipt. Location and mic audio stay on-device.
- **Judge demo** — `Run 20s demo` walks through permissions, voice capture,
  trauma card, diversion routing, transmission and the medico-legal receipt.
- **Offline-first** — sub-2 KB packet queue with dedupe and batch flush when the
  backend returns; PWA install prompt and offline app shell via service worker.
- **Clinical safety** — severity engine, missing-critical-check audio prompt,
  capacity-aware diversion, nurse sign-off and SHA-256 MLC integrity hash.
- **Live ER desk** — WebSocket trauma-card feed with polling fallback and a
  paramedic / ER role switch.

> Geolocation and microphone APIs require `https://` or `localhost`.

## Publish to GitHub

This workspace is a Git repository on `main`. To push to a new empty GitHub
repo:

```powershell
.\scripts\push_to_github.ps1 -RepoUrl "https://github.com/<you>/<repo>.git"
```
