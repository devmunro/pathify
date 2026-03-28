from fastapi import FastAPI
from fastapi.openapi.utils import get_openapi
from fastapi.middleware.cors import CORSMiddleware
from routes.auth import router as auth_router
from routes.hikes import router as hike_router
from routes.user import router as user_router
from routes.editor import router as editor_router
import logging
import uvicorn
import os

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(
    title="Pathify Backend",
    description="API for tracking hikes, recording GPS paths, and managing user authentication.",
    docs_url="/docs",
    redoc_url="/redoc",
    openapi_url="/openapi.json",
)

# -----------------------------
# CORS Configuration
# -----------------------------
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

from schemas.editor_hike import EditorHikeOut
from typing import List
from db import db
from bson import ObjectId
from fastapi import Depends
from utils.jwt_utils import get_current_user
from schemas.activity import ActivityResponse, ActivityItem

# ... (rest of imports)

# -----------------------------
# Root endpoint
# -----------------------------
@app.get("/", summary="Welcome message", tags=["General"])
def hello():
    """Simple welcome message for the API."""
    return {"message": "Welcome to the Pathify API"}

# Diagnostic/Direct Fix Routes
@app.get("/users/faves", response_model=List[EditorHikeOut], tags=["Users"])
async def get_faves_direct(current_user=Depends(get_current_user)):
    user_id = ObjectId(current_user["user_id"])
    user = await db.users.find_one({"_id": user_id})
    fave_ids = user.get("faved_hike_ids", [])
    if not fave_ids: return []
    obj_ids = [ObjectId(fid) for fid in fave_ids if ObjectId.is_valid(fid)]
    hikes_cursor = db.editor_routes.find({"_id": {"$in": obj_ids}})
    return [EditorHikeOut(id=str(h["_id"]), **h) async for h in hikes_cursor]

@app.get("/hike/user-planned", response_model=List[EditorHikeOut], tags=["Hikes"])
async def get_planned_direct(current_user=Depends(get_current_user)):
    user_id = ObjectId(current_user["user_id"])
    hikes_cursor = db.user_routes.find({"user_id": user_id}).sort("created_at", -1)
    return [EditorHikeOut(id=str(h["_id"]), **h) async for h in hikes_cursor]

@app.get("/hike/activity", response_model=ActivityResponse, tags=["Hikes"])
async def get_activity_feed_direct(current_user=Depends(get_current_user)):
    """Unified feed of recorded hikes only (simplified per user request)."""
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
        from fastapi import HTTPException
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/test-path")
def test_path():
    return {"status": "ok", "version": "v1.1"}

# -----------------------------
# Include Routers with Tags
# -----------------------------
app.include_router(auth_router, prefix="/auth", tags=["Authentication"])
app.include_router(hike_router, prefix="/hike", tags=["Hikes"])
app.include_router(user_router, prefix="/users", tags=["Users"])
app.include_router(editor_router, prefix="/editor", tags=["Featured Hikes"])


# -----------------------------
# Custom OpenAPI
# -----------------------------
def custom_openapi():
    if app.openapi_schema:
        return app.openapi_schema
    openapi_schema = get_openapi(
        title=app.title,
        version="1.0.0",
        description="API for tracking hikes, recording GPS paths, and managing authentication.",
        routes=app.routes,
    )
    openapi_schema["components"]["securitySchemes"] = {
        "BearerAuth": {"type": "http", "scheme": "bearer", "bearerFormat": "JWT"}
    }
    for path in openapi_schema["paths"].values():
        for method in path.values():
            method["security"] = [{"BearerAuth": []}]
    app.openapi_schema = openapi_schema
    return app.openapi_schema

app.openapi = custom_openapi

@app.on_event("startup")
async def startup_db_client():
    # Ensure 2dsphere index for nearby searches
    await db.editor_routes.create_index([("start_location", "2dsphere")])
    await db.hikes.create_index([("start_location", "2dsphere")])
    await db.user_routes.create_index([("start_location", "2dsphere")])
    print("✅ Database indices verified.")

if __name__ == "__main__":
    # Allow port to be configured via environment variable
    port = int(os.getenv("PORT", 8000))
    uvicorn.run(app, host="0.0.0.0", port=port)