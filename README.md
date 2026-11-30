# ZeroHand

Voice-first, hands-free ambulance-to-ER clinical handover platform.

- `backend/` — FastAPI service (Python 3.11+). See [backend/README.md](backend/README.md).
- `frontend/` — React + TypeScript shell with a drop-in `src/services/api.ts` client. See [frontend/README.md](frontend/README.md).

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

API keys are optional: without them the backend uses deterministic offline
fallbacks for transcription, extraction and TTS.

## Publish to GitHub

This workspace is already an initialized Git repository with everything
committed. Create an empty repo on GitHub, then run:

```powershell
.\scripts\push_to_github.ps1 -RepoUrl "https://github.com/<you>/<repo>.git"
```

If you want the existing frontend repo to become `frontend/`, clone it into a
temporary folder, copy its files into `frontend/`, keep
`frontend/src/services/api.ts` from this repo, then commit again.
