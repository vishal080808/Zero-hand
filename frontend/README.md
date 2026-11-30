# ZeroHand

Hands-free, voice-first clinical handover from ambulance to ER. Built for 108 and private ambulance crews working in code-mixed Tamil, Kannada, Hindi and English, with a receiving-triage view for hospital staff.

## Setup

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. No API key, account or backend is required — the deterministic parser and all demo flows run in the browser.

```bash
npm run build
```

## What is in the app

- **Live Voice** — real `SpeechRecognition` capture plus a Web Audio `AnalyserNode` amplitude meter. The subtle demo toolbar has a siren high-pass filter toggle, mute control and three word-by-word voice presets so the full workflow can be judged without a microphone.
- **Extraction** — a local regex/keyword parser pulls age, sex, injury mechanism, BP, pulse, SpO2, glucose, AVPU, allergies, location and ETA from code-mixed speech. Missing critical checks trigger an amber earpiece prompt via `speechSynthesis`.
- **Trauma Card** — a 2×3 vitals matrix with abnormal and pending states, per-vital crew confirmation, audio read-back and ER transmission.
- **Hospital Route** — capacity-aware comparison of Bengaluru emergency facilities, a diversion banner when the nearest site lacks CT/ICU/neuro capability, and destination selection that updates ETA everywhere.
- **Handover Log** — offline dead-zone simulation with sub-2 KB compressed micro-packets, staggered re-sync, and a printable medico-legal receipt with JSON copy and nurse sign-off.

## Architecture

```
src/
  components/        Four separated product spaces + navigation shell + UI primitives
  data/facilities.ts Bengaluru facility capacity fixture
  hooks/             Central session store (transcript, vitals, packets, receipt)
  types/triage.ts    Strict domain interfaces
  utils/
    clinicalParser.ts  Offline-first parser + optional LLM refinement hook
    vitals.ts          Abnormal / pending classification and vital merging
    speech.ts          speechSynthesis and time formatting helpers
```

The parser is always authoritative for the immediate UI. If `VITE_GROQ_API_KEY` or `VITE_OPENAI_API_KEY` is present (see `.env.example`), `extractWithFallback` makes one optional refinement request and silently falls back to local extraction on network, CORS, quota or parse errors. Keys are browser-exposed Vite variables, so use them only for local demos unless you proxy the call through your own backend.

## Design constraints

Flat enterprise clinical telemetry: warm alabaster canvas, white hairline cards, no gradients, no glassmorphism, no shadows, no emojis. Inter carries the UI; JetBrains Mono with tabular numerals carries vitals, timers and telemetry. The sidebar is fixed at 220 px from 768 px upward and a 64 px bottom bar takes over on mobile.
