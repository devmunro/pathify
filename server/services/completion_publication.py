from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import UUID, uuid4

from fastapi import HTTPException
from pydantic import ValidationError
from pymongo import ASCENDING, ReturnDocument
from pymongo.errors import DuplicateKeyError

from schemas.completion import CanonicalMetricsOut, CompletedHikeOut, HikeFinalizeV2
from services.canonical_metrics import (
    DISTANCE_ALGORITHM,
    ELEVATION_ALGORITHM,
    METRIC_PROCESSOR_ALGORITHM,
    MOVING_TIME_ALGORITHM,
    SIMPLIFICATION_ALGORITHM,
    calculate_canonical_metrics,
)
from services.db_utils import resolve_current_user_id
from services.hike_idempotency import (
    FINALIZATION_CONFLICT,
    FINAL_SEQUENCE_CONFLICT,
    PENDING_BATCH_CONFLICT,
    _database_datetime,
    command_fingerprint,
)


EVENT_IDENTITY_CONFLICT = "event_id is already bound to different lifecycle data"
PUBLICATION_RESERVATION_CONFLICT = "Another immutable hike finalization is already reserved"
CANONICAL_METRIC_CONFLICT = "Acknowledged hike data cannot produce bounded canonical metrics"
ACTIVE_LIFECYCLES = {"recording", "paused", "interrupted", "sync_pending"}


