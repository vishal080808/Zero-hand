"""Clinical copilot prompts, hospital diversion engine and optional earpiece TTS."""

from __future__ import annotations

from typing import Any

import httpx
from fastapi import APIRouter

from config import get_settings
from schemas import HospitalFacility, TTSRequest, TTSResponse, TraumaCard
from utils import utc_now

router = APIRouter(prefix="/api", tags=["copilot"])

# Live registry for the demo deployment. Prices/bed counts are illustrative and
# should be replaced with a real hospital feed before clinical use.
HOSPITALS: tuple[HospitalFacility, ...] = (
    HospitalFacility(
        id="apex-koramangala",
        name="Apex Clinic Koramangala",
        distance_km=1.8,
        eta_minutes=6,
        icu_beds=0,
        neuro_icu=False,
        ct_scanner_active=False,
        trauma_team_ready=False,
    ),
    HospitalFacility(
        id="st-johns-er",
        name="St. John's Medical College ER",
        distance_km=4.6,
        eta_minutes=14,
        icu_beds=6,
        neuro_icu=True,
        ct_scanner_active=True,
        trauma_team_ready=True,
    ),
    HospitalFacility(
        id="nimhans-er",
        name="NIMHANS Emergency",
        distance_km=7.2,
        eta_minutes=19,
        icu_beds=4,
        neuro_icu=True,
        ct_scanner_active=True,
        trauma_team_ready=True,
    ),
    HospitalFacility(
        id="victoria-trauma",
        name="Victoria Hospital Trauma Center",
        distance_km=9.8,
        eta_minutes=24,
        icu_beds=8,
        neuro_icu=True,
        ct_scanner_active=True,
        trauma_team_ready=True,
    ),
)

_NEURO_KEYWORDS = ("head injury", "head trauma", "skull", "stroke", "dizzy", "dizziness")


def hospital_by_id(hospital_id: str) -> HospitalFacility | None:
    return next((hospital for hospital in HOSPITALS if hospital.id == hospital_id), None)


def nearest_hospital() -> HospitalFacility:
    return min(HOSPITALS, key=lambda hospital: hospital.distance_km)


def _is_equipped(hospital: HospitalFacility, needs_neuro: bool) -> bool:
    return (
        hospital.icu_beds > 0
        and hospital.ct_scanner_active
        and hospital.trauma_team_ready
        and (hospital.neuro_icu or not needs_neuro)
    )


def clinical_completeness_prompt(card: TraumaCard) -> str | None:
    """Return the next question the responder should answer, if any."""
    trauma = (card.trauma_type or "").lower()
    neuro_mention = "stroke" in trauma or "dizzy" in trauma or "dizziness" in trauma
    if (
        card.consciousness_avpu in {"Verbal", "Pain", "Unresponsive"}
        or (neuro_mention and card.vitals.blood_glucose is None)
    ):
        return "Confirm blood sugar level and airway patency."
    if card.trauma_type and card.vitals.allergies is None:
        return "Confirm any known drug allergies."
    return None


def diversion_decision(card: TraumaCard) -> tuple[str | None, str, dict[str, Any]]:
    """Choose the fastest capable hospital and explain any reroute."""
    context = f"{card.trauma_type or ''} {card.mechanism or ''}".lower()
    neuro = any(keyword in context for keyword in _NEURO_KEYWORDS)
    critical = card.severity == "CRITICAL"
    nearest = nearest_hospital()

    if not neuro and not critical:
        return (
            None,
            nearest.id,
            {
                "diversion_triggered": False,
                "reason": "No neuro-trauma or critical vitals detected.",
                "nearest_hospital_id": nearest.id,
            },
        )

    candidates = [
        hospital for hospital in HOSPITALS if _is_equipped(hospital, needs_neuro=neuro)
    ]
    if not candidates:
        candidates = [hospital for hospital in HOSPITALS if hospital.icu_beds > 0]
    chosen = min(candidates, key=lambda hospital: hospital.eta_minutes) if candidates else nearest

    reason = "critical vitals" if critical else "suspected head trauma / stroke"
    if _is_equipped(nearest, needs_neuro=neuro) and nearest.id == chosen.id:
        return (
            None,
            chosen.id,
            {
                "diversion_triggered": False,
                "reason": f"{nearest.name} is equipped for {reason}.",
                "nearest_hospital_id": nearest.id,
            },
        )

    nearest_ct = "an active CT scanner" if nearest.ct_scanner_active else "no active CT scanner"
    alert = (
        f"Diversion advised ({reason}): nearest facility {nearest.name} "
        f"({nearest.distance_km:.1f} km, {nearest.eta_minutes} min) has "
        f"{nearest.icu_beds} ICU beds and {nearest_ct}. "
        f"Reroute to {chosen.name} — {chosen.eta_minutes} min ETA, "
        f"{chosen.icu_beds} ICU beds, CT "
        f"{'active' if chosen.ct_scanner_active else 'unavailable'}, "
        f"trauma team {'ready' if chosen.trauma_team_ready else 'not ready'}."
    )
    return (
        alert,
        chosen.id,
        {
            "diversion_triggered": True,
            "reason": reason,
            "nearest_hospital_id": nearest.id,
            "selected_hospital_id": chosen.id,
        },
    )


def apply_clinical_rules(
    card: TraumaCard, transcript: str = ""
) -> tuple[TraumaCard, dict[str, Any]]:
    """Apply completeness and diversion rules without mutating the input card."""
    del transcript  # reserved for future rule inputs
    updated = card.model_copy(deep=True)
    updated.copilot_prompt = clinical_completeness_prompt(updated)
    alert, hospital_id, meta = diversion_decision(updated)
    updated.diversion_alert = alert
    updated.recommended_hospital_id = hospital_id
    updated.updated_at = utc_now()
    return updated, meta


@router.post("/tts", response_model=TTSResponse)
async def synthesize_prompt(request: TTSRequest) -> TTSResponse:
    """Synthesize the short earpiece prompt; the client falls back to Web Speech."""
    settings = get_settings()
    if not settings.has_sarvam:
        return TTSResponse(
            text=request.text,
            source="unavailable",
            fallback="window.speechSynthesis",
            warning="SARVAM_API_KEY is not configured; use browser speech synthesis.",
        )

    payload = {
        "text": request.text,
        "language_code": request.language_code,
        "model": settings.sarvam_tts_model,
        "speaker": settings.sarvam_tts_speaker,
        "output_audio_codec": "wav",
    }
    try:
        async with httpx.AsyncClient(timeout=settings.upstream_timeout_seconds) as client:
            response = await client.post(
                settings.sarvam_tts_url,
                headers={"api-subscription-key": settings.sarvam_api_key},
                json=payload,
            )
        response.raise_for_status()
        audios = response.json().get("audios") or []
        if not audios or not isinstance(audios[0], str):
            raise RuntimeError("Sarvam returned no audio")
        return TTSResponse(
            text=request.text,
            audio_base64=audios[0],
            content_type="audio/wav",
            source="sarvam-bulbul-v3",
        )
    except Exception as exc:
        return TTSResponse(
            text=request.text,
            source="unavailable",
            fallback="window.speechSynthesis",
            warning=f"Sarvam TTS unavailable ({exc.__class__.__name__}: {exc}); use browser speech synthesis.",
        )
