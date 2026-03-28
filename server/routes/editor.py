from fastapi import APIRouter, HTTPException
from db import db
from schemas.editor_hike import EditorHikeOut, EditorHikeCreate
from typing import List
from pydantic import ValidationError
from datetime import datetime, timezone

router = APIRouter()

@router.get("/featured", response_model=List[EditorHikeOut])
async def get_featured_hikes():
    """
    Returns curated Editor Hikes. Skips invalid documents to prevent 500s.
    """
    try:
        hikes_cursor = db.editor_routes.find()
        hikes = await hikes_cursor.to_list(length=20)
        
        results = []
        for h in hikes:
            try:
                h["id"] = str(h["_id"])
                # Pydantic validation check
                results.append(EditorHikeOut(**h))
            except ValidationError as ve:
                print(f"⚠️ Skipping invalid hike {h.get('_id')}: {ve}")
                continue
        return results
    except Exception as e:
        print(f"❌ ERROR in /featured: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")

@router.get("/nearby", response_model=List[EditorHikeOut])
async def get_nearby_editor_hikes(lat: float, lng: float, radius_km: float = 100.0):
    """
    Finds curated editor hikes using GeoJSON. 
    Requires a '2dsphere' index on 'start_location'.
    """
    try:
        query = {
            "start_location": {
                "$nearSphere": {
                    "$geometry": {
                        "type": "Point",
                        "coordinates": [float(lng), float(lat)]
                    },
                    "$maxDistance": float(radius_km) * 1000
                }
            }
        }
        
        hikes_cursor = db.editor_routes.find(query)
        hikes = await hikes_cursor.to_list(length=20)
        
        results = []
        for h in hikes:
            try:
                h["id"] = str(h["_id"])
                results.append(EditorHikeOut(**h))
            except ValidationError as ve:
                print(f"⚠️ Skipping invalid hike {h.get('_id')}: {ve}")
                continue
        return results
    except Exception as e:
        print(f"❌ ERROR in /nearby: {e}")
        # If index is missing or query fails, return empty list instead of 500
        return []

@router.post("/hikes", response_model=EditorHikeOut)
async def create_editor_hike(hike_in: EditorHikeCreate):
    """
    Saves a user-planned hike to the editor collection.
    """
    try:
        hike_dict = hike_in.model_dump()
        hike_dict["created_at"] = datetime.now(timezone.utc)
        
        result = await db.editor_routes.insert_one(hike_dict)
        hike_dict["id"] = str(result.inserted_id)
        
        return EditorHikeOut(**hike_dict)
    except Exception as e:
        print(f"❌ ERROR in POST /hikes: {e}")
        raise HTTPException(status_code=500, detail=str(e))