def _aware(value: Any) -> Any:
    if isinstance(value, datetime) and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _bson_datetime(value: Any) -> Any:
    """Canonicalize persisted clocks to MongoDB's UTC millisecond precision."""
    if not isinstance(value, datetime):
        return value
    aware = _aware(value).astimezone(timezone.utc)
    return aware.replace(microsecond=(aware.microsecond // 1_000) * 1_000)


def _normalized_publication_document(document: dict[str, Any]) -> dict[str, Any]:
    normalized = dict(document)
    normalized["end_time"] = _bson_datetime(normalized.get("end_time"))
    normalized_events = []
    for stored_event in normalized.get("events", []):
        event = dict(stored_event)
        event["occurred_at"] = _bson_datetime(event.get("occurred_at"))
        event["recorded_at"] = _bson_datetime(event.get("recorded_at"))
        normalized_events.append(event)
    normalized["events"] = normalized_events
    provisional = dict(normalized.get("provisional_metrics", {}))
    version = dict(provisional.get("version", {}))
    version["calculated_at"] = _bson_datetime(version.get("calculated_at"))
    provisional["version"] = version
    normalized["provisional_metrics"] = provisional
    return normalized


def _publication_from_reservation(reservation: dict[str, Any]) -> HikeFinalizeV2:
    try:
        return HikeFinalizeV2.model_validate(
            _normalized_publication_document(reservation["publication"])
        )
    except (KeyError, ValidationError) as exc:
        raise RuntimeError("Stored finalization reservation violates the v2 contract") from exc


def serialize_completed_hike(hike: dict[str, Any]) -> CompletedHikeOut:
    metrics = dict(hike.get("metrics", {}))
    metric_version = dict(metrics.get("version", {}))
    metric_version["calculated_at"] = _aware(metric_version.get("calculated_at"))
    metrics["version"] = metric_version
    return CompletedHikeOut.model_validate(
        {
            "schema_version": 1,
            "id": str(hike["_id"]),
            "client_hike_id": hike["client_hike_id"],
            "hike_version": hike["hike_version"],
            "lifecycle": hike["lifecycle"],
            "finalization_id": hike["finalization_id"],
            "finalization_version": hike["finalization_version"],
            "final_sequence": hike.get("final_sequence"),
            "latest_sequence": hike.get("latest_sequence"),
            "route_id": hike.get("route_id"),
            "route_version": hike.get("route_version"),
            "title": hike["title"],
            "notes": hike.get("notes"),
            "start_time": _aware(hike["start_time"]),
            "end_time": _aware(hike["end_time"]),
            "metrics": metrics,
            "current_metric_revision_id": hike["current_metric_revision_id"],
            "terrain_tags": hike.get("terrain_tags", []),
            "created_at": _aware(hike["created_at"]),
            "updated_at": _aware(hike["updated_at"]),
        }
    )


async def _sorted_documents(collection, query: dict[str, Any], field_name: str) -> list[dict[str, Any]]:
    cursor = collection.find(query).sort(field_name, ASCENDING)
    if hasattr(cursor, "to_list"):
        return await cursor.to_list(length=None)
    return [document async for document in cursor]


async def _acknowledged_input(
    batches_collection,
    hike: dict[str, Any],
    client_hike_id: UUID,
    final_sequence: int | None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    from services.point_batch_ingest import _validated_reserved_batch

    query: dict[str, Any] = {"hike_id": hike["_id"], "status": "committed"}
    if final_sequence is None:
        if await batches_collection.find_one(query) is not None:
            raise RuntimeError("Committed point batches exist without a final sequence")
        if any(hike.get(field_name, 0) for field_name in ("batch_count", "point_count", "accepted_count", "rejected_count")):
            raise RuntimeError("Hike counters claim point data without a final sequence")
        return [], []

    query["last_sequence"] = {"$lte": final_sequence}
    batch_documents = await _sorted_documents(
        batches_collection,
        query,
        "first_sequence",
    )
    expected_sequence = 0
    points: list[dict[str, Any]] = []
    receipts: list[dict[str, Any]] = []
    accepted_count = 0

    for batch_document in batch_documents:
        batch = _validated_reserved_batch(client_hike_id, batch_document)
        if batch.first_sequence != expected_sequence:
            raise RuntimeError("Acknowledged point batches are not contiguous")
        serialized_points = [point.model_dump(mode="python") for point in batch.points]
        if [point["sequence"] for point in serialized_points] != list(
            range(batch.first_sequence, batch.last_sequence + 1)
        ):
            raise RuntimeError("Acknowledged point observations are not contiguous")
        points.extend(serialized_points)
        accepted_count += sum(1 for point in serialized_points if point["accepted"])
        receipts.append(
            {
                "batch_id": str(batch.batch_id),
                "device_session_id": batch.device_session_id,
                "first_sequence": batch.first_sequence,
                "last_sequence": batch.last_sequence,
                "point_count": len(batch.points),
                "accepted_count": batch_document["accepted_count"],
                "checksum": batch.checksum,
            }
        )
        expected_sequence = batch.last_sequence + 1

    if expected_sequence != final_sequence + 1:
        raise RuntimeError("Acknowledged point high-water does not match final_sequence")
    if len(batch_documents) != hike.get("batch_count"):
        raise RuntimeError("Hike batch_count does not match acknowledged input")
    if len(points) != hike.get("point_count"):
        raise RuntimeError("Hike point_count does not match acknowledged input")
    if accepted_count != hike.get("accepted_count"):
        raise RuntimeError("Hike accepted_count does not match acknowledged input")
    if len(points) - accepted_count != hike.get("rejected_count"):
        raise RuntimeError("Hike rejected_count does not match acknowledged input")
    return points, receipts


def _event_documents(
    reservation: dict[str, Any],
    publication: HikeFinalizeV2,
) -> list[dict[str, Any]]:
    documents = []
    for event in publication.events:
        event_data = event.model_dump(mode="python")
        documents.append(
            {
                "user_id": reservation["user_id"],
                "hike_id": reservation["hike_id"],
                "client_hike_id": reservation["client_hike_id"],
                "finalization_id": reservation["finalization_id"],
                **event_data,
                "event_fingerprint": command_fingerprint(event),
                "created_at": reservation["calculated_at"],
            }
        )
    return documents


async def _write_events(events_collection, event_documents: list[dict[str, Any]]) -> None:
    for document in event_documents:
        identity = {
            "user_id": document["user_id"],
            "hike_id": document["hike_id"],
            "event_id": document["event_id"],
        }
        try:
            result = await events_collection.insert_one(document)
            document["_id"] = result.inserted_id
        except DuplicateKeyError:
            existing = await events_collection.find_one(identity)
            if existing is None or existing.get("event_fingerprint") != document["event_fingerprint"]:
                raise HTTPException(status_code=409, detail=EVENT_IDENTITY_CONFLICT)


def _metric_input_fingerprint(
    receipts: list[dict[str, Any]],
    event_documents: list[dict[str, Any]],
    final_sequence: int | None,
) -> str:
    return command_fingerprint(
        {
            "processor_algorithm": METRIC_PROCESSOR_ALGORITHM,
            "distance_algorithm": DISTANCE_ALGORITHM,
            "elevation_algorithm": ELEVATION_ALGORITHM,
            "moving_time_algorithm": MOVING_TIME_ALGORITHM,
            "simplification_algorithm": SIMPLIFICATION_ALGORITHM,
            "input_high_water_sequence": final_sequence,
            "batches": receipts,
            "events": [
                {
                    "event_id": event["event_id"],
                    "event_order": event["event_order"],
                    "event_fingerprint": event["event_fingerprint"],
                }
                for event in event_documents
            ],
        }
    )


def _bounded_canonical_metrics(
    points: list[dict[str, Any]],
    publication: HikeFinalizeV2,
    calculated_at: datetime,
) -> dict[str, Any]:
    try:
        metrics = CanonicalMetricsOut.model_validate(
            calculate_canonical_metrics(
                points,
                [event.model_dump(mode="python") for event in publication.events],
                end_time=publication.end_time,
                calculated_at=_aware(calculated_at),
            )
        )
    except ValidationError as exc:
        raise HTTPException(status_code=409, detail=CANONICAL_METRIC_CONFLICT) from exc
    return metrics.model_dump(mode="python")


async def _write_metric_revision(revisions_collection, revision: dict[str, Any]) -> None:
    identity = {
        "user_id": revision["user_id"],
        "hike_id": revision["hike_id"],
        "revision_id": revision["revision_id"],
    }
    try:
        result = await revisions_collection.insert_one(revision)
        revision["_id"] = result.inserted_id
    except DuplicateKeyError:
        existing = await revisions_collection.find_one(identity)
        if existing is None or existing.get("revision_fingerprint") != revision["revision_fingerprint"]:
            raise RuntimeError("Metric revision identity is bound to inconsistent canonical data")


async def _mark_reservation_aborted(finalizations_collection, reservation: dict[str, Any], reason: str) -> None:
    await finalizations_collection.find_one_and_update(
        {"_id": reservation["_id"], "status": "pending"},
        {
            "$set": {
                "status": "aborted",
                "abort_reason": reason,
                "aborted_at": datetime.now(timezone.utc),
            }
        },
        return_document=ReturnDocument.AFTER,
    )


def _validate_hike_for_publication(hike: dict[str, Any], publication: HikeFinalizeV2) -> None:
    if hike.get("finalization_id") is not None:
        raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)
    if hike.get("hike_version") != publication.expected_hike_version:
        raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)
    if hike.get("lifecycle") not in ACTIVE_LIFECYCLES:
        raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)
    if publication.end_time < _database_datetime(hike["start_time"]):
        raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)
    if publication.events[0].occurred_at != _database_datetime(hike["start_time"]):
        raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)
    if publication.final_sequence != hike.get("latest_sequence"):
        raise HTTPException(status_code=409, detail=FINAL_SEQUENCE_CONFLICT)
    if publication.route_id != hike.get("route_id") or publication.route_version != hike.get("route_version"):
        raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)


