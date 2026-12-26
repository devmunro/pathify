from __future__ import annotations

import hashlib
import json
import struct
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from pydantic import ValidationError
from pymongo import ASCENDING, ReturnDocument
from pymongo.errors import DuplicateKeyError

from schemas.point_batch import (
    HikeSyncState,
    MAX_POINT_BATCH_SIZE,
    PointBatchAck,
    PointBatchCreate,
    PointBatchReceipt,
)
from services.db_utils import resolve_current_user_id
from services.hike_idempotency import command_fingerprint


ACTIVE_HIKE_LIFECYCLES = {"recording", "paused", "interrupted", "sync_pending"}
POINT_BATCH_CONFLICT = "Point batch conflicts with the current hike sequence or state"
POINT_BATCH_IDENTITY_CONFLICT = "batch_id is already bound to different point data"
SYNC_CURSOR_CONFLICT = "Reconciliation cursor is not an acknowledged batch boundary"
MAX_PENDING_REPAIRS = MAX_POINT_BATCH_SIZE


def _checksum_value(value: Any) -> Any:
    if isinstance(value, datetime):
        normalized = value.astimezone(timezone.utc)
        normalized = normalized.replace(microsecond=(normalized.microsecond // 1_000) * 1_000)
        return normalized.isoformat(timespec="milliseconds").replace("+00:00", "Z")
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, float):
        # A binary64 bit string avoids Python/JavaScript decimal-rendering
        # differences. Treat both signed zero encodings as semantic zero.
        bits = "0000000000000000" if value == 0 else struct.pack(">d", value).hex()
        return f"f64:{bits}"
    if isinstance(value, dict):
        return {str(key): _checksum_value(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_checksum_value(item) for item in value]
    return value


def canonical_point_batch_bytes(client_hike_id: UUID, batch: PointBatchCreate) -> bytes:
    """Return Pathify point-batch checksum-v1 canonical UTF-8 JSON bytes.

    The algorithm is language-neutral: sorted object keys, compact UTF-8 JSON,
    lowercase UUIDs, UTC timestamps at exactly millisecond precision, and all
    binary64 values represented as ``f64:`` plus 16 lowercase big-endian hex
    digits. The request checksum field is excluded and the URL hike UUID is
    included so the digest cannot be replayed against another hike.
    """
    content = {
        "algorithm": "pathify-point-batch-checksum-v1",
        "batch": batch.model_dump(mode="python", exclude={"checksum"}),
        "client_hike_id": str(client_hike_id),
    }
    return json.dumps(
        _checksum_value(content),
        allow_nan=False,
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8")


def calculate_point_batch_checksum(client_hike_id: UUID, batch: PointBatchCreate) -> str:
    return hashlib.sha256(canonical_point_batch_bytes(client_hike_id, batch)).hexdigest()


def _request_fingerprint(client_hike_id: UUID, batch: PointBatchCreate) -> str:
    return command_fingerprint(
        {
            "client_hike_id": str(client_hike_id),
            "batch": batch.model_dump(mode="python"),
        }
    )


def _serialize_point(point) -> dict[str, Any]:
    result = point.model_dump(mode="python")
    for field_name in ("hike_id", "device_session_id", "segment_id"):
        result[field_name] = str(result[field_name])
    return result


def _build_ack(batch: PointBatchCreate) -> dict[str, Any]:
    accepted_count = sum(1 for point in batch.points if point.accepted)
    point_count = len(batch.points)
    return {
        "batch_id": str(batch.batch_id),
        "device_session_id": str(batch.device_session_id),
        "first_sequence": batch.first_sequence,
        "last_sequence": batch.last_sequence,
        "point_count": point_count,
        "accepted_count": accepted_count,
        "rejected_count": point_count - accepted_count,
        "latest_sequence": batch.last_sequence,
        "next_sequence": batch.last_sequence + 1,
        "checksum": batch.checksum,
    }


def _build_receipt(acknowledgement: dict[str, Any]) -> PointBatchReceipt:
    return PointBatchReceipt(
        batch_id=acknowledgement["batch_id"],
        device_session_id=acknowledgement["device_session_id"],
        first_sequence=acknowledgement["first_sequence"],
        last_sequence=acknowledgement["last_sequence"],
        point_count=acknowledgement["point_count"],
        accepted_count=acknowledgement["accepted_count"],
        rejected_count=acknowledgement["rejected_count"],
        checksum=acknowledgement["checksum"],
    )


def _ack_from_document(batch_doc: dict[str, Any]) -> PointBatchAck:
    acknowledgement = batch_doc.get("acknowledgement")
    if batch_doc.get("status") != "committed" or not isinstance(acknowledgement, dict):
        raise RuntimeError("Committed point batch is missing its acknowledgement")
    return PointBatchAck(**acknowledgement)


async def _commit_advanced_predecessor(
    batches_collection,
    hike_id,
    client_hike_id: UUID,
    latest_sequence: int | None,
) -> None:
    """Repair a prior CAS whose acknowledgement-status write was interrupted."""
    if latest_sequence is None:
        return
    pending = await batches_collection.find_one(
        {
            "hike_id": hike_id,
            "last_sequence": latest_sequence,
            "status": "pending",
        }
    )
    if pending is None:
        return
    _validated_reserved_batch(client_hike_id, pending)
    await batches_collection.find_one_and_update(
        {"_id": pending["_id"], "status": "pending"},
        {
            "$set": {
                "status": "committed",
                "committed_at": datetime.now(timezone.utc),
            }
        },
        return_document=ReturnDocument.AFTER,
    )


async def _commit_batch(
    hikes_collection,
    batches_collection,
    *,
    owner_id,
    client_hike_id: UUID,
    hike_id,
    identity: dict[str, Any],
    request_fingerprint: str,
    batch: PointBatchCreate,
) -> PointBatchAck:
    current_batch = await batches_collection.find_one(identity)
    if current_batch is None:
        raise HTTPException(status_code=409, detail=POINT_BATCH_CONFLICT)
    if current_batch.get("request_fingerprint") != request_fingerprint:
        raise HTTPException(status_code=409, detail=POINT_BATCH_IDENTITY_CONFLICT)
    if current_batch.get("status") == "committed":
        return _ack_from_document(current_batch)
    if current_batch.get("status") == "aborted":
        raise HTTPException(status_code=409, detail=POINT_BATCH_CONFLICT)

    acknowledgement = _build_ack(batch)
    expected_previous = None if batch.first_sequence == 0 else batch.first_sequence - 1
    now_utc = datetime.now(timezone.utc)
    advanced_hike = await hikes_collection.find_one_and_update(
        {
            "_id": hike_id,
            "user_id": owner_id,
            "client_hike_id": str(client_hike_id),
            "lifecycle": {"$in": sorted(ACTIVE_HIKE_LIFECYCLES)},
            "latest_sequence": expected_previous,
        },
        {
            "$set": {"latest_sequence": batch.last_sequence, "updated_at": now_utc},
            "$inc": {
                "batch_count": 1,
                "point_count": len(batch.points),
                "accepted_count": acknowledgement["accepted_count"],
                "rejected_count": acknowledgement["rejected_count"],
            },
        },
        return_document=ReturnDocument.AFTER,
    )

    if advanced_hike is None:
        current_hike = await hikes_collection.find_one(
            {
                "_id": hike_id,
                "user_id": owner_id,
                "client_hike_id": str(client_hike_id),
            }
        )
        if current_hike is None:
            raise HTTPException(status_code=404, detail="Hike not found")
        latest_sequence = current_hike.get("latest_sequence")
        # A process may have advanced the hike and died before marking this
        # immutable reservation committed. The unique first-sequence index
        # proves only this batch could have crossed that sequence boundary.
        if latest_sequence is None or latest_sequence < batch.last_sequence:
            raise HTTPException(status_code=409, detail=POINT_BATCH_CONFLICT)

    committed = await batches_collection.find_one_and_update(
        {
            **identity,
            "request_fingerprint": request_fingerprint,
            "status": "pending",
        },
        {
            "$set": {
                "status": "committed",
                "reservation_active": True,
                "acknowledgement": acknowledgement,
                "committed_at": now_utc,
            }
        },
        return_document=ReturnDocument.AFTER,
    )
    if committed is not None:
        return _ack_from_document(committed)

    # A concurrent retry may have committed the same reservation.
    committed = await batches_collection.find_one(identity)
    if committed is not None and committed.get("request_fingerprint") == request_fingerprint:
        return _ack_from_document(committed)
    raise HTTPException(status_code=409, detail=POINT_BATCH_CONFLICT)


async def ingest_point_batch_idempotently(
    hikes_collection,
    batches_collection,
    client_hike_id: UUID,
    batch: PointBatchCreate,
    current_user,
) -> PointBatchAck:
    owner_id = resolve_current_user_id(current_user)
    hike_identity = {"user_id": owner_id, "client_hike_id": str(client_hike_id)}
    hike = await hikes_collection.find_one(hike_identity)
    if hike is None:
        raise HTTPException(status_code=404, detail="Hike not found")

    if any(point.hike_id != client_hike_id for point in batch.points):
        raise HTTPException(status_code=422, detail="Every point hike_id must match the URL hike ID")

    content_checksum = calculate_point_batch_checksum(client_hike_id, batch)
    request_fingerprint = _request_fingerprint(client_hike_id, batch)
    identity = {
        "hike_id": hike["_id"],
        "device_session_id": str(batch.device_session_id),
        "batch_id": str(batch.batch_id),
    }

    existing = await batches_collection.find_one(identity)
    if existing is not None:
        if existing.get("request_fingerprint") != request_fingerprint:
            raise HTTPException(status_code=409, detail=POINT_BATCH_IDENTITY_CONFLICT)
        return await _commit_batch(
            hikes_collection,
            batches_collection,
            owner_id=owner_id,
            client_hike_id=client_hike_id,
            hike_id=hike["_id"],
            identity=identity,
            request_fingerprint=request_fingerprint,
            batch=batch,
        )

    if batch.checksum != content_checksum:
        raise HTTPException(status_code=422, detail="Point batch checksum does not match its canonical content")
    if hike.get("lifecycle") not in ACTIVE_HIKE_LIFECYCLES:
        raise HTTPException(status_code=409, detail=POINT_BATCH_CONFLICT)
    expected_first = 0 if hike.get("latest_sequence") is None else hike["latest_sequence"] + 1
    if batch.first_sequence != expected_first:
        raise HTTPException(status_code=409, detail=POINT_BATCH_CONFLICT)

    await _commit_advanced_predecessor(
        batches_collection,
        hike["_id"],
        client_hike_id,
        hike.get("latest_sequence"),
    )

    now_utc = datetime.now(timezone.utc)
    acknowledgement = _build_ack(batch)
    batch_doc = {
        **identity,
        "user_id": owner_id,
        "client_hike_id": str(client_hike_id),
        "first_sequence": batch.first_sequence,
        "last_sequence": batch.last_sequence,
        "point_count": len(batch.points),
        "accepted_count": sum(1 for point in batch.points if point.accepted),
        "checksum": batch.checksum,
        "request_fingerprint": request_fingerprint,
        "points": [_serialize_point(point) for point in batch.points],
        "acknowledgement": acknowledgement,
        "status": "pending",
        "reservation_active": True,
        "received_at": now_utc,
        "created_at": now_utc,
    }

    try:
        await batches_collection.insert_one(batch_doc)
    except DuplicateKeyError:
        # Either the same identity won concurrently, or a different batch
        # attempted to reserve the same first sequence.
        existing = await batches_collection.find_one(identity)
        if existing is None:
            raise HTTPException(status_code=409, detail=POINT_BATCH_CONFLICT)
        if existing.get("request_fingerprint") != request_fingerprint:
            raise HTTPException(status_code=409, detail=POINT_BATCH_IDENTITY_CONFLICT)

    return await _commit_batch(
        hikes_collection,
        batches_collection,
        owner_id=owner_id,
        client_hike_id=client_hike_id,
        hike_id=hike["_id"],
        identity=identity,
        request_fingerprint=request_fingerprint,
        batch=batch,
    )


def _aware_database_datetime(value: Any) -> Any:
    if isinstance(value, datetime) and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _validated_reserved_batch(client_hike_id: UUID, batch_doc: dict[str, Any]) -> PointBatchCreate:
    points = []
    for stored_point in batch_doc.get("points", []):
        point = dict(stored_point)
        for field_name in ("observed_at", "received_at"):
            point[field_name] = _aware_database_datetime(point.get(field_name))
        points.append(point)
    try:
        batch = PointBatchCreate.model_validate(
            {
                "batch_id": batch_doc.get("batch_id"),
                "device_session_id": batch_doc.get("device_session_id"),
                "first_sequence": batch_doc.get("first_sequence"),
                "last_sequence": batch_doc.get("last_sequence"),
                "checksum": batch_doc.get("checksum"),
                "points": points,
            }
        )
    except ValidationError as exc:
        raise RuntimeError("Stored point batch violates the canonical ingest contract") from exc

    expected_fingerprint = _request_fingerprint(client_hike_id, batch)
    if calculate_point_batch_checksum(client_hike_id, batch) != batch.checksum:
        raise RuntimeError("Stored point batch checksum does not match its canonical content")
    if batch_doc.get("request_fingerprint") != expected_fingerprint:
        raise RuntimeError("Stored point batch request fingerprint is inconsistent")

    expected_ack = PointBatchAck.model_validate(_build_ack(batch)).model_dump(mode="json")
    try:
        stored_ack = PointBatchAck.model_validate(batch_doc.get("acknowledgement")).model_dump(mode="json")
    except ValidationError as exc:
        raise RuntimeError("Stored point batch acknowledgement is invalid") from exc
    if stored_ack != expected_ack:
        raise RuntimeError("Stored point batch acknowledgement does not match its immutable content")
    if batch_doc.get("point_count") != expected_ack["point_count"]:
        raise RuntimeError("Stored point batch point_count is inconsistent")
    if batch_doc.get("accepted_count") != expected_ack["accepted_count"]:
        raise RuntimeError("Stored point batch accepted_count is inconsistent")
    return batch


async def _find_batch_documents(collection, query: dict[str, Any], *, length: int) -> list[dict[str, Any]]:
    cursor = collection.find(query).sort("first_sequence", ASCENDING)
    return await cursor.to_list(length=length)


async def _mark_pending_committed(batches_collection, batch_doc: dict[str, Any]) -> None:
    await batches_collection.find_one_and_update(
        {"_id": batch_doc["_id"], "status": "pending"},
        {
            "$set": {
                "status": "committed",
                "reservation_active": True,
                "committed_at": datetime.now(timezone.utc),
            }
        },
        return_document=ReturnDocument.AFTER,
    )


async def _abort_pending_batch(batches_collection, batch_doc: dict[str, Any], reason: str) -> None:
    await batches_collection.find_one_and_update(
        {"_id": batch_doc["_id"], "status": "pending"},
        {
            "$set": {
                "status": "aborted",
                "reservation_active": False,
                "abort_reason": reason,
                "aborted_at": datetime.now(timezone.utc),
            }
        },
        return_document=ReturnDocument.AFTER,
    )


async def repair_pending_point_batches(
    hikes_collection,
    batches_collection,
    client_hike_id: UUID,
    current_user,
) -> dict[str, Any]:
    """Repair bounded ingest reservations without skipping a sequence gap."""
    owner_id = resolve_current_user_id(current_user)
    hike_identity = {"user_id": owner_id, "client_hike_id": str(client_hike_id)}

    for _ in range(MAX_PENDING_REPAIRS):
        hike = await hikes_collection.find_one(hike_identity)
        if hike is None:
            raise HTTPException(status_code=404, detail="Hike not found")
        hike_id = hike["_id"]
        latest_sequence = hike.get("latest_sequence")

        if latest_sequence is not None:
            advanced = await _find_batch_documents(
                batches_collection,
                {
                    "hike_id": hike_id,
                    "status": "pending",
                    "last_sequence": {"$lte": latest_sequence},
                },
                length=1,
            )
            if advanced:
                _validated_reserved_batch(client_hike_id, advanced[0])
                await _mark_pending_committed(batches_collection, advanced[0])
                continue

            impossible_overlap = await _find_batch_documents(
                batches_collection,
                {
                    "hike_id": hike_id,
                    "status": "pending",
                    "first_sequence": {"$lte": latest_sequence},
                    "last_sequence": {"$gt": latest_sequence},
                },
                length=1,
            )
            if impossible_overlap:
                _validated_reserved_batch(client_hike_id, impossible_overlap[0])
                await _abort_pending_batch(
                    batches_collection,
                    impossible_overlap[0],
                    "sequence_overlap",
                )
                continue

        expected_first = 0 if latest_sequence is None else latest_sequence + 1
        next_pending = await _find_batch_documents(
            batches_collection,
            {
                "hike_id": hike_id,
                "status": "pending",
                "first_sequence": expected_first,
            },
            length=1,
        )
        if next_pending:
            pending_doc = next_pending[0]
            batch = _validated_reserved_batch(client_hike_id, pending_doc)
            if hike.get("lifecycle") not in ACTIVE_HIKE_LIFECYCLES:
                await _abort_pending_batch(batches_collection, pending_doc, "terminal_hike")
                continue
            await _commit_batch(
                hikes_collection,
                batches_collection,
                owner_id=owner_id,
                client_hike_id=client_hike_id,
                hike_id=hike_id,
                identity={
                    "hike_id": hike_id,
                    "device_session_id": pending_doc["device_session_id"],
                    "batch_id": pending_doc["batch_id"],
                },
                request_fingerprint=pending_doc["request_fingerprint"],
                batch=batch,
            )
            continue

        if hike.get("lifecycle") not in ACTIVE_HIKE_LIFECYCLES:
            terminal_pending = await _find_batch_documents(
                batches_collection,
                {"hike_id": hike_id, "status": "pending"},
                length=1,
            )
            if terminal_pending:
                _validated_reserved_batch(client_hike_id, terminal_pending[0])
                await _abort_pending_batch(batches_collection, terminal_pending[0], "terminal_hike")
                continue

        # A pending reservation ahead of expected_first is valid catch-up data;
        # leave it reserved until its missing predecessor arrives.
        return hike

    raise RuntimeError("Point batch repair limit exceeded")


async def has_pending_point_batches(batches_collection, hike_id) -> bool:
    return await batches_collection.find_one({"hike_id": hike_id, "status": "pending"}) is not None


async def _snapshot_counts(
    batches_collection,
    *,
    hike_id,
    latest_sequence: int | None,
) -> dict[str, int]:
    empty = {
        "batch_count": 0,
        "point_count": 0,
        "accepted_count": 0,
        "rejected_count": 0,
    }
    match: dict[str, Any] = {"hike_id": hike_id, "status": "committed"}
    if latest_sequence is None:
        if await batches_collection.find_one(match) is not None:
            raise RuntimeError("Committed point batches exist without an acknowledged latest_sequence")
        return empty
    match["last_sequence"] = {"$lte": latest_sequence}
    cursor = batches_collection.aggregate(
        [
            {"$match": match},
            {
                "$group": {
                    "_id": None,
                    "batch_count": {"$sum": 1},
                    "point_count": {"$sum": "$point_count"},
                    "accepted_count": {"$sum": "$accepted_count"},
                    "rejected_count": {
                        "$sum": {"$subtract": ["$point_count", "$accepted_count"]}
                    },
                }
            },
        ]
    )
    rows = await cursor.to_list(length=1)
    if not rows:
        return empty
    return {field_name: int(rows[0].get(field_name, 0)) for field_name in empty}


async def reconcile_hike_sync_state(
    hikes_collection,
    batches_collection,
    client_hike_id: UUID,
    current_user,
    *,
    after_sequence: int | None,
    limit: int,
) -> HikeSyncState:
    hike = await repair_pending_point_batches(
        hikes_collection,
        batches_collection,
        client_hike_id,
        current_user,
    )
    # Capture scalar values before further awaits so a concurrent batch cannot
    # mutate the logical snapshot represented by this response.
    hike_id = hike["_id"]
    snapshot_latest = hike.get("latest_sequence")
    snapshot_counters = {
        "batch_count": int(hike.get("batch_count", 0)),
        "point_count": int(hike.get("point_count", 0)),
        "accepted_count": int(hike.get("accepted_count", 0)),
        "rejected_count": int(hike.get("rejected_count", 0)),
    }
    totals = await _snapshot_counts(
        batches_collection,
        hike_id=hike_id,
        latest_sequence=snapshot_latest,
    )
    if totals != snapshot_counters:
        raise RuntimeError("Hike acknowledgement counters do not match committed point batches")
    if snapshot_latest is None:
        if totals["point_count"] != 0:
            raise RuntimeError("Empty hike acknowledgement state has non-zero points")
    elif totals["point_count"] != snapshot_latest + 1:
        raise RuntimeError("Committed point batches do not form one contiguous sequence")

    if after_sequence is not None:
        if snapshot_latest is None or after_sequence > snapshot_latest:
            raise HTTPException(status_code=409, detail=SYNC_CURSOR_CONFLICT)
        boundary = await batches_collection.find_one(
            {
                "hike_id": hike_id,
                "status": "committed",
                "last_sequence": after_sequence,
            }
        )
        if boundary is None:
            raise HTTPException(status_code=409, detail=SYNC_CURSOR_CONFLICT)
        _validated_reserved_batch(client_hike_id, boundary)

    start_sequence = 0 if after_sequence is None else after_sequence + 1
    receipt_docs: list[dict[str, Any]] = []
    if snapshot_latest is not None and start_sequence <= snapshot_latest:
        receipt_docs = await _find_batch_documents(
            batches_collection,
            {
                "hike_id": hike_id,
                "status": "committed",
                "first_sequence": {"$gte": start_sequence},
                "last_sequence": {"$lte": snapshot_latest},
            },
            length=limit + 1,
        )
        if not receipt_docs or receipt_docs[0].get("first_sequence") != start_sequence:
            raise RuntimeError("Committed point batch receipt boundary is missing")

    has_more = len(receipt_docs) > limit
    returned_docs = receipt_docs[:limit]
    receipts = []
    for batch_doc in returned_docs:
        _validated_reserved_batch(client_hike_id, batch_doc)
        receipts.append(_build_receipt(batch_doc["acknowledgement"]))
    continuation = receipts[-1].last_sequence if has_more else None

    return HikeSyncState(
        client_hike_id=client_hike_id,
        hike_version=hike.get("hike_version", 1),
        lifecycle=hike.get("lifecycle", "recording"),
        latest_sequence=snapshot_latest,
        next_sequence=0 if snapshot_latest is None else snapshot_latest + 1,
        final_sequence=hike.get("final_sequence"),
        **snapshot_counters,
        receipts=receipts,
        has_more=has_more,
        continuation_after_sequence=continuation,
    )
