from datetime import datetime, timezone
from pymongo import ReturnDocument
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from uuid import UUID

from core.config import (
    ACTIVITY_FEED_LIMIT,
    LIVE_CHEER_RATE_LIMIT_ATTEMPTS,
    LIVE_CHEER_RATE_LIMIT_WINDOW_SECONDS,
    USER_PLANNED_ROUTES_LIMIT,
)
from db import db
from schemas.activity import ActivityResponse
from services.user_service import build_user_stats_pipeline, completed_hike_filter
from schemas.history import (
    DEFAULT_HISTORY_PAGE_SIZE, MAX_HISTORY_CURSOR_LENGTH, MAX_HISTORY_PAGE_SIZE,
    HikeDetailOut, HikeHistoryPageOut,
)
from services.hike_history import get_hike_history_page, get_canonical_hike_detail
from schemas.completion import CompletedHikeOut, HikeFinalizeV2
from schemas.hike import (
    HikeCreate,
    HikeFinalize,
    HikeOut,
    HikeUpdate,
    LiveSessionOut,
    LiveSessionStart,
    LiveSessionStartOut,
    LiveSessionUpdate,
)
from schemas.point_batch import HikeSyncState, MAX_POINT_BATCH_SIZE, MAX_SEQUENCE, PointBatchAck, PointBatchCreate
from schemas.planned_route import UserPlannedRouteCreate, UserPlannedRouteOut
from services.hikes_service import (
    build_activity_response,
    build_hike_update,
    build_live_share_url,
    build_live_session_document,
    build_live_session_update,
    serialize_activity_item,
    serialize_hike_doc,
    serialize_live_session,
    serialize_user_planned_route,
)
from services.hike_idempotency import create_hike_idempotently, finalize_hike_idempotently
from services.completion_publication import publish_completed_hike_v2
from services.planned_route_idempotency import create_user_planned_route_idempotently
from services.point_batch_ingest import ingest_point_batch_idempotently, reconcile_hike_sync_state
from services.db_utils import parse_object_id, resolve_current_user_id
from services.observability import get_logger, log_route_exception
from services.rate_limit import rate_limiter, resolve_request_identity
from utils.jwt_utils import get_current_user_record

router = APIRouter()
logger = get_logger(__name__)


def _limit_cursor(cursor, limit: int):
    return cursor.limit(limit) if hasattr(cursor, "limit") else cursor


