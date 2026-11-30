"""In-memory case state and WebSocket connection management.

This is intentionally a single-process store: it keeps the demo/deployment
self-contained while exposing a narrow API that can later be backed by Redis
or a database without changing the service modules.
"""

from __future__ import annotations

import threading
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any

from fastapi import WebSocket

from schemas import CaseSnapshot, TraumaCard
from utils import new_id, utc_now


@dataclass
class CaseRecord:
    card: TraumaCard
    transcript_history: list[dict[str, Any]] = field(default_factory=list)
    audit_log: list[dict[str, Any]] = field(default_factory=list)
    sync_log: list[dict[str, Any]] = field(default_factory=list)
    seen_packets: set[str] = field(default_factory=set)
    selected_hospital_id: str | None = None


class CaseStore:
    """Thread-safe in-memory store for live handover cases."""

    def __init__(self) -> None:
        self._cases: dict[str, CaseRecord] = {}
        self._lock = threading.RLock()

    def get_or_create(self, case_id: str) -> CaseRecord:
        with self._lock:
            record = self._cases.get(case_id)
            if record is None:
                record = CaseRecord(card=TraumaCard(case_id=case_id))
                self._cases[case_id] = record
            return record

    def has_case(self, case_id: str) -> bool:
        with self._lock:
            return case_id in self._cases

    def card(self, case_id: str) -> TraumaCard:
        return self.get_or_create(case_id).card

    def replace_card(self, case_id: str, card: TraumaCard) -> TraumaCard:
        with self._lock:
            record = self.get_or_create(case_id)
            card.updated_at = utc_now()
            record.card = card
            return record.card

    def append_transcript(
        self, case_id: str, text: str, source: str
    ) -> dict[str, Any]:
        entry = {
            "id": new_id("tr"),
            "timestamp": utc_now(),
            "source": source,
            "text": text,
        }
        with self._lock:
            self.get_or_create(case_id).transcript_history.append(entry)
        return entry

    def append_audit(
        self, case_id: str, event: str, payload: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        entry = {
            "id": new_id("audit"),
            "timestamp": utc_now(),
            "event": event,
            "payload": payload or {},
        }
        with self._lock:
            self.get_or_create(case_id).audit_log.append(entry)
        return entry

    def append_sync(self, case_id: str, entry: dict[str, Any]) -> None:
        with self._lock:
            self.get_or_create(case_id).sync_log.append(entry)

    def mark_packet(self, case_id: str, packet_id: str) -> bool:
        """Return True when the packet is new, False when it is a duplicate."""
        with self._lock:
            record = self.get_or_create(case_id)
            if packet_id in record.seen_packets:
                return False
            record.seen_packets.add(packet_id)
            return True

    def select_hospital(self, case_id: str, hospital_id: str) -> None:
        with self._lock:
            self.get_or_create(case_id).selected_hospital_id = hospital_id

    def snapshot(self, case_id: str) -> CaseSnapshot:
        with self._lock:
            record = self.get_or_create(case_id)
            return CaseSnapshot(
                case_id=case_id,
                card=record.card.model_copy(deep=True),
                transcript_history=[dict(item) for item in record.transcript_history],
                sync_log=[dict(item) for item in record.sync_log],
                audit_log=[dict(item) for item in record.audit_log],
                selected_hospital_id=record.selected_hospital_id,
            )


class ConnectionManager:
    """Tracks ER-desk WebSocket clients, grouped by case id."""

    def __init__(self) -> None:
        self._active: dict[str, set[WebSocket]] = defaultdict(set)
        self._lock = threading.RLock()

    async def connect(self, case_id: str, websocket: WebSocket) -> None:
        await websocket.accept()
        with self._lock:
            self._active[case_id].add(websocket)

    def disconnect(self, case_id: str, websocket: WebSocket) -> None:
        with self._lock:
            sockets = self._active.get(case_id)
            if sockets is not None:
                sockets.discard(websocket)
                if not sockets:
                    self._active.pop(case_id, None)

    async def broadcast(self, case_id: str, payload: dict[str, Any]) -> int:
        """Send a JSON payload to every connected client; return success count."""
        with self._lock:
            sockets = list(self._active.get(case_id, ()))
        delivered = 0
        dead: list[WebSocket] = []
        for socket in sockets:
            try:
                await socket.send_json(payload)
                delivered += 1
            except Exception:
                dead.append(socket)
        for socket in dead:
            self.disconnect(case_id, socket)
        return delivered


store = CaseStore()
manager = ConnectionManager()
