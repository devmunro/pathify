import math
import uuid
from datetime import datetime, timezone

from fastapi import HTTPException

from core.config import PUBLIC_SHARE_BASE_URL
from schemas.activity import ActivityItem, ActivityResponse
from schemas.editor_hike import EditorHikeOut
from schemas.hike import GPSPoint, HikeOut, LiveSessionOut
from schemas.planned_route import UserPlannedRouteOut
from services.db_utils import resolve_current_user_id


def _utc_aware(value):
    if isinstance(value, datetime) and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _normalize_point_timestamp(point):
    normalized = dict(point)
    normalized["timestamp"] = _utc_aware(normalized.get("timestamp"))
    return normalized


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
    if hike.path:
        validate_gps_points(hike.path)
    calculated_distance_km, calculated_elevation_m = calculate_metrics(hike.path)
    now_utc = datetime.now(timezone.utc)
    duration_minutes = hike.duration_minutes or 0.0

    document = {
        "user_id": resolve_current_user_id(current_user),
        "route_id": hike.route_id,
        "route_version": hike.route_version,
        "title": hike.title,
        "description": hike.description,
        "start_time": hike.start_time,
        "end_time": None,
        "path": [point.model_dump() for point in hike.path],
        "cheers": [],
        "distance_km": hike.distance_km if hike.distance_km is not None else calculated_distance_km,
        "duration_minutes": duration_minutes,
        "elevation_gain_m": hike.elevation_gain_m if hike.elevation_gain_m is not None else calculated_elevation_m,
        "difficulty": hike.difficulty,
        "terrain_tags": hike.terrain_tags,
        "is_completed": False,
        "created_at": now_utc,
    }
    if hike.path:
        document["start_location"] = build_start_location(hike.path)
    return document


def build_hike_update(hike):
    update_data = {}

    if hike.end_time:
        update_data["end_time"] = hike.end_time
    if hike.terrain_tags is not None:
        update_data["terrain_tags"] = hike.terrain_tags

    if not update_data:
        raise HTTPException(status_code=400, detail="No valid fields to update")

    return {"$set": update_data}


def rebuild_hike_metrics(hike_doc):
    full_path = [GPSPoint(**point) for point in hike_doc.get("path", [])]
    distance_km, elevation_m = calculate_metrics(full_path)
    return {
        "distance_km": distance_km,
        "elevation_gain_m": elevation_m,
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
    if payload.distance_km is not None:
        update_data["distance_km"] = payload.distance_km
    if payload.elevation_gain_m is not None:
        update_data["elevation_gain_m"] = payload.elevation_gain_m

    return {"$set": update_data}


def serialize_hike_doc(hike_doc):
    hike_doc["id"] = str(hike_doc["_id"])
    hike_doc["start_time"] = _utc_aware(hike_doc["start_time"])
    hike_doc["end_time"] = _utc_aware(hike_doc.get("end_time"))
    hike_doc.setdefault("client_hike_id", None)
    hike_doc.setdefault("hike_version", 1)
    hike_doc.setdefault("lifecycle", "synced" if hike_doc.get("is_completed") else "recording")
    hike_doc.setdefault("finalization_id", None)
    hike_doc.setdefault("finalization_version", None)
    hike_doc.setdefault("final_sequence", None)
    hike_doc.setdefault("latest_sequence", None)
    hike_doc.setdefault("route_id", None)
    hike_doc.setdefault("route_version", None)
    hike_doc.setdefault("distance_km", 0.0)
    hike_doc.setdefault("description", "")
    hike_doc.setdefault("duration_minutes", 0.0)
    hike_doc.setdefault("elevation_gain_m", 0.0)
    hike_doc.setdefault("difficulty", None)
    hike_doc.setdefault("terrain_tags", [])
    hike_doc.setdefault("is_completed", False)
    hike_doc["path"] = [_normalize_point_timestamp(point) for point in hike_doc.get("path", [])]
    hike_doc.setdefault("cheers", [])
    return HikeOut(**hike_doc)


def serialize_live_session(live_doc):
    return LiveSessionOut(
        ended_at=_utc_aware(live_doc.get("ended_at")),
        title=live_doc["title"],
        start_time=_utc_aware(live_doc["start_time"]),
        distance_km=live_doc.get("distance_km", 0.0),
        elevation_gain_m=live_doc.get("elevation_gain_m", 0.0),
        path=[GPSPoint(**_normalize_point_timestamp(point)) for point in live_doc.get("path", [])],
        planned_route=[GPSPoint(**_normalize_point_timestamp(point)) for point in live_doc.get("planned_route", [])],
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
    # Omit absent legacy compatibility fields and optional point timestamps so
    # Mongo stores provider geometry rather than fabricated observations.
    hike_dict = hike_in.model_dump(exclude_none=True)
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


def serialize_user_planned_route(route_doc):
    payload = dict(route_doc)
    payload["id"] = str(payload["_id"]) if "_id" in payload else payload["id"]
    payload["created_at"] = _utc_aware(payload["created_at"])
    payload["path"] = [_normalize_point_timestamp(point) for point in payload.get("path", [])]
    return UserPlannedRouteOut(**payload)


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
    canonical = hike_doc.get("finalization_version") == 2 and hike_doc.get("lifecycle") == "synced"
    duration_seconds = hike_doc["metrics"]["elapsed_time_s"] if canonical else hike_doc.get("duration", 0)
    if not canonical and not duration_seconds and hike_doc.get("end_time") and hike_doc.get("start_time"):
        duration_seconds = (hike_doc["end_time"] - hike_doc["start_time"]).total_seconds()

    return ActivityItem(
        id=str(hike_doc["client_hike_id"] if canonical else hike_doc["_id"]),
        title=hike_doc.get("title", "Unnamed Hike"),
        type="recorded",
        distance_km=hike_doc.get("distance_km", 0.0),
        elevation_gain_m=hike_doc.get("elevation_gain_m", 0.0),
        duration_minutes=duration_seconds / 60,
        start_time=hike_doc.get("start_time"),
        difficulty=hike_doc.get("difficulty"),
        terrain_tags=hike_doc.get("terrain_tags", []),
    )
