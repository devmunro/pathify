"""Account-owned exports and resumable primary-store erasure."""
import asyncio
from datetime import datetime, timezone
from xml.sax.saxutils import escape

from bson.json_util import dumps
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from typing import Literal

from db import db
from services.db_utils import resolve_current_user_id
from services.observability import get_logger
from utils.jwt_utils import get_current_user_record

router = APIRouter()
logger = get_logger(__name__)
COLLECTIONS = (
    "live_sessions", "hike_point_batches", "hike_segment_events",
    "hike_metric_revisions", "hike_finalizations", "user_routes", "hikes",
)
PROFILE = ("name", "profile_picture", "bio", "location", "provider", "last_login", "display_name", "email", "picture", "created_at", "preferences",
           "units", "unit_preference", "faves", "favourite_hikes", "faved_hike_ids")


async def export_json(database, owner, user):
    yield '{"profile":' + dumps({k: user[k] for k in PROFILE if k in user})
    for name in COLLECTIONS:
        yield ',"' + name + '":['
        separator = ""
        async for row in database[name].find({"user_id": owner}).batch_size(10):
            for key in ("user_id", "share_id", "token", "token_hash", "share_url"):
                row.pop(key, None)
            yield separator + dumps(row)
            separator = ","
        yield "]"
    yield "}"


async def export_gpx(database, owner):
    yield '<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Pathify" xmlns="http://www.topografix.com/GPX/1/1">'
    async for hike in database.hikes.find({"user_id": owner, "deleted_at": None}):
        yield "<trk><name>" + escape(hike["title"]) + "</name>"
        segment = None
        query = {"user_id": owner, "hike_id": hike["_id"], "status": "committed"}
        async for batch in database.hike_point_batches.find(query).sort("first_sequence", 1).batch_size(10):
            for point in batch["points"]:
                if not point["accepted"]:
                    continue
                current = str(point["segment_id"])
                if current != segment:
                    yield "</trkseg><trkseg>" if segment is not None else "<trkseg>"
                    segment = current
                yield f'<trkpt lat="{point["lat"]}" lon="{point["lng"]}">'
                if point.get("altitude") is not None:
                    yield f'<ele>{point["altitude"]}</ele>'
                observed = point["observed_at"]
                if isinstance(observed, datetime):
                    observed = observed if observed.tzinfo else observed.replace(tzinfo=timezone.utc)
                    observed = observed.isoformat()
                yield "<time>" + escape(observed) + "</time></trkpt>"
        if segment is not None:
            yield "</trkseg>"
        yield "</trk>"
    yield "</gpx>"


@router.get("/me/export/{kind}")
async def download(kind: Literal["json", "gpx"], user=Depends(get_current_user_record)):
    owner = resolve_current_user_id(user)
    stream = export_json(db, owner, user) if kind == "json" else export_gpx(db, owner)
    return StreamingResponse(stream, media_type="application/json" if kind == "json" else "application/gpx+xml",
                             headers={"Cache-Control": "private, no-store",
                                      "Content-Disposition": f'attachment; filename="pathify.{kind}"'})


class DeletionConfirmation(BaseModel):
    confirmation: Literal["DELETE"]


@router.post("/me/deletion", status_code=202)
async def request_deletion(payload: DeletionConfirmation, user=Depends(get_current_user_record)):
    owner = resolve_current_user_id(user)
    await db.users.update_one({"_id": owner}, {"$set": {
        "deletion_pending": True, "is_active": False, "deletion_requested_at": datetime.now(timezone.utc),
    }})
    await db.live_sessions.delete_many({"user_id": owner})
    return {"status": "deletion_pending"}


async def erase_account(database, owner):
    # The user row is the durable request. Remove it last so a restart retries partial cleanup.
    pending = {"_id": owner, "deletion_pending": True}
    if not await database.users.find_one(pending):
        return
    for name in COLLECTIONS:
        await database[name].delete_many({"user_id": owner})
    await database.users.delete_one(pending)


async def deletion_worker():
    while True:
        try:
            async for user in db.users.find({"deletion_pending": True}, {"_id": 1}).limit(25):
                try:
                    await erase_account(db, user["_id"])
                except Exception:
                    logger.error("Account cleanup interrupted. Retrying next cycle.")
        except Exception:
            logger.error("Account cleanup queue unavailable.")
        await asyncio.sleep(30)
