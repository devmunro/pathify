from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from pydantic import BaseModel
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from schemas.hike import HikeCreate, HikeFinalize
from services.db_utils import resolve_current_user_id
from services.hikes_service import build_hike_document


CREATE_CONFLICT = "client_hike_id is already bound to different create data"
FINALIZATION_CONFLICT = "Hike finalization conflicts with the current resource state"
FINAL_SEQUENCE_CONFLICT = "final_sequence must exactly match the acknowledged latest_sequence"
PENDING_BATCH_CONFLICT = "Hike has unresolved point batch reservations"


def _canonical_value(value: Any) -> Any:
    if isinstance(value, BaseModel):
        return _canonical_value(value.model_dump(mode="python"))
    if isinstance(value, datetime):
        normalized = value.astimezone(timezone.utc)
        return normalized.isoformat(timespec="microseconds").replace("+00:00", "Z")
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, float) and value == 0:
        return 0.0
    if isinstance(value, dict):
        return {str(key): _canonical_value(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_canonical_value(item) for item in value]
    return value


def command_fingerprint(payload: Any) -> str:
    canonical = json.dumps(
        _canonical_value(payload),
        allow_nan=False,
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def _database_datetime(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value


def _same_create(existing: dict[str, Any], fingerprint: str) -> bool:
    return existing.get("create_fingerprint") == fingerprint


def _same_finalization(
    existing: dict[str, Any],
    finalization_id: str,
    fingerprint: str,
) -> bool:
    return (
        existing.get("finalization_id") == finalization_id
        and existing.get("finalization_fingerprint") == fingerprint
    )


async def create_hike_idempotently(collection, hike: HikeCreate, current_user) -> dict[str, Any]:
    owner_id = resolve_current_user_id(current_user)
    client_hike_id = str(hike.client_hike_id)
    fingerprint = command_fingerprint(hike)
    identity = {"user_id": owner_id, "client_hike_id": client_hike_id}

    existing = await collection.find_one(identity)
    if existing is not None:
        if _same_create(existing, fingerprint):
            return existing
        raise HTTPException(status_code=409, detail=CREATE_CONFLICT)

    hike_doc = build_hike_document(hike, current_user)
    hike_doc.update(
        {
            "client_hike_id": client_hike_id,
            "hike_version": 1,
            "lifecycle": "recording",
            "latest_sequence": None,
            "batch_count": 0,
            "point_count": 0,
            "accepted_count": 0,
            "rejected_count": 0,
            "create_fingerprint": fingerprint,
            "updated_at": hike_doc["created_at"],
        }
    )

    try:
        result = await collection.insert_one(hike_doc)
    except DuplicateKeyError:
        # A concurrent request may have won the unique owner/client-ID race.
        existing = await collection.find_one(identity)
        if existing is not None and _same_create(existing, fingerprint):
            return existing
        if existing is not None:
            raise HTTPException(status_code=409, detail=CREATE_CONFLICT)
        raise

    hike_doc["_id"] = result.inserted_id
    return hike_doc


async def finalize_hike_idempotently(
    collection,
    batches_collection,
    client_hike_id: UUID,
    finalization: HikeFinalize,
    current_user,
) -> dict[str, Any]:
    owner_id = resolve_current_user_id(current_user)
    client_id = str(client_hike_id)
    finalization_id = str(finalization.finalization_id)
    fingerprint = command_fingerprint(finalization)
    identity = {"user_id": owner_id, "client_hike_id": client_id}

    existing = await collection.find_one(identity)
    if existing is None:
        raise HTTPException(status_code=404, detail="Hike not found")
    if existing.get("finalization_id") is not None:
        if _same_finalization(existing, finalization_id, fingerprint):
            return existing
        raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)

    # A reservation can survive a process failure between its immutable insert,
    # hike CAS, and acknowledgement status write. Repair that bounded prefix
    # before comparing the client's claimed final sequence.
    from services.point_batch_ingest import has_pending_point_batches, repair_pending_point_batches

    existing = await repair_pending_point_batches(
        collection,
        batches_collection,
        client_hike_id,
        current_user,
    )
    if existing.get("finalization_id") is not None:
        if _same_finalization(existing, finalization_id, fingerprint):
            return existing
        raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)
    if await has_pending_point_batches(batches_collection, existing["_id"]):
        raise HTTPException(status_code=409, detail=PENDING_BATCH_CONFLICT)

    if existing.get("hike_version") != finalization.expected_hike_version:
        raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)
    if existing.get("lifecycle") not in {"recording", "paused", "interrupted", "sync_pending"}:
        raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)
    if finalization.end_time < _database_datetime(existing["start_time"]):
        raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)

    latest_sequence = existing.get("latest_sequence")
    if finalization.final_sequence != latest_sequence:
        raise HTTPException(status_code=409, detail=FINAL_SEQUENCE_CONFLICT)

    now_utc = datetime.now(timezone.utc)
    final_fields: dict[str, Any] = {
        "end_time": finalization.end_time,
        "finalization_id": finalization_id,
        "finalization_version": finalization.finalization_version,
        "finalization_fingerprint": fingerprint,
        "final_sequence": finalization.final_sequence,
        "lifecycle": "synced",
        "is_completed": True,
        "finalized_at": now_utc,
        "updated_at": now_utc,
    }
    for field_name in ("distance_km", "duration_minutes", "elevation_gain_m"):
        value = getattr(finalization, field_name)
        if value is not None:
            final_fields[field_name] = value

    updated = await collection.find_one_and_update(
        {
            **identity,
            "hike_version": finalization.expected_hike_version,
            "lifecycle": {"$in": ["recording", "paused", "interrupted", "sync_pending"]},
            "finalization_id": {"$exists": False},
            "latest_sequence": finalization.final_sequence,
        },
        {"$set": final_fields, "$inc": {"hike_version": 1}},
        return_document=ReturnDocument.AFTER,
    )
    if updated is not None:
        return updated

    # The CAS can lose to the same request after the server committed but its
    # response was lost. Re-read and return that exact canonical resource.
    current = await collection.find_one(identity)
    if current is None:
        raise HTTPException(status_code=404, detail="Hike not found")
    if _same_finalization(current, finalization_id, fingerprint):
        return current
    raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)
