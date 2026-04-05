from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException

from core.config import ACTIVITY_FEED_LIMIT, USER_PLANNED_ROUTES_LIMIT
from db import db
from schemas.activity import ActivityResponse
from schemas.editor_hike import EditorHikeCreate, EditorHikeOut
from schemas.hike import HikeCreate, HikeLiveOut, HikeOut, HikeUpdate
from services.hikes_service import (
    build_activity_response,
    build_hike_document,
    build_hike_update,
    build_nearby_query,
    build_share_payload,
    build_user_planned_document,
    rebuild_hike_metrics,
    serialize_activity_item,
    serialize_editor_hike,
    serialize_hike_doc,
    serialize_shared_hike,
)
from services.db_utils import parse_object_id, resolve_current_user_id
from services.observability import get_logger, log_route_exception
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


@router.get("/nearby", response_model=list[HikeOut])
async def get_nearby_hikes(lat: float, lng: float, radius_km: float = 50.0):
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
