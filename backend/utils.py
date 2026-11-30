"""Small, dependency-free helpers shared by the ZeroHand services."""

from __future__ import annotations

import hashlib
import json
import uuid
from datetime import datetime, timezone
from typing import Any


def utc_now() -> str:
    """UTC ISO-8601 timestamp with an explicit ``Z`` suffix."""
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


def sha256_canonical(payload: Any) -> str:
    """Stable SHA-256 over a canonical JSON representation of *payload*.

    Key order and whitespace are normalised so the same logical audit trail
    always produces the same integrity hash.
    """
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()
