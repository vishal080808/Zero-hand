"""End-to-end smoke test using FastAPI's ASGI transport (no server needed)."""

from __future__ import annotations

import asyncio
import json

import httpx

from main import app

SAMPLE = "45 male, Silk Board bike skid, left leg fracture, BP 90/60 irukku, dizzy"


async def main() -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        health = await client.get("/api/health")
        health.raise_for_status()
        print("health:", json.dumps(health.json(), indent=2))

        hospitals = await client.get("/api/hospitals")
        hospitals.raise_for_status()
        print("hospitals:", [item["id"] for item in hospitals.json()])

        extracted = await client.post(
            "/api/extract", json={"case_id": "DEMO-1", "transcript": SAMPLE}
        )
        extracted.raise_for_status()
        body = extracted.json()
        card = body["card"]
        print("extract:", json.dumps(body, indent=2))
        assert card["patient_age"] == 45, card
        assert card["patient_sex"] == "Male", card
        assert card["vitals"]["bp_systolic"] == 90, card
        assert card["vitals"]["bp_diastolic"] == 60, card
        assert card["severity"] == "URGENT", card
        assert "dizziness" in (card["trauma_type"] or ""), card
        assert card["copilot_prompt"] == "Confirm blood sugar level and airway patency.", card

        packet = {
            "packet_id": "pkt-1",
            "case_id": "DEMO-1",
            "timestamp": "2026-01-01T10:00:00Z",
            "transcript_chunk": "spo2 95",
            "delta": {"vitals": {"spo2": 95}, "eta_minutes": 12},
            "size_bytes": 48,
        }
        synced = await client.post(
            "/api/sync/batch", json={"packets": [packet, packet]}
        )
        synced.raise_for_status()
        telemetry = synced.json()
        print("sync:", json.dumps(telemetry, indent=2))
        assert telemetry["accepted"] == 1, telemetry
        assert telemetry["duplicates"] == 1, telemetry
        assert telemetry["card"]["vitals"]["spo2"] == 95, telemetry

        # A later delta must not overwrite a vital that is already known.
        later = dict(packet, packet_id="pkt-2", delta={"vitals": {"spo2": 88}})
        second = await client.post("/api/sync/batch", json={"packets": [later]})
        second.raise_for_status()
        assert second.json()["card"]["vitals"]["spo2"] == 95, second.json()

        mlc = await client.get("/api/cases/DEMO-1/mlc")
        mlc.raise_for_status()
        summary = mlc.json()
        print("mlc:", json.dumps(summary, indent=2))
        assert len(summary["integrity_hash"]) == 64, summary
        assert summary["event_count"] >= 2, summary

        tts = await client.post("/api/tts", json={"text": "Confirm blood sugar level."})
        tts.raise_for_status()
        print("tts:", json.dumps(tts.json(), indent=2))

    print("\nSMOKE TEST PASSED")


if __name__ == "__main__":
    asyncio.run(main())