@router.post("/hikes", response_model=HikeOut)
async def create_hike(hike: HikeCreate, current_user=Depends(get_current_user_record)):
    try:
        hike_doc = await create_hike_idempotently(db.hikes, hike, current_user)
        return serialize_hike_doc(hike_doc)
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.create_hike", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/hikes/{client_hike_id}/finalise", response_model=HikeOut)
async def finalize_hike(
    client_hike_id: UUID,
    payload: HikeFinalize,
    current_user=Depends(get_current_user_record),
):
    try:
        hike_doc = await finalize_hike_idempotently(
            db.hikes,
            db.hike_point_batches,
            client_hike_id,
            payload,
            current_user,
        )
        return serialize_hike_doc(hike_doc)
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.finalize_hike", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/hikes/{client_hike_id}/finalise-v2", response_model=CompletedHikeOut)
async def finalize_hike_v2(
    client_hike_id: UUID,
    payload: HikeFinalizeV2,
    current_user=Depends(get_current_user_record),
):
    try:
        return await publish_completed_hike_v2(
            db.hikes,
            db.hike_point_batches,
            db.hike_finalizations,
            db.hike_segment_events,
            db.hike_metric_revisions,
            client_hike_id,
            payload,
            current_user,
        )
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.finalize_hike_v2", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/hikes/{client_hike_id}/point-batches", response_model=PointBatchAck)
async def ingest_point_batch(
    client_hike_id: UUID,
    payload: PointBatchCreate,
    current_user=Depends(get_current_user_record),
):
    try:
        return await ingest_point_batch_idempotently(
            db.hikes,
            db.hike_point_batches,
            client_hike_id,
            payload,
            current_user,
        )
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.ingest_point_batch", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/hikes/{client_hike_id}/sync-state", response_model=HikeSyncState)
async def get_hike_sync_state(
    client_hike_id: UUID,
    after_sequence: int | None = Query(default=None, ge=0, le=MAX_SEQUENCE),
    limit: int = Query(default=100, ge=1, le=MAX_POINT_BATCH_SIZE),
    current_user=Depends(get_current_user_record),
):
    try:
        return await reconcile_hike_sync_state(
            db.hikes,
            db.hike_point_batches,
            client_hike_id,
            current_user,
            after_sequence=after_sequence,
            limit=limit,
        )
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.get_hike_sync_state", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.put("/hikes/{hike_id}")
async def update_hike(hike_id: str, hike: HikeUpdate, current_user=Depends(get_current_user_record)):
    try:
        hike_object_id = parse_object_id(hike_id, "Invalid hike id")
        user_object_id = resolve_current_user_id(current_user)
        update_query = build_hike_update(hike)
        result = await db.hikes.update_one(
            {"_id": hike_object_id, "user_id": user_object_id, "deleted_at": None},
            update_query,
        )
        if result.matched_count == 0:
            raise HTTPException(status_code=404, detail="Hike not found")

        return {"status": "updated"}
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.update_hike", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/live/start", response_model=LiveSessionStartOut)
async def start_live_session(payload: LiveSessionStart, current_user=Depends(get_current_user_record)):
    try:
        live_doc = build_live_session_document(payload, current_user)
        await db.live_sessions.insert_one(live_doc)
        return {
            "share_id": live_doc["share_id"],
            "share_url": build_live_share_url(live_doc["share_id"]),
        }
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.start_live_session", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.patch("/live/{share_id}")
async def update_live_session(
    share_id: str,
    payload: LiveSessionUpdate,
    current_user=Depends(get_current_user_record),
):
    try:
        user_object_id = resolve_current_user_id(current_user)
        result = await db.live_sessions.update_one(
            {"share_id": share_id, "user_id": user_object_id, "is_live": True},
            build_live_session_update(payload),
        )
        if result.matched_count == 0:
            raise HTTPException(status_code=404, detail="Live session not found")
        return {"status": "updated"}
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.update_live_session", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/live/{share_id}/stop")
async def stop_live_session(share_id: str, current_user=Depends(get_current_user_record)):
    try:
        user_object_id = resolve_current_user_id(current_user)
        result = await db.live_sessions.update_one(
            {"share_id": share_id, "user_id": user_object_id, "is_live": True},
            {"$set": {"is_live": False, "ended_at": datetime.now(timezone.utc),
                      "path": [], "planned_route": [], "latest_point": None}},
        )
        if result.matched_count == 0 and not await db.live_sessions.find_one(
            {"share_id": share_id, "user_id": user_object_id, "is_live": False}
        ):
            raise HTTPException(status_code=404, detail="Live session not found")
        return {"status": "stopped"}
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.stop_live_session", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/shares")
async def list_shares(current_user=Depends(get_current_user_record)):
    owner = resolve_current_user_id(current_user)
    rows = db.live_sessions.find(
        {"user_id": owner, "revoked_at": None},
        {"_id": 0, "title": 1, "share_id": 1, "is_live": 1, "started_at": 1, "start_time": 1},
    ).sort("created_at", -1).limit(100)
    return await rows.to_list(length=100)


@router.delete("/live/{share_id}")
async def revoke_live_session(share_id: str, current_user=Depends(get_current_user_record)):
    result = await db.live_sessions.update_one(
        {"share_id": share_id, "user_id": resolve_current_user_id(current_user)},
        {"$set": {"is_live": False, "revoked_at": datetime.now(timezone.utc),
                  "path": [], "planned_route": [], "latest_point": None}},
    )
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Live session not found")
    return {"revoked": True}