async def _freeze_reserved_hike(
    hikes_collection,
    batches_collection,
    finalizations_collection,
    reservation: dict[str, Any],
    publication: HikeFinalizeV2,
) -> dict[str, Any]:
    """Repair the crash cut between reservation insert and the hike freeze CAS."""
    from services.point_batch_ingest import has_pending_point_batches, repair_pending_point_batches

    current_user = {"_id": reservation["user_id"]}
    client_hike_id = UUID(reservation["client_hike_id"])
    try:
        hike = await repair_pending_point_batches(
            hikes_collection,
            batches_collection,
            client_hike_id,
            current_user,
        )
        if await has_pending_point_batches(batches_collection, hike["_id"]):
            raise HTTPException(status_code=409, detail=PENDING_BATCH_CONFLICT)
        if hike.get("finalization_id") is not None:
            if (
                hike.get("finalization_id") == reservation["finalization_id"]
                and hike.get("finalization_fingerprint") == reservation["command_fingerprint"]
                and hike.get("finalization_version") == 2
            ):
                return hike
            raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)
        if (
            hike.get("lifecycle") == "publishing"
            and hike.get("publication_reservation_id") == reservation["finalization_id"]
            and hike.get("publication_fingerprint") == reservation["command_fingerprint"]
        ):
            return hike
        _validate_hike_for_publication(hike, publication)
        points, _ = await _acknowledged_input(
            batches_collection,
            hike,
            client_hike_id,
            publication.final_sequence,
        )
        _bounded_canonical_metrics(points, publication, reservation["calculated_at"])
    except HTTPException as exc:
        await _mark_reservation_aborted(
            finalizations_collection,
            reservation,
            (
                "canonical_metric_out_of_bounds"
                if exc.detail == CANONICAL_METRIC_CONFLICT
                else "hike_compare_and_swap_lost"
            ),
        )
        raise

    hike_identity = {
        "user_id": reservation["user_id"],
        "client_hike_id": reservation["client_hike_id"],
    }
    frozen = await hikes_collection.find_one_and_update(
        {
            **hike_identity,
            "hike_version": publication.expected_hike_version,
            "lifecycle": {"$in": sorted(ACTIVE_LIFECYCLES)},
            "latest_sequence": publication.final_sequence,
            "finalization_id": {"$exists": False},
            "publication_reservation_id": {"$exists": False},
        },
        {
            "$set": {
                "lifecycle": "publishing",
                "publication_reservation_id": reservation["finalization_id"],
                "publication_fingerprint": reservation["command_fingerprint"],
                "updated_at": _aware(reservation["calculated_at"]),
            }
        },
        return_document=ReturnDocument.AFTER,
    )
    if frozen is not None:
        return frozen

    current = await hikes_collection.find_one(hike_identity)
    if (
        current is not None
        and current.get("finalization_id") == reservation["finalization_id"]
        and current.get("finalization_fingerprint") == reservation["command_fingerprint"]
        and current.get("finalization_version") == 2
    ):
        return current
    if (
        current is not None
        and current.get("lifecycle") == "publishing"
        and current.get("publication_reservation_id") == reservation["finalization_id"]
        and current.get("publication_fingerprint") == reservation["command_fingerprint"]
    ):
        return current

    await _mark_reservation_aborted(
        finalizations_collection,
        reservation,
        "hike_compare_and_swap_lost",
    )
    raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)


