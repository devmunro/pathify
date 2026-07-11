import math
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException

from core.config import PUBLIC_SHARE_BASE_URL
from schemas.activity import ActivityItem, ActivityResponse
from schemas.editor_hike import EditorHikeOut
from schemas.hike import GPSPoint, HikeOut, HikeLiveOut, LiveSessionOut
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
    calculated_distance_km, calculated_elevation_m = calculate_metrics(hike.path)
    now_utc = datetime.now(timezone.utc)
    duration_minutes = hike.duration_minutes or 0.0
    end_time = hike.start_time + timedelta(minutes=duration_minutes) if hike.is_completed else None

    return {
        "user_id": resolve_current_user_id(current_user),
        "title": hike.title,
        "description": hike.description,
        "start_time": hike.start_time,
        "end_time": end_time,
        "path": [point.model_dump() for point in hike.path],
        "start_location": build_start_location(hike.path),
        "cheers": [],
        "distance_km": hike.distance_km if hike.distance_km is not None else calculated_distance_km,
        "duration_minutes": duration_minutes,
        "elevation_gain_m": hike.elevation_gain_m if hike.elevation_gain_m is not None else calculated_elevation_m,
        "difficulty": hike.difficulty,
        "terrain_tags": hike.terrain_tags,
        "is_completed": hike.is_completed,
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
    share_path = f"/hike/share/{share_id}"
    return {
        "share_id": share_id,
        "share_url": f"{PUBLIC_SHARE_BASE_URL}/live/{share_id}" if PUBLIC_SHARE_BASE_URL else share_path,
        "update": {"share_id": share_id, "is_live": True},
    }


def build_live_session_document(payload, current_user):
    now_utc = datetime.now(timezone.utc)
    share_id = str(uuid.uuid4())
    planned_route = [point.model_dump() for point in payload.planned_route]
    return {
        "user_id": resolve_current_user_id(current_user),
        "title": payload.title,
        "start_time": payload.start_time,
        "path": [],
        "planned_route": planned_route,
        "terrain_tags": payload.terrain_tags,
        "distance_km": 0.0,
        "elevation_gain_m": 0.0,
        "latest_point": None,
        "is_live": True,
        "share_id": share_id,
        "cheer_count": 0,
        "created_at": now_utc,
        "updated_at": now_utc,
    }


def build_live_share_url(share_id: str) -> str:
    share_path = f"/live/{share_id}"
    return f"{PUBLIC_SHARE_BASE_URL}{share_path}" if PUBLIC_SHARE_BASE_URL else share_path


def build_live_session_update(payload):
    update_data = {"updated_at": datetime.now(timezone.utc)}

    if payload.latest_point is not None:
        update_data["latest_point"] = payload.latest_point.model_dump()
    if payload.path is not None:
        update_data["path"] = [point.model_dump() for point in payload.path]
    if payload.planned_route is not None:
        update_data["planned_route"] = [point.model_dump() for point in payload.planned_route]
    if payload.distance_km is not None:
        update_data["distance_km"] = payload.distance_km
    if payload.elevation_gain_m is not None:
        update_data["elevation_gain_m"] = payload.elevation_gain_m
    if payload.is_live is not None:
        update_data["is_live"] = payload.is_live

    return {"$set": update_data}


def serialize_hike_doc(hike_doc):
    hike_doc["id"] = str(hike_doc["_id"])
    hike_doc.setdefault("distance_km", 0.0)
    hike_doc.setdefault("description", "")
    hike_doc.setdefault("duration_minutes", 0.0)
    hike_doc.setdefault("elevation_gain_m", 0.0)
    hike_doc.setdefault("difficulty", None)
    hike_doc.setdefault("terrain_tags", [])
    hike_doc.setdefault("is_live", False)
    hike_doc.setdefault("is_completed", False)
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


def serialize_live_session(live_doc):
    return LiveSessionOut(
        title=live_doc["title"],
        start_time=live_doc["start_time"],
        distance_km=live_doc.get("distance_km", 0.0),
        elevation_gain_m=live_doc.get("elevation_gain_m", 0.0),
        path=[GPSPoint(**point) for point in live_doc.get("path", [])],
        planned_route=[GPSPoint(**point) for point in live_doc.get("planned_route", [])],
        terrain_tags=live_doc.get("terrain_tags", []),
        is_live=live_doc.get("is_live", False),
        cheer_count=live_doc.get("cheer_count", 0),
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
        difficulty=hike_doc.get("difficulty"),
        terrain_tags=hike_doc.get("terrain_tags", []),
    )
