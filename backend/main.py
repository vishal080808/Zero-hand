"""ZeroHand FastAPI application: hands-free ambulance-to-ER handover API."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import ValidationError

from config import get_settings
from schemas import (
    CaseSnapshot,
    HospitalFacility,
    HospitalSelection,
    MLCSummary,
    SyncBatchRequest,
    SyncTelemetry,
    TraumaCard,
)
from services import copilot, extractor, transcribe
from state import manager, store
from utils import sha256_canonical, utc_now

settings = get_settings()

app = FastAPI(
    title="ZeroHand API",
    version="1.0.0",
    description="Hands-free, voice-first ambulance-to-ER clinical handover backend.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(transcribe.router)
app.include_router(extractor.router)
app.include_router(copilot.router)

_SYNC_SCALARS = (
    "patient_age",
    "patient_sex",
    "consciousness_avpu",
    "trauma_type",
    "mechanism",
    "eta_minutes",
)
_SYNC_VITALS = (
    "bp_systolic",
    "bp_diastolic",
    "heart_rate",
    "spo2",
    "blood_glucose",
    "allergies",
)


def _parse_timestamp(value: str) -> datetime:
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed
    except (TypeError, ValueError):
        return datetime.min.replace(tzinfo=timezone.utc)


def _apply_delta(
    card: TraumaCard,
    delta: dict[str, Any],
    transcript_chunk: str,
) -> tuple[TraumaCard, list[str]]:
    """Apply an offline delta chronologically, protecting known vitals."""
    updated = card.model_copy(deep=True)
    applied: list[str] = []

    for key in _SYNC_SCALARS:
        if key not in delta or delta[key] is None:
            continue
        try:
            if getattr(updated, key) != delta[key]:
                setattr(updated, key, delta[key])
                applied.append(key)
        except ValidationError:
            continue

    raw_vitals = delta.get("vitals")
    if isinstance(raw_vitals, dict):
        for key in _SYNC_VITALS:
            if key not in raw_vitals or raw_vitals[key] is None:
                continue
            try:
                if getattr(updated.vitals, key) is None:
                    setattr(updated.vitals, key, raw_vitals[key])
                    applied.append(f"vitals.{key}")
            except ValidationError:
                continue

    updated.severity = extractor.derive_severity(updated, transcript_chunk)
    updated.updated_at = utc_now()
    return updated, applied


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "zerohand-backend",
        "version": "1.0.0",
        "timestamp": utc_now(),
        "providers": {
            "sarvam": settings.has_sarvam,
            "groq": settings.has_groq,
        },
        "allowed_origins": settings.allowed_origins,
    }


@app.get("/health", include_in_schema=False)
def root_health() -> dict[str, Any]:
    """Convenience alias for container/platform health probes."""
    return health()


@app.get("/api/cases/{case_id}", response_model=CaseSnapshot)
def get_case(case_id: str) -> CaseSnapshot:
    """Return the live TraumaCard plus transcript and sync history."""
    return store.snapshot(case_id)


@app.get("/api/hospitals", response_model=list[HospitalFacility])
def list_hospitals() -> list[HospitalFacility]:
    return list(copilot.HOSPITALS)


@app.post("/api/hospitals/{case_id}/select/{hospital_id}", response_model=HospitalSelection)
async def select_hospital(case_id: str, hospital_id: str) -> HospitalSelection:
    """Manually confirm a receiving facility for a case."""
    hospital = copilot.hospital_by_id(hospital_id)
    if hospital is None:
        raise HTTPException(status_code=404, detail=f"Unknown hospital: {hospital_id}")

    card = store.card(case_id).model_copy(deep=True)
    card.recommended_hospital_id = hospital_id
    card.updated_at = utc_now()
    final_card = store.replace_card(case_id, card)
    store.select_hospital(case_id, hospital_id)
    store.append_audit(
        case_id,
        "hospital_select",
        {"hospital_id": hospital_id, "hospital_name": hospital.name},
    )
    delivered = await manager.broadcast(
        case_id,
        {
            "type": "trauma_card.update",
            "case_id": case_id,
            "card": final_card.model_dump(mode="json"),
            "timestamp": utc_now(),
        },
    )
    return HospitalSelection(
        case_id=case_id,
        hospital=hospital,
        card=final_card,
        broadcast=delivered > 0,
    )


@app.post("/api/sync/batch", response_model=SyncTelemetry)
async def sync_batch(request: SyncBatchRequest) -> SyncTelemetry:
    """Ingest offline packets, dedupe them and merge their deltas chronologically."""
    if not request.packets:
        case_id = "unknown"
    else:
        case_ids = {packet.case_id for packet in request.packets}
        if len(case_ids) != 1:
            raise HTTPException(
                status_code=400,
                detail="All packets in a batch must belong to the same case_id.",
            )
        case_id = request.packets[0].case_id

    duplicates = 0
    accepted = 0
    applied_count = 0
    last_packet_at: str | None = None

    ordered = sorted(
        enumerate(request.packets),
        key=lambda pair: (_parse_timestamp(pair[1].timestamp), pair[0]),
    )
    for _, packet in ordered:
        if not store.mark_packet(packet.case_id, packet.packet_id):
            duplicates += 1
            continue
        accepted += 1
        last_packet_at = packet.timestamp

        card = store.card(packet.case_id).model_copy(deep=True)
        updated, applied = _apply_delta(card, packet.delta, packet.transcript_chunk)
        updated, _ = copilot.apply_clinical_rules(updated, packet.transcript_chunk)
        store.replace_card(packet.case_id, updated)
        if applied:
            applied_count += 1

        if packet.transcript_chunk.strip():
            store.append_transcript(
                packet.case_id, packet.transcript_chunk, f"sync:{packet.packet_id}"
            )
        store.append_sync(
            packet.case_id,
            {
                "packet_id": packet.packet_id,
                "timestamp": packet.timestamp,
                "size_bytes": packet.size_bytes,
                "applied_fields": applied,
                "delta": packet.delta,
                "received_at": utc_now(),
            },
        )
        store.append_audit(
            packet.case_id,
            "sync",
            {
                "packet_id": packet.packet_id,
                "timestamp": packet.timestamp,
                "applied_fields": applied,
                "severity": updated.severity,
            },
        )

    record = store.get_or_create(case_id)
    total_bytes = sum(int(entry.get("size_bytes", 0)) for entry in record.sync_log)
    await manager.broadcast(
        case_id,
        {
            "type": "trauma_card.update",
            "case_id": case_id,
            "card": store.card(case_id).model_dump(mode="json"),
            "timestamp": utc_now(),
        },
    )
    return SyncTelemetry(
        case_id=case_id,
        received=len(request.packets),
        accepted=accepted,
        duplicates=duplicates,
        applied=applied_count,
        total_packets=len(record.sync_log),
        total_bytes=total_bytes,
        last_packet_at=last_packet_at,
        card=store.card(case_id),
        sync_log=[dict(entry) for entry in record.sync_log],
    )


@app.get("/api/cases/{case_id}/mlc", response_model=MLCSummary)
def medico_legal_summary(case_id: str) -> MLCSummary:
    """Generate a timestamped handover summary with an integrity hash."""
    snapshot = store.snapshot(case_id)
    events: list[dict[str, Any]] = [
        {
            "kind": "transcript",
            "id": entry["id"],
            "timestamp": entry["timestamp"],
            "text": entry["text"],
        }
        for entry in snapshot.transcript_history
    ]

    vital_updates: list[dict[str, Any]] = []
    for audit in snapshot.audit_log:
        payload = audit.get("payload", {})
        for field, value in payload.get("changed", {}).items():
            if not field.startswith("vitals."):
                continue
            event = {
                "kind": "vital_update",
                "id": audit["id"],
                "timestamp": audit["timestamp"],
                "field": field,
                "value": value,
                "source": payload.get("source", "sync"),
            }
            events.append(event)
            vital_updates.append(event)

    for entry in snapshot.sync_log:
        delta = entry.get("delta", {})
        raw_vitals = delta.get("vitals", {}) if isinstance(delta, dict) else {}
        applied_fields = set(entry.get("applied_fields", []))
        if not isinstance(raw_vitals, dict):
            continue
        for field, value in raw_vitals.items():
            if value is None or f"vitals.{field}" not in applied_fields:
                continue
            event = {
                "kind": "vital_update",
                "id": entry.get("packet_id"),
                "timestamp": entry.get("timestamp"),
                "field": f"vitals.{field}",
                "value": value,
                "source": "sync",
            }
            events.append(event)
            vital_updates.append(event)

    events.sort(key=lambda item: (str(item.get("timestamp") or ""), str(item.get("id") or "")))
    return MLCSummary(
        case_id=case_id,
        generated_at=utc_now(),
        card=snapshot.card,
        transcripts=snapshot.transcript_history,
        vital_updates=vital_updates,
        integrity_hash=sha256_canonical(events),
        event_count=len(events),
    )


@app.websocket("/ws/er/{case_id}")
async def er_desk_socket(websocket: WebSocket, case_id: str) -> None:
    """Stream live TraumaCard updates to connected receiving ER desks."""
    await manager.connect(case_id, websocket)
    try:
        card = store.card(case_id)
        await websocket.send_json(
            {
                "type": "trauma_card.snapshot",
                "case_id": case_id,
                "card": card.model_dump(mode="json"),
                "timestamp": utc_now(),
            }
        )
        while True:
            message = await websocket.receive_text()
            if message.strip() == "ping":
                await websocket.send_json({"type": "pong", "timestamp": utc_now()})
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(case_id, websocket)
