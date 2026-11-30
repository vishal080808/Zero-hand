# ZeroHand frontend

`src/services/api.ts` is the drop-in API client for your existing React + TypeScript app.

- Reads `VITE_API_URL` (defaults to `http://localhost:8000`).
- Calls `/api/transcribe`, `/api/extract`, `/api/hospitals`, `/api/sync/batch`, `/api/cases/{id}/mlc`, `/api/tts` and `/ws/er/{case_id}`.
- Falls back to deterministic in-browser behaviour when the backend is offline, so the UI keeps working.
- Exposes both named functions and a default `api` object.

The remaining files are a minimal Vite shell used only to verify `npm run build`.
To use this with your own app, copy `src/services/api.ts` into your repository's
`src/services/` directory (or clone your repo into this `frontend/` folder and keep
this file). Set `VITE_API_URL` in your `.env` if the backend is not on port 8000.
