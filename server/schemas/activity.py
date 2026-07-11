from pydantic import BaseModel
from typing import List, Optional
from datetime import datetime
from .hike import GPSPoint

class ActivityItem(BaseModel):
    id: str
    title: str
    type: str  # "recorded" | "planned"
    distance_km: float
    elevation_gain_m: float
    duration_minutes: float
    start_time: datetime
    difficulty: Optional[int] = None
    terrain_tags: List[str] = []
    image_url: Optional[str] = None

class ActivityResponse(BaseModel):
    items: List[ActivityItem]
    total_hikes: int
    total_miles: float
    total_elevation: float
