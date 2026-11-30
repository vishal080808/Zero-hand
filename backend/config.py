"""Configuration for the ZeroHand backend.

All configuration is read from environment variables (optionally supplied through
``backend/.env``). Nothing in this module performs network I/O.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(BACKEND_DIR / ".env")


def _csv_env(name: str, fallback: tuple[str, ...]) -> list[str]:
    raw = os.getenv(name)
    if not raw:
        return list(fallback)
    return [item.strip() for item in raw.split(",") if item.strip()]


@dataclass(frozen=True)
class Settings:
    """Immutable runtime settings, resolved once at startup."""

    groq_api_key: str | None
    sarvam_api_key: str | None
    allowed_origins: list[str]

    sarvam_stt_url: str = "https://api.sarvam.ai/speech-to-text"
    sarvam_tts_url: str = "https://api.sarvam.ai/text-to-speech"
    sarvam_stt_model: str = "saaras:v3"
    sarvam_stt_mode: str = "codemix"
    sarvam_tts_model: str = "bulbul:v3"
    sarvam_tts_speaker: str = "priya"

    groq_stt_model: str = "whisper-large-v3-turbo"
    groq_extract_model: str = "openai/gpt-oss-120b"

    upstream_timeout_seconds: float = 20.0
    max_audio_bytes: int = 25 * 1024 * 1024

    @property
    def has_groq(self) -> bool:
        return bool(self.groq_api_key)

    @property
    def has_sarvam(self) -> bool:
        return bool(self.sarvam_api_key)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings(
        groq_api_key=os.getenv("GROQ_API_KEY") or None,
        sarvam_api_key=os.getenv("SARVAM_API_KEY") or None,
        allowed_origins=_csv_env(
            "ALLOWED_ORIGINS",
            ("http://localhost:5173", "http://127.0.0.1:5173"),
        ),
    )
