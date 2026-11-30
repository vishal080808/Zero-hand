"""Strict Pydantic v2 schemas for the ZeroHand handover pipeline.

Every model forbids unknown fields so malformed LLM output or a mistyped
frontend payload fails loudly instead of silently polluting a clinical record.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from utils import utc_now

Avpu = Literal["Alert", "Verbal", "Pain", "Unresponsive"]
Severity = Literal["CRITICAL", "URGENT", "STABLE"]


class StrictModel(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        validate_assignment=True,
        str_strip_whitespace=True,
        populate_by_name=True,
    )


class Vitals(StrictModel):
    bp_systolic: int | None = None
    bp_diastolic: int | None = None
    heart_rate: int | None = None
    spo2: int | None = None
    blood_glucose: int | None = None
    allergies: str | None = None


class TraumaCard(StrictModel):
    case_id: str
    patient_age: int | None = None
    patient_sex: str | None = None
    consciousness_avpu: Avpu | None = None
    trauma_type: str | None = None
    mechanism: str | None = None
    eta_minutes: int | None = None
    vitals: Vitals = Field(default_factory=Vitals)
    severity: Severity = "STABLE"
    copilot_prompt: str | None = None
    diversion_alert: str | None = None
    recommended_hospital_id: str | None = None
    updated_at: str = Field(default_factory=utc_now)


class SyncPacket(StrictModel):
    packet_id: str
    case_id: str
    timestamp: str
    transcript_chunk: str
    delta: dict[str, Any] = Field(default_factory=dict)
    size_bytes: int = Field(default=0, ge=0)


class HospitalFacility(StrictModel):
    id: str
    name: str
    distance_km: float
    eta_minutes: int
    icu_beds: int
    neuro_icu: bool
    ct_scanner_active: bool
    trauma_team_ready: bool


# ---------------------------------------------------------------------------
# Request / response envelopes
# ---------------------------------------------------------------------------


class ExtractRequest(StrictModel):
    case_id: str = Field(min_length=1)
    transcript: str = Field(min_length=1)


class ExtractResponse(StrictModel):
    case_id: str
    card: TraumaCard
    transcript: str
    extracted: dict[str, Any]
    source: Literal["groq", "offline-regex", "offline-regex-with-groq-error"]
    broadcast: bool


class TranscribeResponse(StrictModel):
    text: str
    source: Literal["sarvam-saaras-v3", "groq-whisper-large-v3-turbo", "offline-demo"]
    siren_filter: bool
    language_hint: str | None = None
    is_demo: bool = False
    warning: str | None = None


class TTSRequest(StrictModel):
    text: str = Field(min_length=1, max_length=2500)
    language_code: str = "en-IN"


class TTSResponse(StrictModel):
    text: str
    audio_base64: str | None = None
    content_type: str = "audio/wav"
    source: Literal["sarvam-bulbul-v3", "unavailable"]
    fallback: str | None = None
    warning: str | None = None


class SyncBatchRequest(StrictModel):
    packets: list[SyncPacket]


class SyncTelemetry(StrictModel):
    case_id: str
    received: int
    accepted: int
    duplicates: int
    applied: int
    total_packets: int
    total_bytes: int
    last_packet_at: str | None = None
    card: TraumaCard
    sync_log: list[dict[str, Any]]


class CaseSnapshot(StrictModel):
    case_id: str
    card: TraumaCard
    transcript_history: list[dict[str, Any]]
    sync_log: list[dict[str, Any]]
    audit_log: list[dict[str, Any]]
    selected_hospital_id: str | None = None


class HospitalSelection(StrictModel):
    case_id: str
    hospital: HospitalFacility
    card: TraumaCard
    broadcast: bool


class MLCSummary(StrictModel):
    case_id: str
    generated_at: str
    card: TraumaCard
    transcripts: list[dict[str, Any]]
    vital_updates: list[dict[str, Any]]
    integrity_hash: str
    hash_algorithm: Literal["sha256"] = "sha256"
    event_count: int
    note: str = "Machine-generated pre-arrival summary; requires clinician verification."
