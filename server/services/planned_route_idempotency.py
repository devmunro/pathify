from __future__ import annotations

from typing import Any

from fastapi import HTTPException
from pymongo.errors import DuplicateKeyError

from core.config import USER_PLANNED_ROUTES_LIMIT
from schemas.planned_route import UserPlannedRouteCreate
from services.db_utils import resolve_current_user_id
from services.hike_idempotency import command_fingerprint
from services.hikes_service import build_user_planned_document


PLANNED_ROUTE_IDENTITY_CONFLICT = "client_route_id is already bound to different planned route data"
PLANNED_ROUTE_LIMIT_DETAIL = (
    f"You can only save {USER_PLANNED_ROUTES_LIMIT} planned routes at a time"
)


async def _count_collection(collection, query: dict[str, Any]) -> int:
    if hasattr(collection, "count_documents"):
        return await collection.count_documents(query)
    return len(await collection.find(query).to_list(length=None))


def _same_create(existing: dict[str, Any], fingerprint: str) -> bool:
    return existing.get("create_fingerprint") == fingerprint


async def _existing_identity_result(collection, identity, fingerprint):
    existing = await collection.find_one(identity)
    if existing is None:
        return None
    if _same_create(existing, fingerprint):
        return existing
    raise HTTPException(status_code=409, detail=PLANNED_ROUTE_IDENTITY_CONFLICT)


async def create_user_planned_route_idempotently(
    collection,
    route: UserPlannedRouteCreate,
    current_user,
) -> dict[str, Any]:
    owner_id = resolve_current_user_id(current_user)

    # Legacy callers remain supported but have no durable identity with which
    # to resolve a lost response or a concurrent quota race.
    if route.client_route_id is None:
        existing_count = await _count_collection(collection, {"user_id": owner_id})
        if existing_count >= USER_PLANNED_ROUTES_LIMIT:
            raise HTTPException(status_code=400, detail=PLANNED_ROUTE_LIMIT_DETAIL)
        document = build_user_planned_document(route, current_user)
        result = await collection.insert_one(document)
        document["_id"] = result.inserted_id
        return document

    client_route_id = str(route.client_route_id)
    fingerprint = command_fingerprint(route)
    identity = {"user_id": owner_id, "client_route_id": client_route_id}

    # Replay must win even when all quota slots are occupied.
    existing = await _existing_identity_result(collection, identity, fingerprint)
    if existing is not None:
        return existing

    # Every unslotted legacy row reserves one of the ten durable slots. The
    # remaining slot range plus a partial unique index makes concurrent creates
    # with different client IDs capacity-safe.
    unslotted_count = await _count_collection(
        collection,
        {"user_id": owner_id, "quota_slot": {"$exists": False}},
    )
    durable_capacity = max(0, USER_PLANNED_ROUTES_LIMIT - unslotted_count)
    if durable_capacity == 0:
        raise HTTPException(status_code=400, detail=PLANNED_ROUTE_LIMIT_DETAIL)

    base_document = build_user_planned_document(route, current_user)
    base_document.update(
        {
            "client_route_id": client_route_id,
            "create_fingerprint": fingerprint,
        }
    )

    for quota_slot in range(durable_capacity):
        document = {**base_document, "quota_slot": quota_slot}
        try:
            result = await collection.insert_one(document)
        except DuplicateKeyError:
            # The collision can be either this same client identity or another
            # request winning the candidate quota slot. Resolve the former and
            # continue allocating after the latter.
            existing = await _existing_identity_result(collection, identity, fingerprint)
            if existing is not None:
                return existing
            continue
        document["_id"] = result.inserted_id
        return document

    # Re-check identity once after exhausting slot races so a winner whose
    # response was lost is still returned before the capacity error.
    existing = await _existing_identity_result(collection, identity, fingerprint)
    if existing is not None:
        return existing
    raise HTTPException(status_code=400, detail=PLANNED_ROUTE_LIMIT_DETAIL)
