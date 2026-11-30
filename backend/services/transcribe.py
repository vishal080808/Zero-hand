"""Audio transcription with Sarvam -> Groq -> deterministic offline fallbacks."""

from __future__ import annotations

import hashlib
from pathlib import Path

import httpx
from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile

from config import Settings, get_settings
from schemas import TranscribeResponse

router = APIRouter(prefix="/api", tags=["transcription"])

_ALLOWED_SUFFIXES = {".webm", ".wav", ".mp3"}
_ALLOWED_CONTENT_TYPES = {
    "audio/webm",
    "audio/wav",
    "audio/x-wav",
    "audio/wave",
    "audio/mpeg",
    "audio/mp3",
}

# Stable demo phrases so the endpoint always returns something useful when no
# provider is configured. Selection is deterministic (hash of the audio bytes).
_DEMO_TRANSCRIPTS = (
    "45 male, Silk Board bike skid, left leg fracture, BP 90/60 irukku, dizzy.",
    "62 female, road traffic accident, head injury, BP 80/50, unresponsive, oxygen 89 percent.",
    "38 male, fall from two wheeler, chest pain, pulse 128, sugar 210, allergic to penicillin.",
    "27 female, alert and conscious, minor leg injury, BP 120/80, oxygen 98 percent.",
)

_SIREN_HINT = (
    "Emergency ambulance handover speech. Ignore siren and road noise. "
    "Tamil, Kannada or Hindi words may be romanised and mixed with English."
)


def _validate_upload(file: UploadFile, settings: Settings) -> tuple[str, str]:
    filename = Path(file.filename or "handover.webm").name
    content_type = (file.content_type or "").split(";", 1)[0].strip().lower()
    suffix = Path(filename).suffix.lower()
    if suffix not in _ALLOWED_SUFFIXES and content_type not in _ALLOWED_CONTENT_TYPES:
        raise HTTPException(
            status_code=415,
            detail="Unsupported audio format. Upload a .webm, .wav or .mp3 file.",
        )
    return filename, content_type or "audio/webm"


async def _sarvam_transcribe(
    data: bytes, filename: str, content_type: str, settings: Settings, siren_filter: bool
) -> tuple[str, str | None]:
    """Call Sarvam Saaras v3. Returns (transcript, detected_language)."""
    if not settings.sarvam_api_key:
        raise RuntimeError("SARVAM_API_KEY is not configured")

    form = {
        "model": (None, settings.sarvam_stt_model),
        "mode": (None, settings.sarvam_stt_mode),
        "language_code": (None, "unknown"),
        "file": (filename, data, content_type),
    }
    async with httpx.AsyncClient(timeout=settings.upstream_timeout_seconds) as client:
        response = await client.post(
            settings.sarvam_stt_url,
            headers={"api-subscription-key": settings.sarvam_api_key},
            files=form,
        )
    response.raise_for_status()
    payload = response.json()
    # The documented shape is {"transcript": ..., "language_code": ...};
    # tolerate nested/legacy shapes as well.
    body = payload.get("data", payload) if isinstance(payload, dict) else {}
    text = ""
    if isinstance(body, dict):
        text = str(body.get("transcript") or body.get("text") or "")
    if not text.strip():
        raise RuntimeError("Sarvam returned an empty transcript")
    language = body.get("language_code") if isinstance(body, dict) else None
    return text.strip(), language


async def _groq_transcribe(
    data: bytes, filename: str, content_type: str, settings: Settings, siren_filter: bool
) -> str:
    """Call Groq Whisper large-v3-turbo. Returns plain transcript text."""
    if not settings.groq_api_key:
        raise RuntimeError("GROQ_API_KEY is not configured")

    try:
        from groq import AsyncGroq
    except ImportError as exc:  # pragma: no cover - depends on environment
        raise RuntimeError("groq package is not installed") from exc

    client = AsyncGroq(api_key=settings.groq_api_key)
    kwargs: dict[str, object] = {
        "model": settings.groq_stt_model,
        "file": (filename, data, content_type),
    }
    if siren_filter:
        kwargs["prompt"] = _SIREN_HINT
    result = await client.audio.transcriptions.create(**kwargs)
    if isinstance(result, str):
        text = result
    else:
        text = str(getattr(result, "text", "") or "")
    if not text.strip():
        raise RuntimeError("Groq returned an empty transcript")
    return text.strip()


def _offline_transcribe(data: bytes, siren_filter: bool) -> str:
    digest = hashlib.sha256(data).digest()
    index = int.from_bytes(digest[:4], "big") % len(_DEMO_TRANSCRIPTS)
    return _DEMO_TRANSCRIPTS[index]


@router.post("/transcribe", response_model=TranscribeResponse)
async def transcribe_audio(
    file: UploadFile = File(..., description="Ambulance audio (webm, wav or mp3)"),
    siren_filter_form: bool | None = Form(
        None, alias="siren_filter", description="Suppress siren/road noise heuristically"
    ),
    siren_filter_query: bool | None = Query(None, alias="siren_filter"),
) -> TranscribeResponse:
    """Transcribe hands-free speech, degrading gracefully when providers fail."""
    settings = get_settings()
    filename, content_type = _validate_upload(file, settings)
    if file.size is not None and file.size > settings.max_audio_bytes:
        raise HTTPException(status_code=413, detail="Audio file exceeds 25 MB limit")
    data = await file.read()
    if len(data) > settings.max_audio_bytes:
        raise HTTPException(status_code=413, detail="Audio file exceeds 25 MB limit")

    siren_filter = (
        siren_filter_form
        if siren_filter_form is not None
        else (siren_filter_query if siren_filter_query is not None else True)
    )

    failures: list[str] = []
    if settings.has_sarvam:
        try:
            text, language = await _sarvam_transcribe(
                data, filename, content_type, settings, siren_filter
            )
            return TranscribeResponse(
                text=text,
                source="sarvam-saaras-v3",
                siren_filter=siren_filter,
                language_hint=language,
            )
        except Exception as exc:
            failures.append(f"Sarvam: {exc.__class__.__name__}: {exc}")

    if settings.has_groq:
        try:
            text = await _groq_transcribe(data, filename, content_type, settings, siren_filter)
            return TranscribeResponse(
                text=text,
                source="groq-whisper-large-v3-turbo",
                siren_filter=siren_filter,
                language_hint="unknown",
                warning="; ".join(failures) or None,
            )
        except Exception as exc:
            failures.append(f"Groq: {exc.__class__.__name__}: {exc}")

    return TranscribeResponse(
        text=_offline_transcribe(data, siren_filter),
        source="offline-demo",
        siren_filter=siren_filter,
        language_hint="ta-IN/en-IN",
        is_demo=True,
        warning=(
            "Offline deterministic demo transcript. "
            + ("; ".join(failures) if failures else "No ASR API key configured.")
        ),
    )
