from bson import ObjectId
from pymongo import ReturnDocument
from fastapi import APIRouter, Depends, HTTPException, Query, Request

from core.config import (
    ACTIVITY_FEED_LIMIT,
    LIVE_CHEER_RATE_LIMIT_ATTEMPTS,
    LIVE_CHEER_RATE_LIMIT_WINDOW_SECONDS,
    USER_PLANNED_ROUTES_LIMIT,
)
from db import db
from schemas.activity import ActivityResponse
from schemas.editor_hike import EditorHikeCreate, EditorHikeOut
from schemas.hike import (
    HikeCreate,
    HikeLiveOut,
    HikeOut,
    HikeUpdate,
    LiveSessionOut,
    LiveSessionStart,
    LiveSessionStartOut,
    LiveSessionUpdate,
)
from services.hikes_service import (
    build_activity_response,
    build_hike_document,
    build_hike_update,
    build_live_share_url,
    build_live_session_document,
    build_live_session_update,
    build_nearby_query,
    build_share_payload,
    build_user_planned_document,
    rebuild_hike_metrics,
    serialize_activity_item,
    serialize_editor_hike,
    serialize_hike_doc,
    serialize_live_session,
    serialize_shared_hike,
)
from services.db_utils import parse_object_id, resolve_current_user_id
from services.observability import get_logger, log_route_exception
from services.rate_limit import rate_limiter, resolve_request_identity
from utils.jwt_utils import get_current_user_record

router = APIRouter()
logger = get_logger(__name__)


async def _count_collection(collection, query: dict) -> int:
    if hasattr(collection, "count_documents"):
        return await collection.count_documents(query)

    cursor = collection.find(query)
    docs = await cursor.to_list(length=None)
    return len(docs)


def _limit_cursor(cursor, limit: int):
    return cursor.limit(limit) if hasattr(cursor, "limit") else cursor