async def _repair_publication(
    hikes_collection,
    batches_collection,
    finalizations_collection,
    events_collection,
    revisions_collection,
    reservation: dict[str, Any],
) -> CompletedHikeOut:
    publication = _publication_from_reservation(reservation)
    hike_identity = {
        "user_id": reservation["user_id"],
        "client_hike_id": reservation["client_hike_id"],
    }
    hike = await hikes_collection.find_one(hike_identity)
    if hike is None:
        raise HTTPException(status_code=404, detail="Hike not found")

    if hike.get("finalization_id") is not None:
        if (
            hike.get("finalization_id") != reservation["finalization_id"]
            or hike.get("finalization_fingerprint") != reservation["command_fingerprint"]
            or hike.get("finalization_version") != 2
        ):
            raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)
        acknowledgement = serialize_completed_hike(hike)
        await finalizations_collection.find_one_and_update(
            {"_id": reservation["_id"], "status": "pending"},
            {
                "$set": {
                    "status": "committed",
                    "acknowledgement": acknowledgement.model_dump(mode="python"),
                    "committed_at": _aware(hike["updated_at"]),
                }
            },
            return_document=ReturnDocument.AFTER,
        )
        return acknowledgement

    if hike.get("lifecycle") in ACTIVE_LIFECYCLES and hike.get("publication_reservation_id") is None:
        hike = await _freeze_reserved_hike(
            hikes_collection,
            batches_collection,
            finalizations_collection,
            reservation,
            publication,
        )
    if hike.get("finalization_id") is not None:
        if (
            hike.get("finalization_id") != reservation["finalization_id"]
            or hike.get("finalization_fingerprint") != reservation["command_fingerprint"]
            or hike.get("finalization_version") != 2
        ):
            raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)
        acknowledgement = serialize_completed_hike(hike)
        await finalizations_collection.find_one_and_update(
            {"_id": reservation["_id"], "status": "pending"},
            {
                "$set": {
                    "status": "committed",
                    "acknowledgement": acknowledgement.model_dump(mode="python"),
                    "committed_at": _aware(hike["updated_at"]),
                }
            },
            return_document=ReturnDocument.AFTER,
        )
        return acknowledgement
    if (
        hike.get("lifecycle") != "publishing"
        or hike.get("publication_reservation_id") != reservation["finalization_id"]
        or hike.get("publication_fingerprint") != reservation["command_fingerprint"]
    ):
        raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)

    event_documents = _event_documents(reservation, publication)
    await _write_events(events_collection, event_documents)
    points, receipts = await _acknowledged_input(
        batches_collection,
        hike,
        UUID(reservation["client_hike_id"]),
        publication.final_sequence,
    )
    canonical_metrics = _bounded_canonical_metrics(
        points,
        publication,
        reservation["calculated_at"],
    )
    input_fingerprint = _metric_input_fingerprint(
        receipts,
        event_documents,
        publication.final_sequence,
    )
    revision = {
        "schema_version": 1,
        "revision_id": reservation["metric_revision_id"],
        "user_id": reservation["user_id"],
        "hike_id": reservation["hike_id"],
        "client_hike_id": reservation["client_hike_id"],
        "finalization_id": reservation["finalization_id"],
        "processor_algorithm": METRIC_PROCESSOR_ALGORITHM,
        "input_high_water_sequence": publication.final_sequence,
        "input_fingerprint": input_fingerprint,
        "provisional_evidence_fingerprint": command_fingerprint(publication.provisional_metrics),
        "metrics": canonical_metrics,
        "calculated_at": _aware(reservation["calculated_at"]),
    }
    revision["revision_fingerprint"] = command_fingerprint(
        {
            **revision,
            "user_id": str(revision["user_id"]),
            "hike_id": str(revision["hike_id"]),
        }
    )
    await _write_metric_revision(revisions_collection, revision)

    await finalizations_collection.find_one_and_update(
        {"_id": reservation["_id"], "status": "pending"},
        {
            "$set": {
                "input_fingerprint": input_fingerprint,
                "metric_revision_fingerprint": revision["revision_fingerprint"],
                "calculated_metrics": canonical_metrics,
            }
        },
        return_document=ReturnDocument.AFTER,
    )

    final_fields = {
        "title": publication.title,
        "description": publication.notes or "",
        "notes": publication.notes,
        "end_time": publication.end_time,
        "finalization_id": reservation["finalization_id"],
        "finalization_version": 2,
        "finalization_fingerprint": reservation["command_fingerprint"],
        "final_sequence": publication.final_sequence,
        "lifecycle": "synced",
        "is_completed": True,
        "metrics": canonical_metrics,
        "current_metric_revision_id": reservation["metric_revision_id"],
        "distance_km": canonical_metrics["distance_m"] / 1_000,
        "duration_minutes": canonical_metrics["elapsed_time_s"] / 60,
        "elevation_gain_m": canonical_metrics["elevation_gain_m"],
        "path": [],
        "finalized_at": _aware(reservation["calculated_at"]),
        "updated_at": _aware(reservation["calculated_at"]),
    }
    updated = await hikes_collection.find_one_and_update(
        {
            **hike_identity,
            "hike_version": publication.expected_hike_version,
            "lifecycle": "publishing",
            "publication_reservation_id": reservation["finalization_id"],
            "publication_fingerprint": reservation["command_fingerprint"],
            "finalization_id": {"$exists": False},
        },
        {
            "$set": final_fields,
            "$unset": {"publication_reservation_id": "", "publication_fingerprint": ""},
            "$inc": {"hike_version": 1},
        },
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        current = await hikes_collection.find_one(hike_identity)
        if (
            current is None
            or current.get("finalization_id") != reservation["finalization_id"]
            or current.get("finalization_fingerprint") != reservation["command_fingerprint"]
            or current.get("finalization_version") != 2
        ):
            raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)
        updated = current

    acknowledgement = serialize_completed_hike(updated)
    await finalizations_collection.find_one_and_update(
        {"_id": reservation["_id"], "status": "pending"},
        {
            "$set": {
                "status": "committed",
                "acknowledgement": acknowledgement.model_dump(mode="python"),
                "committed_at": _aware(updated["updated_at"]),
            }
        },
        return_document=ReturnDocument.AFTER,
    )
    return acknowledgement