@router.get("/live/{share_id}", response_model=LiveSessionOut)
async def get_live_session(share_id: str):
    try:
        live_doc = await db.live_sessions.find_one({"share_id": share_id})
        if not live_doc:
            raise HTTPException(status_code=404, detail="Live session not found")
        if live_doc.get("revoked_at") or (not live_doc.get("is_live") and not live_doc.get("ended_at")):
            raise HTTPException(status_code=410, detail="Live session ended")
        return serialize_live_session(live_doc)
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.get_live_session", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/live/{share_id}/cheer")
async def cheer_live_session(share_id: str, request: Request):
    try:
        session = await db.live_sessions.find_one({"share_id": share_id})
        if not session:
            raise HTTPException(status_code=404, detail="Live session not found")
        requester = resolve_request_identity(request, fallback=share_id)
        await rate_limiter.enforce_async(
            "live.cheer",
            f"{share_id}:{requester}",
            LIVE_CHEER_RATE_LIMIT_ATTEMPTS,
            LIVE_CHEER_RATE_LIMIT_WINDOW_SECONDS,
        )
        updated_session = await db.live_sessions.find_one_and_update(
            {"share_id": share_id, "is_live": True},
            {"$inc": {"cheer_count": 1}},
            return_document=ReturnDocument.AFTER,
        )
        if not updated_session:
            raise HTTPException(status_code=410, detail="Live session ended")
        return {"status": "success", "cheer_count": updated_session["cheer_count"]}
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.cheer_live_session", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/hikes", response_model=HikeHistoryPageOut)
async def get_my_hikes(
    limit: int = Query(DEFAULT_HISTORY_PAGE_SIZE, ge=1, le=MAX_HISTORY_PAGE_SIZE),
    cursor: str | None = Query(None, min_length=1, max_length=MAX_HISTORY_CURSOR_LENGTH),
    current_user=Depends(get_current_user_record),
):
    return await get_hike_history_page(db.hikes, current_user, limit=limit, cursor=cursor)


@router.get("/hikes/{client_hike_id}", response_model=HikeDetailOut)
async def get_completed_hike(client_hike_id: UUID, current_user=Depends(get_current_user_record)):
    return await get_canonical_hike_detail(db.hikes, client_hike_id, current_user)


@router.delete("/hikes/{client_hike_id}")
async def delete_completed_hike(client_hike_id: UUID, current_user=Depends(get_current_user_record)):
    owner = resolve_current_user_id(current_user)
    identity = {"user_id": owner, "client_hike_id": str(client_hike_id)}
    hike = await db.hikes.find_one(identity)
    if not hike:
        raise HTTPException(status_code=404, detail="Hike not found")
    if hike["lifecycle"] not in ("synced", "deleted"):
        raise HTTPException(status_code=409, detail="Finish synchronizing before deletion")

    # Preserve only the uniqueness fence required by the hikes validator.
    # The server-generated child identity stays available for interrupted retries.
    if hike["lifecycle"] == "synced":
        now = datetime.now(timezone.utc)
        result = await db.hikes.replace_one(
            {**identity, "_id": hike["_id"], "lifecycle": "synced", "hike_version": hike["hike_version"]},
            {
                **identity, "lifecycle": "deleted", "deleted_at": now,
                "title": "Deleted hike", "start_time": now, "path": [],
                "hike_version": hike["hike_version"] + 1, "create_fingerprint": "0" * 64,
                "point_count": 0, "batch_count": 0, "accepted_count": 0, "rejected_count": 0,
            },
        )
        if not result.matched_count:
            current = await db.hikes.find_one(identity)
            if not current or current["_id"] != hike["_id"] or current["lifecycle"] != "deleted":
                raise HTTPException(status_code=409, detail="Hike changed during deletion")

    # The _id was resolved from the authenticated owner's document, never from the URL.
    children = {"hike_id": hike["_id"]}
    await db.live_sessions.delete_many({**children, "user_id": owner})
    for collection in (db.hike_point_batches, db.hike_segment_events,
                       db.hike_metric_revisions, db.hike_finalizations):
        await collection.delete_many(children)
    return {"deleted": True}


