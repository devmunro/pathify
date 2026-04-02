from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from routes.auth import router as auth_router
from routes.hikes import router as hike_router
from routes.user import router as user_router
from routes.editor import router as editor_router
from routes.health import router as health_router
from db import db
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

# -----------------------------
# Root endpoint
# -----------------------------
@app.get("/", summary="Welcome message", tags=["General"])
def hello():
    """Simple welcome message for the API."""
    return {"message": "Welcome to the Pathify API"}

# -----------------------------
# Include Routers with Tags
# -----------------------------
app.include_router(auth_router, prefix="/auth", tags=["Authentication"])
app.include_router(hike_router, prefix="/hike", tags=["Hikes"])
app.include_router(user_router, prefix="/users", tags=["Users"])
app.include_router(editor_router, prefix="/editor", tags=["Featured Hikes"])
app.include_router(health_router, tags=["System"])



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