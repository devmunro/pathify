from fastapi import APIRouter, Depends, HTTPException
from db import db
from utils.jwt_utils import get_current_user
from schemas.hike import HikeCreate, HikeUpdate, HikeOut, GPSPoint, HikeLiveOut
from schemas.editor_hike import EditorHikeCreate, EditorHikeOut
from schemas.activity import ActivityResponse, ActivityItem
import uuid
from bson import ObjectId
from datetime import datetime, timezone
from typing import List, Tuple
import math

router = APIRouter()


# -----------------------------
# Helper: Calculate distance between two GPS points (km)
# -----------------------------
def haversine(lat1, lon1, lat2, lon2):
    R = 6371  # Earth radius in km
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi/2)**2 + math.cos(phi1)*math.cos(phi2)*math.sin(dlambda/2)**2
    return 2 * R * math.asin(math.sqrt(a))


def calculate_metrics(path: List[GPSPoint], initial_distance: float = 0.0, initial_elevation: float = 0.0) -> Tuple[float, float]:
    """
    Calculates incremental distance and elevation gain.
    Returns (total_distance_km, total_elevation_m).
    """
    distance = initial_distance
    elevation = initial_elevation
    
    for i in range(1, len(path)):
        # Distance
        segment_dist = haversine(path[i-1].lat, path[i-1].lng, path[i].lat, path[i].lng)
        distance += segment_dist
        
        # Elevation Gain (only count upward movement)
        if path[i].altitude and path[i-1].altitude:
            climb = path[i].altitude - path[i-1].altitude
            if climb > 0:
                elevation += climb
                
    return distance, elevation


# -----------------------------
# Create a new hike
# -----------------------------
@router.post("/hikes")
async def create_hike(hike: HikeCreate, current_user=Depends(get_current_user)):
    """
    Create a new hike for the logged-in user.

    Args:
        hike (HikeCreate): Data for the hike including optional title, start_time, and initial GPS path.
        current_user (dict, Depends): The currently authenticated user extracted from JWT.

    Returns:
        dict: Contains the newly created hike's ID.
    """
    now_utc = datetime.now(timezone.utc)
    
    if not hike.path:
        raise HTTPException(status_code=400, detail="Hike path cannot be empty")

    # Validate GPS points
    for p in hike.path:
        if not (-90 <= p.lat <= 90) or not (-180 <= p.lng <= 180):
            raise HTTPException(status_code=400, detail="Invalid GPS coordinates")

    # Calculate initial stats
    distance_km, elevation_m = calculate_metrics(hike.path)

    # Store first point as GeoJSON for spatial search
    start_point = {
        "type": "Point",
        "coordinates": [hike.path[0].lng, hike.path[0].lat] # Longitude first!
    }

    result = await db.hikes.insert_one({
        "user_id": ObjectId(current_user["user_id"]),
        "title": hike.title,
        "start_time": hike.start_time,
        "end_time": None,
        "path": [p.model_dump() for p in hike.path],
        "start_location": start_point,
        "cheers": [],
        "distance_km": distance_km,
        "elevation_gain_m": elevation_m,
        "terrain_tags": hike.terrain_tags,
        "is_live": False,
        "share_id": None,
        "created_at": now_utc
    })
    return {"hike_id": str(result.inserted_id)}


# -----------------------------
# Update an existing hike
# -----------------------------
@router.put("/hikes/{hike_id}")

async def update_hike(hike_id: str, hike: HikeUpdate, current_user=Depends(get_current_user)):
    """
    Update an existing hike for the logged-in user.
    Can append new GPS points and/or set the hike's end_time.

    Args:
        hike_id (str): The MongoDB ID of the hike to update.
        hike (HikeUpdate): Fields to update, including optional end_time and path points.
        current_user (dict, Depends): The currently authenticated user extracted from JWT.

    Raises:
        HTTPException: 400 if no valid fields are provided.
        HTTPException: 404 if the hike does not exist for the current user.

    Returns:
        dict: Status message indicating the hike was updated.
    """
    update_data = {}
    push_data = {}

    if hike.end_time:
        update_data["end_time"] = hike.end_time
    if hike.path:
        # Validate GPS points
        for p in hike.path:
            if not (-90 <= p.lat <= 90) or not (-180 <= p.lng <= 180):
                raise HTTPException(status_code=400, detail="Invalid GPS coordinates")
        push_data["path"] = {"$each": [p.model_dump() for p in hike.path]}

    if not update_data and not push_data:
        raise HTTPException(status_code=400, detail="No valid fields to update")

    update_query = {}
    if update_data:
        update_query["$set"] = update_data
    if push_data:
        update_query["$push"] = push_data

    # Update hike
    result = await db.hikes.update_one(
        {"_id": ObjectId(hike_id), "user_id": ObjectId(current_user["user_id"])},
        update_query
    )

    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Hike not found")

    # If is_live was updated in the request, or path points added to a live hike
    if hike.path or (hike.is_live is not None):
        hike_doc = await db.hikes.find_one({"_id": ObjectId(hike_id)})
        
        update_fields = {}
        if hike.path:
            full_path = [GPSPoint(**p) for p in hike_doc["path"]]
            new_dist, new_elev = calculate_metrics(full_path)
            update_fields["distance_km"] = new_dist
            update_fields["elevation_gain_m"] = new_elev
            
        if update_fields:
            await db.hikes.update_one(
                {"_id": ObjectId(hike_id)},
                {"$set": update_fields}
            )

    return {"status": "updated"}