async def publish_completed_hike_v2(
    hikes_collection,
    batches_collection,
    finalizations_collection,
    events_collection,
    revisions_collection,
    client_hike_id: UUID,
    publication: HikeFinalizeV2,
    current_user,
) -> CompletedHikeOut:
    owner_id = resolve_current_user_id(current_user)
    client_id = str(client_hike_id)
    finalization_id = str(publication.finalization_id)
    publication_document = _normalized_publication_document(
        publication.model_dump(mode="python")
    )
    publication_document["finalization_id"] = finalization_id
    # Use the same value before and after a Mongo round trip. This makes the
    # immutable fingerprint, event facts, metric revision, and response stable
    # for both concurrent workers and a lost-response retry.
    publication = HikeFinalizeV2.model_validate(publication_document)
    command_fingerprint_value = command_fingerprint(publication)
    hike_identity = {"user_id": owner_id, "client_hike_id": client_id}

    hike = await hikes_collection.find_one(hike_identity)
    if hike is None:
        raise HTTPException(status_code=404, detail="Hike not found")

    reservation_identity = {
        "user_id": owner_id,
        "hike_id": hike["_id"],
        "finalization_id": finalization_id,
    }
    existing_reservation = await finalizations_collection.find_one(reservation_identity)
    if existing_reservation is not None:
        if existing_reservation.get("command_fingerprint") != command_fingerprint_value:
            raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)
        if existing_reservation.get("status") == "aborted":
            raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)
        return await _repair_publication(
            hikes_collection,
            batches_collection,
            finalizations_collection,
            events_collection,
            revisions_collection,
            existing_reservation,
        )

    if hike.get("finalization_id") is not None:
        raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)

    from services.point_batch_ingest import has_pending_point_batches, repair_pending_point_batches

    hike = await repair_pending_point_batches(
        hikes_collection,
        batches_collection,
        client_hike_id,
        current_user,
    )
    if await has_pending_point_batches(batches_collection, hike["_id"]):
        raise HTTPException(status_code=409, detail=PENDING_BATCH_CONFLICT)
    _validate_hike_for_publication(hike, publication)

    calculated_at = _bson_datetime(datetime.now(timezone.utc))
    reservation = {
        "user_id": owner_id,
        "hike_id": hike["_id"],
        "client_hike_id": client_id,
        "finalization_id": finalization_id,
        "finalization_version": 2,
        "command_fingerprint": command_fingerprint_value,
        "publication": publication_document,
        "status": "pending",
        "metric_revision_id": str(uuid4()),
        "calculated_at": calculated_at,
        "created_at": calculated_at,
    }
    try:
        result = await finalizations_collection.insert_one(reservation)
        reservation["_id"] = result.inserted_id
    except DuplicateKeyError:
        existing_reservation = await finalizations_collection.find_one(reservation_identity)
        if existing_reservation is not None:
            if existing_reservation.get("command_fingerprint") != command_fingerprint_value:
                raise HTTPException(status_code=409, detail=FINALIZATION_CONFLICT)
            return await _repair_publication(
                hikes_collection,
                batches_collection,
                finalizations_collection,
                events_collection,
                revisions_collection,
                existing_reservation,
            )
        raise HTTPException(status_code=409, detail=PUBLICATION_RESERVATION_CONFLICT)

    await _freeze_reserved_hike(
        hikes_collection,
        batches_collection,
        finalizations_collection,
        reservation,
        publication,
    )

    return await _repair_publication(
        hikes_collection,
        batches_collection,
        finalizations_collection,
        events_collection,
        revisions_collection,
        reservation,
    )
