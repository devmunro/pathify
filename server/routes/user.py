from fastapi import APIRouter, HTTPException, Depends
from bson import ObjectId
from db import db
from schemas.user import UserOut, UserUpdate
from schemas.editor_hike import EditorHikeOut
from utils.jwt_utils import get_current_user
from typing import List

router = APIRouter()

@router.get("/me", response_model=UserOut)
async def get_me(current_user=Depends(get_current_user)):
    """
    Returns the current logged-in user's info.
    """
    user_id = ObjectId(current_user["user_id"])
    user_doc = await db.users.find_one({"_id": user_id})
    if not user_doc:
        raise HTTPException(status_code=404, detail="User not found")

    # Map MongoDB document to UserOut Pydantic model
    return UserOut(
        id=str(user_doc["_id"]),
        email=user_doc.get("email"),
        name=user_doc.get("name"),
        profile_picture=user_doc.get("profile_picture"),
        bio=user_doc.get("bio"),
        location=user_doc.get("location"),
        units=user_doc.get("units", "metric"),
        created_at=user_doc.get("created_at"),
        last_login=user_doc.get("last_login"),
        provider=user_doc.get("provider", "local")
    )

@router.patch("/me", response_model=UserOut)
async def update_me(user_update: UserUpdate, current_user=Depends(get_current_user)):
    """
    Updates the current user's profile information.
    """
    user_id = ObjectId(current_user["user_id"])
    
    # Extract only provided fields
    update_data = user_update.model_dump(exclude_unset=True)
    if not update_data:
        raise HTTPException(status_code=400, detail="No fields to update")

    await db.users.update_one({"_id": user_id}, {"$set": update_data})
    
    # Return updated user
    return await get_me(current_user)

@router.get("/stats")
async def get_user_stats(current_user=Depends(get_current_user)):
    """
    Aggregates all hike data for the current user to provide performance stats.
    """
    user_id = ObjectId(current_user["user_id"])
    
    pipeline = [
        {"$match": {"user_id": user_id}},
        {"$group": {
            "_id": None,
            "total_distance": {"$sum": "$distance_km"},
            "total_elevation": {"$sum": "$elevation_gain_m"},
            "hike_count": {"$sum": 1}
        }}
    ]
    
    result = await db.hikes.aggregate(pipeline).to_list(length=1)
    
    if not result:
        return {
            "total_distance": 0.0,
            "total_elevation": 0.0,
            "hike_count": 0
        }
        
    stats = result[0]
    return {
        "total_distance": round(stats["total_distance"], 2),
        "total_elevation": round(stats["total_elevation"], 1),
        "hike_count": stats["hike_count"]
    }

@router.post("/fave/{hike_id}")
async def toggle_fave_hike(hike_id: str, current_user=Depends(get_current_user)):
    """
    Toggles an editor hike in the user's favorites list.
    """
    user_id = ObjectId(current_user["user_id"])
    user = await db.users.find_one({"_id": user_id})
    
    faves = user.get("faved_hike_ids", [])
    if hike_id in faves:
        faves.remove(hike_id)
        action = "removed"
    else:
        faves.append(hike_id)
        action = "added"
        
    await db.users.update_one({"_id": user_id}, {"$set": {"faved_hike_ids": faves}})
    return {"status": "success", "action": action, "faved_hike_ids": faves}

@router.get("/faves", response_model=List[EditorHikeOut])
async def get_faved_hikes(current_user=Depends(get_current_user)):
    """
    Returns full details for all editor hikes favorited by the user.
    """
    user_id = ObjectId(current_user["user_id"])
    user = await db.users.find_one({"_id": user_id})
    fave_ids = user.get("faved_hike_ids", [])
    
    if not fave_ids:
        return []
        
    # Convert string IDs back to ObjectIds for the query
    obj_ids = [ObjectId(fid) for fid in fave_ids if ObjectId.is_valid(fid)]
    
    hikes_cursor = db.editor_routes.find({"_id": {"$in": obj_ids}})
    hikes = []
    async for h in hikes_cursor:
        h["id"] = str(h["_id"])
        hikes.append(EditorHikeOut(**h))
        
    return hikes