# -----------------------------
# Live Sharing: Enable/Retrieve Share ID
# -----------------------------
@router.post("/hikes/{hike_id}/share")
async def enable_sharing(hike_id: str, current_user=Depends(get_current_user)):
    """Generates a public share_id and enables live tracking."""
    hike = await db.hikes.find_one({
        "_id": ObjectId(hike_id), 
        "user_id": ObjectId(current_user["user_id"])
    })
    
    if not hike:
        raise HTTPException(status_code=404, detail="Hike not found")
        
    share_id = hike.get("share_id")
    if not share_id:
        share_id = str(uuid.uuid4())
        
    await db.hikes.update_one(
        {"_id": ObjectId(hike_id)},
        {"$set": {"share_id": share_id, "is_live": True}}
    )
    
    return {"share_id": share_id, "share_url": f"/hike/share/{share_id}"}


# -----------------------------
# Live Sharing: Public Route (No Auth)
# -----------------------------
@router.get("/share/{share_id}", response_model=HikeLiveOut)
async def get_shared_hike(share_id: str):
    """Public route to view a shared hike by its UUID."""
    hike = await db.hikes.find_one({"share_id": share_id})
    
    if not hike:
        raise HTTPException(status_code=404, detail="Shared hike not found")
        
    return HikeLiveOut(
        title=hike["title"],
        start_time=hike["start_time"],
        end_time=hike.get("end_time"),
        distance_km=hike.get("distance_km", 0.0),
        elevation_gain_m=hike.get("elevation_gain_m", 0.0),
        path=[GPSPoint(**p) for p in hike.get("path", [])],
        terrain_tags=hike.get("terrain_tags", []),
        is_live=hike.get("is_live", False)
    )


# -----------------------------
# Spatial Search: Hikes Near Me
# -----------------------------
@router.get("/nearby", response_model=List[HikeOut])
async def get_nearby_hikes(lat: float, lng: float, radius_km: float = 50.0):
    """
    Finds hikes starting within 'radius_km' of the given lat/lng.
    """
    # MongoDB $near sphere uses radians: radius / 6371 (Earth radius)
    query = {
        "start_location": {
            "$nearSphere": {
                "$geometry": {
                    "type": "Point",
                    "coordinates": [lng, lat]
                },
                "$maxDistance": radius_km * 1000 # Meters
            }
        }
    }
    
    hikes_cursor = db.hikes.find(query)
    hikes = []
    async for hike in hikes_cursor:
        hike["id"] = str(hike["_id"])
        hikes.append(HikeOut(**hike))
    return hikes


# -----------------------------
# Get all hikes for current user
# -----------------------------
@router.get("/hikes", response_model=List[HikeOut])
async def get_my_hikes(current_user=Depends(get_current_user)):
    """
    Retrieve all hikes for the logged-in user.

    Args:
        current_user (dict, Depends): The currently authenticated user extracted from JWT.

    Returns:
        List[HikeOut]: A list of all hikes for the user, including
        start_time, end_time, path, distance_km, and cheers.
    """
    # Sort by start_time descending (newest first)
    hikes_cursor = db.hikes.find({"user_id": ObjectId(current_user["user_id"])}).sort("start_time", -1)
    hikes = []
    async for hike in hikes_cursor:
        hike["id"] = str(hike["_id"])
        hike.setdefault("distance_km", 0.0)
        hike.setdefault("elevation_gain_m", 0.0)
        hike.setdefault("terrain_tags", [])
        hike.setdefault("is_live", False)
        hike.setdefault("share_id", None)
        hike.setdefault("path", [])
        hike.setdefault("cheers", [])
        hikes.append(HikeOut(**hike))
    return hikes


