"""Clinical entity extraction, incremental merging and auto-severity."""

from __future__ import annotations

import json
import re
from typing import Any, Literal

from fastapi import APIRouter

from config import get_settings
from schemas import (
    Avpu,
    ExtractRequest,
    ExtractResponse,
    StrictModel,
    TraumaCard,
    Vitals,
)
from services.copilot import apply_clinical_rules
from state import manager, store
from utils import utc_now

router = APIRouter(prefix="/api", tags=["extraction"])

_VITAL_KEYS = (
    "bp_systolic",
    "bp_diastolic",
    "heart_rate",
    "spo2",
    "blood_glucose",
    "allergies",
)
_SCALAR_KEYS = (
    "patient_age",
    "patient_sex",
    "consciousness_avpu",
    "trauma_type",
    "mechanism",
    "eta_minutes",
)
_INJURY_KEYWORDS = (
    "fracture",
    "fractured",
    "injury",
    "trauma",
    "bleed",
    "hemorrhage",
    "accident",
    "skid",
    "collision",
    "fall",
    "assault",
    "stabb",
    "gunshot",
    "burn",
    "broken",
)


class ExtractedFields(StrictModel):
    """The subset of TraumaCard fields an extractor is allowed to produce."""

    patient_age: int | None = None
    patient_sex: str | None = None
    consciousness_avpu: Avpu | None = None
    trauma_type: str | None = None
    mechanism: str | None = None
    eta_minutes: int | None = None
    vitals: Vitals = Vitals()


def _first(pattern: str, text: str, flags: int = re.IGNORECASE) -> str | None:
    match = re.search(pattern, text, flags)
    return match.group(1) if match else None


def _as_int(value: str | int | None) -> int | None:
    if value is None:
        return None
    try:
        number = int(str(value).strip())
    except (TypeError, ValueError):
        return None
    return number if 0 <= number <= 500 else None


