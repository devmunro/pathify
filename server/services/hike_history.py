from __future__ import annotations

import base64
import hashlib
import hmac
import json
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from pymongo import DESCENDING

from core import config
from schemas.completion import CanonicalMetricsOut
from schemas.history import (
    HikeDetailOut,
    HikeHistoryPageOut,
    HikeMetricSummaryOut,
    HikeSummaryOut,
)
from services.db_utils import resolve_current_user_id


INVALID_HISTORY_CURSOR = "Invalid history cursor"
_CURSOR_VERSION = 1
_CURSOR_PURPOSE = b"pathify-history-cursor-v1\x00"
_MIN_EPOCH_MILLISECONDS = -62_135_596_800_000
_MAX_EPOCH_MILLISECONDS = 253_402_300_799_999

_SUMMARY_PROJECTION = {
    "_id": 0,
    "client_hike_id": 1,
    "hike_version": 1,
    "lifecycle": 1,
    "title": 1,
    "start_time": 1,
    "end_time": 1,
    "route_id": 1,
    "route_version": 1,
    "final_sequence": 1,
    "latest_sequence": 1,
    "metrics": 1,
    "current_metric_revision_id": 1,
    "terrain_tags": 1,
    "updated_at": 1,
}
_DETAIL_PROJECTION = {
    **_SUMMARY_PROJECTION,
    "finalization_id": 1,
    "finalization_version": 1,
    "notes": 1,
    "created_at": 1,
}