# -----------------------------
# Get a single hike
# -----------------------------
@router.get("/detail/{hike_id}", response_model=HikeOut)
async def get_hike(hike_id: str, current_user=Depends(get_current_user)):
    """
    Retrieve a specific hike for the logged-in user.
    """
    try:
        hike = await db.hikes.find_one({
            "_id": ObjectId(hike_id),
            "user_id": ObjectId(current_user["user_id"])
        })
        if not hike:
            raise HTTPException(status_code=404, detail="Hike not found")
        
        hike["id"] = str(hike["_id"])
        hike.setdefault("distance_km", 0.0)
        hike.setdefault("elevation_gain_m", 0.0)
        hike.setdefault("terrain_tags", [])
        hike.setdefault("is_live", False)
        hike.setdefault("share_id", None)
        hike.setdefault("path", [])
        hike.setdefault("cheers", [])
        return HikeOut(**hike)
    except Exception as e:
        if isinstance(e, HTTPException): raise e
        raise HTTPException(status_code=500, detail=str(e))



# -----------------------------
# Save a user-planned hike
# -----------------------------
@router.post("/user-planned", response_model=EditorHikeOut)
async def create_user_planned_hike(hike_in: EditorHikeCreate, current_user=Depends(get_current_user)):
    """
    Saves a user-planned hike to the user_hikes collection.
    """
    try:
        hike_dict = hike_in.model_dump()
        hike_dict["user_id"] = ObjectId(current_user["user_id"])
        hike_dict["created_at"] = datetime.now(timezone.utc)
        
        if not hike_dict.get("path") or len(hike_dict["path"]) == 0:
             raise HTTPException(status_code=400, detail="Planned hike path cannot be empty")

        # Ensure start_location is properly formatted if missing
        if not hike_dict.get("start_location") and hike_dict.get("path"):
            hike_dict["start_location"] = {
                "type": "Point",
                "coordinates": [hike_dict["path"][0]["lng"], hike_dict["path"][0]["lat"]]
            }
            
        result = await db.user_routes.insert_one(hike_dict)
        hike_dict["id"] = str(result.inserted_id)
        
        return EditorHikeOut(**hike_dict)
    except Exception as e:
        print(f"❌ ERROR in POST /user-planned: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/user-planned", response_model=List[EditorHikeOut])
async def get_user_planned_hikes(current_user=Depends(get_current_user)):
    """
    Retrieve all user-planned hikes for the logged-in user.
    """
    try:
        user_id = ObjectId(current_user["user_id"])
        hikes_cursor = db.user_routes.find({"user_id": user_id}).sort("created_at", -1)
        
        hikes = []
        async for h in hikes_cursor:
            h["id"] = str(h["_id"])
            hikes.append(EditorHikeOut(**h))
            
        return hikes
    except Exception as e:
        print(f"❌ ERROR in GET /user-planned: {e}")
        raise HTTPException(status_code=500, detail=str(e))

    except Exception as e:
        print(f"❌ ERROR in GET /user-planned: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.delete("/user-planned/{hike_id}")
async def delete_user_planned_hike(hike_id: str, current_user=Depends(get_current_user)):
    """
    Deletes a user-planned hike from the user_routes collection.
    """
    try:
        user_id = ObjectId(current_user["user_id"])
        result = await db.user_routes.delete_one({
            "_id": ObjectId(hike_id),
            "user_id": user_id
        })
        
        if result.deleted_count == 0:
            raise HTTPException(status_code=404, detail="Planned hike not found or unauthorized")
            
        return {"status": "success", "message": "Planned hike deleted"}
    except Exception as e:
        print(f"❌ ERROR in DELETE /user-planned/{hike_id}: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/activity", response_model=ActivityResponse)
async def get_activity_feed(current_user=Depends(get_current_user)):
    """Unified feed of recorded hikes only."""
    try:
        user_id = ObjectId(current_user["user_id"])
        
        # Fetch Recorded Hikes only
        recorded_cursor = db.hikes.find({"user_id": user_id}).sort("start_time", -1)
        recorded_hikes = []
        async for h in recorded_cursor:
            dur_sec = h.get("duration", 0)
            if not dur_sec and h.get("end_time") and h.get("start_time"):
                dur_sec = (h["end_time"] - h["start_time"]).total_seconds()
            
            recorded_hikes.append(ActivityItem(
                id=str(h["_id"]),
                title=h.get("title", "Unnamed Hike"),
                type="recorded",
                distance_km=h.get("distance_km", 0.0),
                elevation_gain_m=h.get("elevation_gain_m", 0.0),
                duration_minutes=dur_sec / 60,
                start_time=h.get("start_time"),
                difficulty=h.get("difficulty", 2),
                terrain_tags=h.get("terrain_tags", [])
            ))

        total_dist = sum(h.distance_km for h in recorded_hikes)
        total_elev = sum(h.elevation_gain_m for h in recorded_hikes)
        
        return ActivityResponse(
            items=recorded_hikes,
            total_hikes=len(recorded_hikes),
            total_miles=round(total_dist * 0.621371, 1),
            total_elevation=round(total_elev, 0)
        )
    except Exception as e:
        print(f"❌ ERROR in /hike/activity: {e}")
        raise HTTPException(status_code=500, detail=str(e))
