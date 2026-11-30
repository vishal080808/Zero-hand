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

## Publish to GitHub

This workspace is a Git repository on `main`. To push to a new empty GitHub
repo:

```powershell
.\scripts\push_to_github.ps1 -RepoUrl "https://github.com/<you>/<repo>.git"
```