@router.post("/hikes")
async def create_hike(hike: HikeCreate, current_user=Depends(get_current_user_record)):
    try:
        hike_doc = build_hike_document(hike, current_user)
        result = await db.hikes.insert_one(hike_doc)
        return {"hike_id": str(result.inserted_id)}
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.create_hike", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.put("/hikes/{hike_id}")
async def update_hike(hike_id: str, hike: HikeUpdate, current_user=Depends(get_current_user_record)):
    try:
        hike_object_id = parse_object_id(hike_id, "Invalid hike id")
        user_object_id = resolve_current_user_id(current_user)
        update_query = build_hike_update(hike)
        result = await db.hikes.update_one(
            {"_id": hike_object_id, "user_id": user_object_id},
            update_query,
        )
        if result.matched_count == 0:
            raise HTTPException(status_code=404, detail="Hike not found")

        if hike.path or (hike.is_live is not None):
            hike_doc = await db.hikes.find_one({"_id": hike_object_id})
            update_fields = rebuild_hike_metrics(hike_doc) if hike.path else {}
            if update_fields:
                await db.hikes.update_one({"_id": hike_object_id}, {"$set": update_fields})

        return {"status": "updated"}
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.update_hike", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/hikes/{hike_id}/share")
async def enable_sharing(hike_id: str, current_user=Depends(get_current_user_record)):
    try:
        hike_object_id = parse_object_id(hike_id, "Invalid hike id")
        user_object_id = resolve_current_user_id(current_user)
        hike_doc = await db.hikes.find_one({"_id": hike_object_id, "user_id": user_object_id})
        if not hike_doc:
            raise HTTPException(status_code=404, detail="Hike not found")

        payload = build_share_payload(hike_doc)
        await db.hikes.update_one({"_id": hike_object_id}, {"$set": payload["update"]})
        return {"share_id": payload["share_id"], "share_url": payload["share_url"]}
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.enable_sharing", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/share/{share_id}", response_model=HikeLiveOut)
async def get_shared_hike(share_id: str):
    try:
        hike_doc = await db.hikes.find_one({"share_id": share_id})
        if not hike_doc:
            raise HTTPException(status_code=404, detail="Shared hike not found")
        return serialize_shared_hike(hike_doc)
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.get_shared_hike", exc)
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
            {"share_id": share_id, "user_id": user_object_id},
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
            {"share_id": share_id, "user_id": user_object_id},
            {"$set": {"is_live": False}},
        )
        if result.matched_count == 0:
            raise HTTPException(status_code=404, detail="Live session not found")
        return {"status": "stopped"}
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.stop_live_session", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/live/{share_id}", response_model=LiveSessionOut)
async def get_live_session(share_id: str):
    try:
        live_doc = await db.live_sessions.find_one({"share_id": share_id})
        if not live_doc:
            raise HTTPException(status_code=404, detail="Live session not found")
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
            {"share_id": share_id},
            {"$inc": {"cheer_count": 1}},
            return_document=ReturnDocument.AFTER,
        )
        return {"status": "success", "cheer_count": updated_session["cheer_count"]}
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.cheer_live_session", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/nearby", response_model=list[HikeOut])
async def get_nearby_hikes(
    lat: float = Query(ge=-90, le=90),
    lng: float = Query(ge=-180, le=180),
    radius_km: float = Query(default=50.0, gt=0, le=100),
):
    try:
        hikes_cursor = db.hikes.find(build_nearby_query(lat, lng, radius_km))
        hikes = []
        async for hike_doc in hikes_cursor:
            hikes.append(serialize_hike_doc(hike_doc))
        return hikes
    except Exception as exc:
        log_route_exception(logger, "hikes.nearby", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/hikes", response_model=list[HikeOut])
async def get_my_hikes(current_user=Depends(get_current_user_record)):
    try:
        user_object_id = resolve_current_user_id(current_user)
        hikes_cursor = db.hikes.find({"user_id": user_object_id}).sort("start_time", -1)
        hikes = []
        async for hike_doc in hikes_cursor:
            hikes.append(serialize_hike_doc(hike_doc))
        return hikes
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.get_my_hikes", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/detail/{hike_id}", response_model=HikeOut)
async def get_hike(hike_id: str, current_user=Depends(get_current_user_record)):
    try:
        hike_object_id = parse_object_id(hike_id, "Invalid hike id")
        user_object_id = resolve_current_user_id(current_user)
        hike_doc = await db.hikes.find_one({"_id": hike_object_id, "user_id": user_object_id})
        if not hike_doc:
            raise HTTPException(status_code=404, detail="Hike not found")
        return serialize_hike_doc(hike_doc)
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.get_hike", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/user-planned", response_model=EditorHikeOut)
async def create_user_planned_hike(hike_in: EditorHikeCreate, current_user=Depends(get_current_user_record)):
    try:
        user_object_id = resolve_current_user_id(current_user)
        existing_count = await _count_collection(db.user_routes, {"user_id": user_object_id})
        if existing_count >= USER_PLANNED_ROUTES_LIMIT:
            raise HTTPException(
                status_code=400,
                detail=f"You can only save {USER_PLANNED_ROUTES_LIMIT} planned routes at a time",
            )
        hike_doc = build_user_planned_document(hike_in, current_user)
        result = await db.user_routes.insert_one(hike_doc)
        hike_doc["id"] = str(result.inserted_id)
        return serialize_editor_hike(hike_doc)
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "hikes.create_user_planned", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/user-planned", response_model=list[EditorHikeOut])
async def get_user_planned_hikes(current_user=Depends(get_current_user_record)):
    try:
        user_object_id = resolve_current_user_id(current_user)
        hikes_cursor = _limit_cursor(
            db.user_routes.find({"user_id": user_object_id}).sort("created_at", -1),
            USER_PLANNED_ROUTES_LIMIT,
        )
        hikes = []
        async for hike_doc in hikes_cursor:
            hikes.append(serialize_editor_hike(hike_doc))
        return hikes[:USER_PLANNED_ROUTES_LIMIT]
    except Exception as exc:
        log_route_exception(logger, "hikes.get_user_planned", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.delete("/user-planned/{hike_id}")
async def delete_user_planned_hike(hike_id: str, current_user=Depends(get_current_user_record)):
    try:
        hike_object_id = parse_object_id(hike_id, "Invalid planned hike id")
        user_object_id = resolve_current_user_id(current_user)
        result = await db.user_routes.delete_one({"_id": hike_object_id, "user_id": user_object_id})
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
            db.hikes.find({"user_id": user_object_id}).sort("start_time", -1),
            ACTIVITY_FEED_LIMIT,
        )
        recorded_hikes = []
        async for hike_doc in recorded_cursor:
            recorded_hikes.append(serialize_activity_item(hike_doc))
        return build_activity_response(recorded_hikes[:ACTIVITY_FEED_LIMIT])
    except Exception as exc:
        log_route_exception(logger, "hikes.activity", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