def _regex_extract(transcript: str) -> ExtractedFields:
    """Deterministic Tanglish/Kanglish/Hinglish keyword parser (offline)."""
    text = transcript.strip()
    lower = text.lower()

    age = _as_int(
        _first(
            r"\b(\d{1,3})\s*(?:years?|yrs?|yo|year[- ]?old|male|female|man|woman|boy|girl)\b",
            text,
        )
    )

    sex: str | None = None
    sex_match = re.search(
        r"\b(male|female|man|woman|boy|girl)\b|\b(M|F)\b", text, re.IGNORECASE
    )
    if sex_match:
        token = (sex_match.group(1) or sex_match.group(2) or "").lower()
        if token in {"male", "man", "boy", "m"}:
            sex = "Male"
        elif token in {"female", "woman", "girl", "f"}:
            sex = "Female"

    avpu: Avpu | None = None
    if re.search(r"unresponsive|unconscious|not responding|no response", lower):
        avpu = "Unresponsive"
    elif re.search(r"\bpain\b|responds to pain|pain response", lower):
        avpu = "Pain"
    elif re.search(r"verbal|responds to voice|speaking|talking", lower):
        avpu = "Verbal"
    elif re.search(r"\balert\b|fully conscious|conscious and", lower):
        avpu = "Alert"

    bp_pair = re.search(
        r"\b(?:bp|blood pressure)\s*(?:is|of|=|:)?\s*(\d{2,3})\s*/\s*(\d{2,3})\b",
        text,
        re.IGNORECASE,
    )
    if bp_pair is None:
        bp_pair = re.search(r"\b(\d{2,3})\s*/\s*(\d{2,3})\b", text)
    bp_sys = _as_int(bp_pair.group(1)) if bp_pair else None
    bp_dia = _as_int(bp_pair.group(2)) if bp_pair else None

    heart_rate = _as_int(
        _first(r"\b(?:hr|heart rate|pulse|heartbeat)\s*(?:is|of|=|:)?\s*(\d{2,3})\b", text)
        or _first(r"\b(\d{2,3})\s*(?:bpm|beats per minute)\b", text)
    )
    spo2 = _as_int(
        _first(
            r"\b(?:spo2|spo₂|oxygen(?: saturation)?|o2 sat)\s*(?:is|of|=|:)?\s*(\d{2,3})\s*%?",
            text,
        )
    )
    glucose = _as_int(
        _first(
            r"\b(?:blood sugar|sugar|glucose|bsl|rbs|fbs)\s*(?:is|of|=|:)?\s*(\d{2,3})\b",
            text,
        )
    )

    allergies_raw = _first(
        r"\b(?:allerg(?:y|ies|ic to))\s*(?:is|are|to|:|-)?\s*([^,.;]+)", text
    )
    allergies: str | None = None
    if allergies_raw:
        cleaned = allergies_raw.strip(" .,-")
        if re.search(r"no known|nil|none|not known|no allergy", cleaned, re.IGNORECASE):
            allergies = "None known"
        else:
            allergies = cleaned[:120] or None

    trauma_labels: list[str] = []
    trauma_patterns = (
        (r"head injury|head trauma|skull", "head injury"),
        (r"stroke|brain attack|hemiparesis|slurred speech|face droop", "stroke"),
        (r"dizzy|dizziness|giddy|vertigo", "dizziness"),
        (r"fracture|fractured|broken (?:leg|arm|bone)|bone break", "fracture"),
        (r"chest trauma|chest injury", "chest trauma"),
        (r"abdominal|belly", "abdominal injury"),
        (r"burns?\b", "burns"),
        (r"bleeding|hemorrhage", "bleeding"),
    )
    for pattern, label in trauma_patterns:
        if re.search(pattern, lower) and label not in trauma_labels:
            trauma_labels.append(label)
    trauma_type = "; ".join(trauma_labels) or None

    mechanism: str | None = None
    if re.search(r"bike skid|skid|two[- ]wheeler|bike accident|motorcycle accident", lower):
        mechanism = "bike skid"
    elif re.search(r"road traffic accident|\brta\b|car accident|collision", lower):
        mechanism = "road traffic accident"
    elif re.search(r"fall from|fall down|fell down|\bfell\b", lower):
        mechanism = "fall"
    elif re.search(r"assault|hit by|stabbing|gunshot", lower):
        mechanism = "assault"
    location = re.search(r"\b(silk board|koramangala|electronic city|indiranagar)\b", lower)
    if mechanism and location:
        mechanism = f"{mechanism} near {location.group(1).title()}"

    eta = _as_int(
        _first(
            r"\b(?:eta|reaching in|arriving in|arrive in)\s*(?:is|of|=|:)?\s*(\d{1,3})\s*(?:min|mins|minutes)\b",
            text,
        )
    )

    return ExtractedFields(
        patient_age=age,
        patient_sex=sex,
        consciousness_avpu=avpu,
        trauma_type=trauma_type,
        mechanism=mechanism,
        eta_minutes=eta,
        vitals=Vitals(
            bp_systolic=bp_sys,
            bp_diastolic=bp_dia,
            heart_rate=heart_rate,
            spo2=spo2,
            blood_glucose=glucose,
            allergies=allergies,
        ),
    )


_GROQ_SYSTEM_PROMPT = """You are a clinical scribe for an ambulance-to-ER handover.
Extract ONLY facts explicitly spoken in the transcript. Normalise romanised
Tamil/Kannada/Hinglish (for example "irukku", "hai", "undu") into English.
Never invent or infer a value that was not said; use null instead.

Return a single JSON object with exactly these keys:
{
  "patient_age": integer or null,
  "patient_sex": "Male" | "Female" or null,
  "consciousness_avpu": "Alert" | "Verbal" | "Pain" | "Unresponsive" or null,
  "trauma_type": short string or null,
  "mechanism": short string or null,
  "eta_minutes": integer or null,
  "vitals": {
    "bp_systolic": integer or null,
    "bp_diastolic": integer or null,
    "heart_rate": integer or null,
    "spo2": integer or null,
    "blood_glucose": integer or null,
    "allergies": string or null
  }
}
No markdown, no explanation, no extra keys."""


def _coerce_groq_payload(payload: Any) -> dict[str, Any]:
    """Drop harmless extra keys while keeping the strict schema authoritative."""
    if not isinstance(payload, dict):
        return {}
    cleaned: dict[str, Any] = {
        key: payload[key] for key in _SCALAR_KEYS if key in payload
    }
    raw_vitals = payload.get("vitals")
    if isinstance(raw_vitals, dict):
        cleaned["vitals"] = {
            key: raw_vitals[key] for key in _VITAL_KEYS if key in raw_vitals
        }
    return cleaned