def _aware(value: Any) -> Any:
    if isinstance(value, datetime) and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _b64encode(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode("ascii").rstrip("=")


def _b64decode(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.b64decode(value + padding, altchars=b"-_", validate=True)


def _required_cursor_secret() -> bytes:
    if not config.JWT_SECRET:
        raise RuntimeError("JWT_SECRET must be configured for history cursors")
    return config.JWT_SECRET.encode("utf-8")


def _epoch_milliseconds(value: datetime) -> int:
    aware = _aware(value).astimezone(timezone.utc)
    epoch = datetime(1970, 1, 1, tzinfo=timezone.utc)
    delta = aware - epoch
    return delta.days * 86_400_000 + delta.seconds * 1_000 + delta.microseconds // 1_000


def _cursor_signature(encoded_payload: str, owner_id: str) -> bytes:
    message = _CURSOR_PURPOSE + owner_id.encode("ascii") + b"\x00" + encoded_payload.encode("ascii")
    return hmac.new(_required_cursor_secret(), message, hashlib.sha256).digest()


def encode_history_cursor(start_time: datetime, client_hike_id: UUID | str, owner_id: Any) -> str:
    payload = {
        "h": str(UUID(str(client_hike_id))),
        "s": _epoch_milliseconds(start_time),
        "v": _CURSOR_VERSION,
    }
    encoded_payload = _b64encode(
        json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    )
    return f"{encoded_payload}.{_b64encode(_cursor_signature(encoded_payload, str(owner_id)))}"


def decode_history_cursor(cursor: str, owner_id: Any) -> tuple[datetime, str]:
    try:
        if not cursor or len(cursor) > 512 or cursor.count(".") != 1:
            raise ValueError("invalid token framing")
        encoded_payload, encoded_signature = cursor.split(".")
        supplied_signature = _b64decode(encoded_signature)
        expected_signature = _cursor_signature(encoded_payload, str(owner_id))
        if not hmac.compare_digest(supplied_signature, expected_signature):
            raise ValueError("invalid token signature")
        payload = json.loads(_b64decode(encoded_payload).decode("utf-8"))
        if not isinstance(payload, dict) or set(payload) != {"h", "s", "v"}:
            raise ValueError("invalid token shape")
        if payload["v"] != _CURSOR_VERSION or isinstance(payload["s"], bool):
            raise ValueError("invalid token version")
        milliseconds = int(payload["s"])
        if milliseconds != payload["s"] or not _MIN_EPOCH_MILLISECONDS <= milliseconds <= _MAX_EPOCH_MILLISECONDS:
            raise ValueError("invalid token time")
        client_hike_id = str(UUID(payload["h"]))
        start_time = datetime.fromtimestamp(milliseconds / 1_000, tz=timezone.utc)
        return start_time, client_hike_id
    except RuntimeError:
        raise
    except Exception as exc:
        raise HTTPException(status_code=422, detail=INVALID_HISTORY_CURSOR) from exc


def _canonical_owner_query(owner_id: Any) -> dict[str, Any]:
    return {
        "user_id": owner_id,
        "lifecycle": "synced",
        "finalization_version": 2,
        "metrics.state": "canonical",
        "deleted_at": None,
    }


def _canonical_metrics(document: dict[str, Any]) -> CanonicalMetricsOut:
    metrics = dict(document["metrics"])
    version = dict(metrics["version"])
    version["calculated_at"] = _aware(version["calculated_at"])
    metrics["version"] = version
    return CanonicalMetricsOut.model_validate(metrics)


def serialize_hike_summary(document: dict[str, Any]) -> HikeSummaryOut:
    metrics = _canonical_metrics(document)
    return HikeSummaryOut(
        schema_version=1,
        client_hike_id=document["client_hike_id"],
        hike_version=document["hike_version"],
        lifecycle=document["lifecycle"],
        title=document["title"],
        start_time=_aware(document["start_time"]),
        end_time=_aware(document["end_time"]),
        route_id=document.get("route_id"),
        route_version=document.get("route_version"),
        final_sequence=document.get("final_sequence"),
        latest_sequence=document.get("latest_sequence"),
        metrics=HikeMetricSummaryOut.model_validate(
            metrics.model_dump(exclude={"schema_version", "state", "version"})
        ),
        current_metric_revision_id=document["current_metric_revision_id"],
        terrain_tags=document.get("terrain_tags", []),
        updated_at=_aware(document["updated_at"]),
    )


def serialize_hike_detail(document: dict[str, Any]) -> HikeDetailOut:
    return HikeDetailOut(
        schema_version=1,
        client_hike_id=document["client_hike_id"],
        hike_version=document["hike_version"],
        lifecycle=document["lifecycle"],
        finalization_id=document["finalization_id"],
        finalization_version=document["finalization_version"],
        final_sequence=document.get("final_sequence"),
        latest_sequence=document.get("latest_sequence"),
        route_id=document.get("route_id"),
        route_version=document.get("route_version"),
        title=document["title"],
        notes=document.get("notes"),
        start_time=_aware(document["start_time"]),
        end_time=_aware(document["end_time"]),
        metrics=_canonical_metrics(document),
        current_metric_revision_id=document["current_metric_revision_id"],
        terrain_tags=document.get("terrain_tags", []),
        created_at=_aware(document["created_at"]),
        updated_at=_aware(document["updated_at"]),
    )


async def get_hike_history_page(
    hikes_collection,
    current_user,
    *,
    limit: int,
    cursor: str | None,
) -> HikeHistoryPageOut:
    owner_id = resolve_current_user_id(current_user)
    query = _canonical_owner_query(owner_id)
    if cursor is not None:
        boundary_time, boundary_id = decode_history_cursor(cursor, owner_id)
        query["$or"] = [
            {"start_time": {"$lt": boundary_time}},
            {"start_time": boundary_time, "client_hike_id": {"$lt": boundary_id}},
        ]

    results_cursor = hikes_collection.find(query, _SUMMARY_PROJECTION).sort(
        [("start_time", DESCENDING), ("client_hike_id", DESCENDING)]
    ).limit(limit + 1)
    documents = await results_cursor.to_list(length=limit + 1)
    has_more = len(documents) > limit
    page_documents = documents[:limit]
    items = [serialize_hike_summary(document) for document in page_documents]
    next_cursor = None
    if has_more:
        boundary = page_documents[-1]
        next_cursor = encode_history_cursor(
            boundary["start_time"],
            boundary["client_hike_id"],
            owner_id,
        )
    return HikeHistoryPageOut(
        schema_version=1,
        items=items,
        has_more=has_more,
        next_cursor=next_cursor,
    )


async def get_canonical_hike_detail(
    hikes_collection,
    client_hike_id: UUID,
    current_user,
) -> HikeDetailOut:
    owner_id = resolve_current_user_id(current_user)
    query = {
        **_canonical_owner_query(owner_id),
        "client_hike_id": str(client_hike_id),
    }
    document = await hikes_collection.find_one(query, _DETAIL_PROJECTION)
    if document is None:
        raise HTTPException(status_code=404, detail="Hike not found")
    return serialize_hike_detail(document)
