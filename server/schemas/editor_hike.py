from pydantic import BaseModel, ConfigDict, Field
from typing import List, Optional
from datetime import datetime
from .hike import GPSPoint, GeoJSONPoint, Tag

class EditorHikeBase(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(min_length=1, max_length=5_000)
    difficulty: int = Field(default=1, ge=1, le=5)
    terrain_tags: List[Tag] = Field(default_factory=list, max_length=20)
    estimated_duration_minutes: int = Field(ge=1, le=100_800)
    distance_km: float = Field(ge=0, le=2_000)
    elevation_gain_m: float = Field(ge=0, le=20_000)
    path: List[GPSPoint] = Field(min_length=1, max_length=2_000)
    start_location: Optional[GeoJSONPoint] = None
    image_url: Optional[str] = Field(default=None, max_length=2_048)

class EditorHikeCreate(EditorHikeBase):
    model_config = ConfigDict(extra="forbid")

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
