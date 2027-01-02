from bson import ObjectId
from fastapi import HTTPException

from schemas.editor_hike import EditorHikeOut
from schemas.user import UserOut, normalize_unit_system


def serialize_user_doc(user_doc: dict) -> UserOut:
    return UserOut(
        id=str(user_doc["_id"]),
        email=user_doc.get("email"),
        name=user_doc.get("name"),
        profile_picture=user_doc.get("profile_picture"),
        bio=user_doc.get("bio"),
        location=user_doc.get("location"),
        units=normalize_unit_system(user_doc.get("units")),
        role=user_doc.get("role", "user"),
        created_at=user_doc.get("created_at"),
        last_login=user_doc.get("last_login"),
        email_verified=user_doc.get("email_verified") is True,
        provider=user_doc.get("provider", "local"),
    )


def ensure_user_doc(user_doc: dict | None) -> dict:
    if not user_doc:
        raise HTTPException(status_code=404, detail="User not found")
    return user_doc


def completed_hike_filter():
    # Historical one-shot records predate client IDs. A recorder create alone
    # must not count as a completed hike.
    return {
        "deleted_at": None,
        "$or": [
            {"client_hike_id": None},
            {"path.0": {"$exists": True}},
            {"end_time": {"$ne": None}},
        ],
    }


def build_user_stats_pipeline(user_id: ObjectId):
    return [
        {"$match": {"user_id": user_id}},
        {"$match": completed_hike_filter()},
        {
            "$group": {
                "_id": None,
                "total_distance": {"$sum": "$distance_km"},
                "total_elevation": {"$sum": "$elevation_gain_m"},
                "hike_count": {"$sum": 1},
            }
        },
    ]


def serialize_user_stats(result: list[dict]):
    if not result:
        return {
            "total_distance": 0.0,
            "total_elevation": 0.0,
            "hike_count": 0,
        }

    stats = result[0]
    return {
        "total_distance": round(stats["total_distance"], 2),
        "total_elevation": round(stats["total_elevation"], 1),
        "hike_count": stats["hike_count"],
    }


def toggle_favourite_id(fave_ids: list[str], hike_id: str):
    current = list(fave_ids)
    if hike_id in current:
        current.remove(hike_id)
        return "removed", current
    current.append(hike_id)
    return "added", current


def parse_favourite_object_ids(fave_ids: list[str]):
    return [ObjectId(fid) for fid in fave_ids if ObjectId.is_valid(fid)]


def serialize_faved_hikes(hikes_cursor):
    async def _serialize():
        hikes = []
        async for hike_doc in hikes_cursor:
            hike_doc["id"] = str(hike_doc["_id"])
            hikes.append(EditorHikeOut(**hike_doc))
        return hikes

    return _serialize()