@router.get("/detail/{hike_id}", response_model=HikeOut)
async def get_hike(hike_id: str, current_user=Depends(get_current_user_record)):
    try:
        hike_object_id = parse_object_id(hike_id, "Invalid hike id")
        user_object_id = resolve_current_user_id(current_user)
        hike_doc = await db.hikes.find_one({"_id": hike_object_id, "user_id": user_object_id})
        if not hike_doc or hike_doc.get("lifecycle") == "deleted":
            raise HTTPException(status_code=404, detail="Hike not found")
        return serialize_hike_doc(hike_doc)
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.get_hike", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/user-planned", response_model=UserPlannedRouteOut)
async def create_user_planned_hike(
    hike_in: UserPlannedRouteCreate,
    current_user=Depends(get_current_user_record),
):
    try:
        route_doc = await create_user_planned_route_idempotently(
            db.user_routes,
            hike_in,
            current_user,
        )
        return serialize_user_planned_route(route_doc)
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.create_user_planned", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/user-planned", response_model=list[UserPlannedRouteOut])
async def get_user_planned_hikes(current_user=Depends(get_current_user_record)):
    try:
        user_object_id = resolve_current_user_id(current_user)
        hikes_cursor = _limit_cursor(
            db.user_routes.find({"user_id": user_object_id}).sort("created_at", -1),
            USER_PLANNED_ROUTES_LIMIT,
        )
        hikes = []
        async for hike_doc in hikes_cursor:
            hikes.append(serialize_user_planned_route(hike_doc))
        return hikes[:USER_PLANNED_ROUTES_LIMIT]
    except Exception as exc:
        log_route_exception(logger, "hikes.get_user_planned", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.delete("/user-planned/{hike_id}")
async def delete_user_planned_hike(hike_id: str, current_user=Depends(get_current_user_record)):
    try:
        user_object_id = resolve_current_user_id(current_user)
        try:
            client_route_id = str(UUID(hike_id))
        except (ValueError, AttributeError):
            hike_object_id = parse_object_id(hike_id, "Invalid planned hike id")
            identity = {"_id": hike_object_id, "user_id": user_object_id}
        else:
            identity = {"client_route_id": client_route_id, "user_id": user_object_id}
        result = await db.user_routes.delete_one(identity)
        if result.deleted_count == 0:
            raise HTTPException(status_code=404, detail="Planned hike not found or unauthorized")
        return {"status": "success", "message": "Planned hike deleted"}
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.delete_user_planned", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/activity", response_model=ActivityResponse)
async def get_activity_feed(current_user=Depends(get_current_user_record)):
    try:
        user_object_id = resolve_current_user_id(current_user)
        recorded_cursor = _limit_cursor(
            db.hikes.find(
                {"user_id": user_object_id, **completed_hike_filter()},
                {"path": 0, "points": 0},
            ).sort("start_time", -1),
            ACTIVITY_FEED_LIMIT,
        )
        recorded_hikes = []
        async for hike_doc in recorded_cursor:
            recorded_hikes.append(serialize_activity_item(hike_doc))
        response = build_activity_response(recorded_hikes[:ACTIVITY_FEED_LIMIT])
        totals = await db.hikes.aggregate(build_user_stats_pipeline(user_object_id)).to_list(length=1)
        aggregate = totals[0] if totals else {}
        response.total_hikes = aggregate.get("hike_count", 0)
        response.total_miles = aggregate.get("total_distance", 0.0) / 1.609344
        response.total_elevation = aggregate.get("total_elevation", 0.0)
        return response
    except Exception as exc:
        log_route_exception(logger, "hikes.activity", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
