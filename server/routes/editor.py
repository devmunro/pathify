from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import ValidationError

from core.config import EDITOR_NEARBY_LIMIT, EDITOR_WRITE_RATE_LIMIT_ATTEMPTS, EDITOR_WRITE_RATE_LIMIT_WINDOW_SECONDS
from db import db
from schemas.editor_hike import EditorHikeCreate, EditorHikeOut
from services.observability import get_logger, log_audit_event, log_route_exception
from services.rate_limit import rate_limiter, resolve_request_identity
from utils.jwt_utils import require_editor_user

router = APIRouter()
logger = get_logger(__name__)


@router.get("/featured", response_model=List[EditorHikeOut])
async def get_featured_hikes():
    """
    Returns curated Editor Hikes. Skips invalid documents to prevent 500s.
    """
    try:
        hikes = await db.editor_routes.find().to_list(length=20)
        results = []
        for hike_doc in hikes:
            try:
                hike_doc["id"] = str(hike_doc["_id"])
                results.append(EditorHikeOut(**hike_doc))
            except ValidationError as exc:
                logger.warning("editor.invalid_featured_hike hike_id=%s error=%s", hike_doc.get("_id"), exc)
        return results
    except Exception as exc:
        log_route_exception(logger, "editor.featured", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/nearby", response_model=List[EditorHikeOut])
async def get_nearby_editor_hikes(
    lat: float = Query(ge=-90, le=90),
    lng: float = Query(ge=-180, le=180),
    radius_km: float = Query(default=100.0, gt=0, le=100),
):
    """
    Finds curated editor hikes using GeoJSON.
    Requires a '2dsphere' index on 'start_location'.
    """
    try:
        query = {
            "start_location": {
                "$nearSphere": {
                    "$geometry": {"type": "Point", "coordinates": [float(lng), float(lat)]},
                    "$maxDistance": float(radius_km) * 1000,
                }
            }
        }
        hikes = await db.editor_routes.find(query).to_list(length=EDITOR_NEARBY_LIMIT)
        results = []
        for hike_doc in hikes:
            try:
                hike_doc["id"] = str(hike_doc["_id"])
                results.append(EditorHikeOut(**hike_doc))
            except ValidationError as exc:
                logger.warning("editor.invalid_nearby_hike hike_id=%s error=%s", hike_doc.get("_id"), exc)
        return results
    except Exception as exc:
        log_route_exception(logger, "editor.nearby", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/hikes", response_model=EditorHikeOut)
async def create_editor_hike(
    hike_in: EditorHikeCreate,
    current_user=Depends(require_editor_user),
    request: Request = None,
):
    """
    Saves a curated hike to the editor collection.
    """
    try:
        requester = resolve_request_identity(request, fallback=current_user["id"])
        await rate_limiter.enforce_async(
            "editor.create_hike",
            f"{requester}:{current_user['id']}",
            EDITOR_WRITE_RATE_LIMIT_ATTEMPTS,
            EDITOR_WRITE_RATE_LIMIT_WINDOW_SECONDS,
        )
        hike_dict = hike_in.model_dump()
        hike_dict["created_at"] = datetime.now(timezone.utc)
        hike_dict["author_user_id"] = current_user["id"]

        result = await db.editor_routes.insert_one(hike_dict)
        hike_dict["id"] = str(result.inserted_id)
        log_audit_event(
            logger,
            "editor.create_hike",
            outcome="success",
            actor_id=current_user["id"],
            actor_email=current_user.get("email"),
            target=str(result.inserted_id),
            metadata={"title": hike_dict.get("title")},
        )
        return EditorHikeOut(**hike_dict)
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "editor.create_hike", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