async def _groq_extract(transcript: str) -> ExtractedFields:
    settings = get_settings()
    if not settings.groq_api_key:
        raise RuntimeError("GROQ_API_KEY is not configured")
    try:
        from groq import AsyncGroq
    except ImportError as exc:  # pragma: no cover - depends on environment
        raise RuntimeError("groq package is not installed") from exc

    client = AsyncGroq(api_key=settings.groq_api_key)
    completion = await client.chat.completions.create(
        model=settings.groq_extract_model,
        messages=[
            {"role": "system", "content": _GROQ_SYSTEM_PROMPT},
            {"role": "user", "content": transcript},
        ],
        response_format={"type": "json_object"},
        temperature=0,
        max_completion_tokens=800,
    )
    content = completion.choices[0].message.content or "{}"
    return ExtractedFields.model_validate(_coerce_groq_payload(json.loads(content)))


async def extract_fields(
    transcript: str,
) -> tuple[ExtractedFields, Literal["groq", "offline-regex", "offline-regex-with-groq-error"]]:
    settings = get_settings()
    if settings.has_groq:
        try:
            return await _groq_extract(transcript), "groq"
        except Exception:
            # Rate limits, model errors and malformed JSON must never block a handover.
            return _regex_extract(transcript), "offline-regex-with-groq-error"
    return _regex_extract(transcript), "offline-regex"


def derive_severity(card: TraumaCard, transcript: str = "") -> str:
    """Apply the ZeroHand auto-severity rules (CRITICAL > URGENT > STABLE)."""
    vitals = card.vitals
    if (
        (vitals.bp_systolic is not None and vitals.bp_systolic < 90)
        or (vitals.spo2 is not None and vitals.spo2 < 92)
        or (vitals.heart_rate is not None and vitals.heart_rate > 120)
        or card.consciousness_avpu in {"Pain", "Unresponsive"}
    ):
        return "CRITICAL"

    haystack = " ".join(
        part for part in (card.trauma_type, card.mechanism, transcript) if part
    ).lower()
    if any(keyword in haystack for keyword in _INJURY_KEYWORDS):
        return "URGENT"
    return "STABLE"


def merge_fields(
    card: TraumaCard, fields: ExtractedFields, transcript: str = ""
) -> tuple[TraumaCard, dict[str, Any]]:
    """Incrementally merge extracted fields into an existing TraumaCard.

    Non-null vitals are never overwritten; scalar fields may be corrected by
    a later, more specific utterance.
    """
    updated = card.model_copy(deep=True)
    changed: dict[str, Any] = {}

    for key in _SCALAR_KEYS:
        value = getattr(fields, key)
        if value is not None and value != getattr(updated, key):
            setattr(updated, key, value)
            changed[key] = value

    for key in _VITAL_KEYS:
        value = getattr(fields.vitals, key)
        if value is not None and getattr(updated.vitals, key) is None:
            setattr(updated.vitals, key, value)
            changed[f"vitals.{key}"] = value

    updated.severity = derive_severity(updated, transcript)
    updated.updated_at = utc_now()
    return updated, changed


@router.post("/extract", response_model=ExtractResponse)
async def extract_entities(request: ExtractRequest) -> ExtractResponse:
    """Extract clinical entities, apply rules, persist an audit event and broadcast."""
    fields, source = await extract_fields(request.transcript)
    record = store.get_or_create(request.case_id)
    before_vitals = record.card.vitals.model_dump(mode="json")
    updated, changed = merge_fields(record.card, fields, request.transcript)
    updated, rule_meta = apply_clinical_rules(updated, request.transcript)

    final_card = store.replace_card(request.case_id, updated)
    store.append_transcript(request.case_id, request.transcript, f"extract:{source}")
    store.append_audit(
        request.case_id,
        "extract",
        {
            "source": source,
            "extracted": fields.model_dump(mode="json"),
            "changed": changed,
            "before_vitals": before_vitals,
            "severity": final_card.severity,
            **rule_meta,
        },
    )
    delivered = await manager.broadcast(
        request.case_id,
        {
            "type": "trauma_card.update",
            "case_id": request.case_id,
            "card": final_card.model_dump(mode="json"),
            "timestamp": utc_now(),
        },
    )
    return ExtractResponse(
        case_id=request.case_id,
        card=final_card,
        transcript=request.transcript,
        extracted=fields.model_dump(mode="json"),
        source=source,
        broadcast=delivered > 0,
    )
