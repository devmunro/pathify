from pydantic import BaseModel
from typing import List, Optional
from datetime import datetime
from .hike import GPSPoint

class EditorHikeBase(BaseModel):
    title: str
    description: str
    difficulty: int = 1  # 1-5
    terrain_tags: List[str] = []
    estimated_duration_minutes: int
    distance_km: float
    elevation_gain_m: float
    path: List[GPSPoint]
    start_location: Optional[dict] = None # GeoJSON Point

class EditorHikeCreate(EditorHikeBase):
    pass

class EditorHikeOut(EditorHikeBase):
    id: str
    created_at: datetime

    model_config = {
        "json_schema_extra": {
            "example": {
                "id": "78da8ca9de8c84d77af2e156",
                "title": "Summit of the Gods",
                "description": "A challenging climb with breathtaking ridge views.",
                "difficulty": 4,
                "terrain_tags": ["Summit", "Ridge", "Rocky"],
                "estimated_duration_minutes": 240,
                "distance_km": 8.5,
                "elevation_gain_m": 1200.0,
                "path": [{"lat": 51.5074, "lng": -0.1278, "altitude": 450.0, "timestamp": "2025-09-29T13:42:01Z"}],
                "created_at": "2025-09-29T13:42:01Z"
            }
        }
    }
