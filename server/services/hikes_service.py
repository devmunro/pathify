import math
import uuid
from datetime import datetime, timezone

from fastapi import HTTPException

from schemas.activity import ActivityItem, ActivityResponse
from schemas.editor_hike import EditorHikeOut
from schemas.hike import GPSPoint, HikeOut, HikeLiveOut
from services.db_utils import resolve_current_user_id


def haversine(lat1, lon1, lat2, lon2):
    earth_radius_km = 6371
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return 2 * earth_radius_km * math.asin(math.sqrt(a))


def validate_gps_points(path):
    if not path:
        raise HTTPException(status_code=400, detail="Hike path cannot be empty")

    for point in path:
        if not (-90 <= point.lat <= 90) or not (-180 <= point.lng <= 180):
            raise HTTPException(status_code=400, detail="Invalid GPS coordinates")


def calculate_metrics(path, initial_distance: float = 0.0, initial_elevation: float = 0.0):
    distance = initial_distance
    elevation = initial_elevation

    for index in range(1, len(path)):
        previous = path[index - 1]
        current = path[index]
        distance += haversine(previous.lat, previous.lng, current.lat, current.lng)

        if current.altitude is not None and previous.altitude is not None:
            climb = current.altitude - previous.altitude
            if climb > 0:
                elevation += climb

    return distance, elevation


def build_start_location(path):
    return {
        "type": "Point",
        "coordinates": [path[0].lng, path[0].lat],
    }


def build_hike_document(hike, current_user):
    validate_gps_points(hike.path)
    distance_km, elevation_m = calculate_metrics(hike.path)
    now_utc = datetime.now(timezone.utc)

    return {
        "user_id": resolve_current_user_id(current_user),
        "title": hike.title,
        "start_time": hike.start_time,
        "end_time": None,
        "path": [point.model_dump() for point in hike.path],
        "start_location": build_start_location(hike.path),
        "cheers": [],
        "distance_km": distance_km,
        "elevation_gain_m": elevation_m,
        "terrain_tags": hike.terrain_tags,
        "is_live": False,
        "share_id": None,
        "created_at": now_utc,
    }


def build_hike_update(hike):
    update_data = {}
    push_data = {}

    if hike.end_time:
        update_data["end_time"] = hike.end_time
    if hike.path:
        validate_gps_points(hike.path)
        push_data["path"] = {"$each": [point.model_dump() for point in hike.path]}

    if not update_data and not push_data:
        raise HTTPException(status_code=400, detail="No valid fields to update")

    update_query = {}
    if update_data:
        update_query["$set"] = update_data
    if push_data:
        update_query["$push"] = push_data

    return update_query


def rebuild_hike_metrics(hike_doc):
    full_path = [GPSPoint(**point) for point in hike_doc.get("path", [])]
    distance_km, elevation_m = calculate_metrics(full_path)
    return {
        "distance_km": distance_km,
        "elevation_gain_m": elevation_m,
    }


def build_share_payload(hike_doc):
    share_id = hike_doc.get("share_id") or str(uuid.uuid4())
    return {
        "share_id": share_id,
        "share_url": f"/hike/share/{share_id}",
        "update": {"share_id": share_id, "is_live": True},
    }


def serialize_hike_doc(hike_doc):
    hike_doc["id"] = str(hike_doc["_id"])
    hike_doc.setdefault("distance_km", 0.0)
    hike_doc.setdefault("elevation_gain_m", 0.0)
    hike_doc.setdefault("terrain_tags", [])
    hike_doc.setdefault("is_live", False)
    hike_doc.setdefault("share_id", None)
    hike_doc.setdefault("path", [])
    hike_doc.setdefault("cheers", [])
    return HikeOut(**hike_doc)


def serialize_shared_hike(hike_doc):
    return HikeLiveOut(
        title=hike_doc["title"],
        start_time=hike_doc["start_time"],
        end_time=hike_doc.get("end_time"),
        distance_km=hike_doc.get("distance_km", 0.0),
        elevation_gain_m=hike_doc.get("elevation_gain_m", 0.0),
        path=[GPSPoint(**point) for point in hike_doc.get("path", [])],
        terrain_tags=hike_doc.get("terrain_tags", []),
        is_live=hike_doc.get("is_live", False),
    )


def build_nearby_query(lat: float, lng: float, radius_km: float):
    return {
        "start_location": {
            "$nearSphere": {
                "$geometry": {
                    "type": "Point",
                    "coordinates": [lng, lat],
                },
                "$maxDistance": radius_km * 1000,
            }
        }
    }


def build_user_planned_document(hike_in, current_user):
    hike_dict = hike_in.model_dump()
    if not hike_dict.get("path"):
        raise HTTPException(status_code=400, detail="Planned hike path cannot be empty")

    hike_dict["user_id"] = resolve_current_user_id(current_user)
    hike_dict["created_at"] = datetime.now(timezone.utc)
    if not hike_dict.get("start_location"):
        hike_dict["start_location"] = {
            "type": "Point",
            "coordinates": [hike_dict["path"][0]["lng"], hike_dict["path"][0]["lat"]],
        }
    return hike_dict


def serialize_editor_hike(hike_doc):
    hike_doc["id"] = str(hike_doc["_id"]) if "_id" in hike_doc else hike_doc["id"]
    return EditorHikeOut(**hike_doc)


def build_activity_response(recorded_hikes):
    total_dist = sum(item.distance_km for item in recorded_hikes)
    total_elev = sum(item.elevation_gain_m for item in recorded_hikes)
    return ActivityResponse(
        items=recorded_hikes,
        total_hikes=len(recorded_hikes),
        total_miles=round(total_dist * 0.621371, 1),
        total_elevation=round(total_elev, 0),
    )


def serialize_activity_item(hike_doc):
    duration_seconds = hike_doc.get("duration", 0)
    if not duration_seconds and hike_doc.get("end_time") and hike_doc.get("start_time"):
        duration_seconds = (hike_doc["end_time"] - hike_doc["start_time"]).total_seconds()

    return ActivityItem(
        id=str(hike_doc["_id"]),
        title=hike_doc.get("title", "Unnamed Hike"),
        type="recorded",
        distance_km=hike_doc.get("distance_km", 0.0),
        elevation_gain_m=hike_doc.get("elevation_gain_m", 0.0),
        duration_minutes=duration_seconds / 60,
        start_time=hike_doc.get("start_time"),
        difficulty=hike_doc.get("difficulty", 2),
        terrain_tags=hike_doc.get("terrain_tags", []),
    )
