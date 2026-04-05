from typing import List

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException

from core.config import USER_FAVOURITES_LIMIT
from db import db
from schemas.editor_hike import EditorHikeOut
from schemas.user import UserOut, UserUpdate
from services.db_utils import parse_object_id, resolve_current_user_id
from services.observability import get_logger, log_route_exception
from services.user_service import (
    build_user_stats_pipeline,
    ensure_user_doc,
    parse_favourite_object_ids,
    serialize_faved_hikes,
    serialize_user_doc,
    serialize_user_stats,
    toggle_favourite_id,
)
from utils.jwt_utils import get_current_user_record

router = APIRouter()
logger = get_logger(__name__)


def _limit_cursor(cursor, limit: int):
    return cursor.limit(limit) if hasattr(cursor, "limit") else cursor


@router.get("/me", response_model=UserOut)
async def get_me(current_user=Depends(get_current_user_record)):
    """
    Returns the current logged-in user's info.
    """
    try:
        user_doc = await db.users.find_one({"_id": resolve_current_user_id(current_user)})
        return serialize_user_doc(ensure_user_doc(user_doc))
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "users.get_me", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.patch("/me", response_model=UserOut)
async def update_me(user_update: UserUpdate, current_user=Depends(get_current_user_record)):
    """
    Updates the current user's profile information.
    """
    try:
        update_data = user_update.model_dump(exclude_unset=True)
        if not update_data:
            raise HTTPException(status_code=400, detail="No fields to update")

        await db.users.update_one({"_id": resolve_current_user_id(current_user)}, {"$set": update_data})
        return await get_me(current_user)
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "users.update_me", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/stats")
async def get_user_stats(current_user=Depends(get_current_user_record)):
    """
    Aggregates all hike data for the current user to provide performance stats.
    """
    try:
        pipeline = build_user_stats_pipeline(resolve_current_user_id(current_user))
        result = await db.hikes.aggregate(pipeline).to_list(length=1)
        return serialize_user_stats(result)
    except Exception as exc:
        log_route_exception(logger, "users.stats", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/fave/{hike_id}")
async def toggle_fave_hike(hike_id: str, current_user=Depends(get_current_user_record)):
    """
    Toggles an editor hike in the user's favorites list.
    """
    try:
        user_object_id = resolve_current_user_id(current_user)
        user_doc = ensure_user_doc(await db.users.find_one({"_id": user_object_id}))
        editor_hike = await db.editor_routes.find_one({"_id": parse_object_id(hike_id, "Invalid editor hike id")})
        if not editor_hike:
            raise HTTPException(status_code=404, detail="Editor hike not found")

        current_faves = user_doc.get("faved_hike_ids", [])
        if hike_id not in current_faves and len(current_faves) >= USER_FAVOURITES_LIMIT:
            raise HTTPException(
                status_code=400,
                detail=f"You can only keep {USER_FAVOURITES_LIMIT} favorites at a time",
            )

        action, fave_ids = toggle_favourite_id(current_faves, hike_id)
        await db.users.update_one(
            {"_id": user_object_id},
            {"$set": {"faved_hike_ids": fave_ids}},
        )
        return {"status": "success", "action": action, "faved_hike_ids": fave_ids}
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "users.toggle_fave", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/faves", response_model=List[EditorHikeOut])
async def get_faved_hikes(current_user=Depends(get_current_user_record)):
    """
    Returns full details for all editor hikes favorited by the user.
    """
    try:
        user_doc = ensure_user_doc(await db.users.find_one({"_id": resolve_current_user_id(current_user)}))
        fave_ids = user_doc.get("faved_hike_ids", [])
        if not fave_ids:
            return []

        hikes_cursor = _limit_cursor(
            db.editor_routes.find({"_id": {"$in": parse_favourite_object_ids(fave_ids)}}),
            USER_FAVOURITES_LIMIT,
        )
        hikes = await serialize_faved_hikes(hikes_cursor)
        return hikes[:USER_FAVOURITES_LIMIT]
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "users.get_faves", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
