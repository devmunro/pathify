from pydantic import BaseModel, Field
from datetime import datetime, timezone
from typing import List, Optional
import uuid

class GPSPoint(BaseModel):
    lat: float
    lng: float
    altitude: Optional[float] = None  # Metres above sea level; None means unknown
    timestamp: datetime

    model_config = {
        "json_schema_extra": {
            "example": {"lat": 51.5074, "lng": -0.1278, "altitude": 45.2, "timestamp": "2025-09-29T13:42:01Z"}
        }
    }

class HikeCreate(BaseModel):
    title: str
    start_time: datetime
    path: list[GPSPoint]
    terrain_tags: List[str] = []

    model_config = {
        "json_schema_extra": {
            "example": {
                "title": "Morning Walk",
                "start_time": "2025-09-29T13:42:01Z",
                "path": [
                    {"lat": 51.5074, "lng": -0.1278, "altitude": 45.0, "timestamp": "2025-09-29T13:42:01Z"}
                ],
                "terrain_tags": ["Forest", "Hills"]
            }
        }
    }

class HikeUpdate(BaseModel):
    end_time: Optional[datetime] = None
    path: Optional[List[GPSPoint]] = None  
    terrain_tags: Optional[List[str]] = None
    is_live: Optional[bool] = None

    model_config = {
        "json_schema_extra": {
            "example": {
                "end_time": "2025-09-29T15:30:00Z",
                "path": [
                    {"lat": 51.5078, "lng": -0.1282, "altitude": 48.5, "timestamp": "2025-09-29T11:59:00Z"}
                ],
                "terrain_tags": ["Ridge", "Summit"],
                "is_live": False
            }
        }
    }

class HikeOut(BaseModel):
    id: str
    title: str
    start_time: datetime
    end_time: datetime | None
    distance_km: float
    elevation_gain_m: float = 0.0
    path: list[GPSPoint]
    cheers: list
    terrain_tags: List[str] = []
    is_live: bool = False
    share_id: Optional[str] = None

    model_config = {
        "json_schema_extra": {
            "example": {
                "id": "68da8ca9de8c84d77af2e156",
                "title": "Morning Walk",
                "start_time": "2025-09-29T13:42:01Z",
                "end_time": None,
                "distance_km": 0.05,
                "elevation_gain_m": 12.5,
                "path": [{"lat": 51.5074, "lng": -0.1278, "altitude": 45.0, "timestamp": "2025-09-29T13:42:01Z"}],
                "cheers": [],
                "terrain_tags": ["Coastal", "Beach"],
                "is_live": True,
                "share_id": "a1b2c3d4-e5f6-g7h8-i9j0"
            }
        }
    }

class HikeLiveOut(BaseModel):
    """Safe schema for public sharing (no user_id)"""
    title: str
    start_time: datetime
    end_time: datetime | None
    distance_km: float
    elevation_gain_m: float
    path: list[GPSPoint]
    terrain_tags: List[str]
    is_live: bool

    model_config = {
        "json_schema_extra": {
            "example": {
                "title": "Jane's Morning Walk",
                "start_time": "2025-09-29T13:42:01Z",
                "end_time": None,
                "distance_km": 1.2,
                "elevation_gain_m": 45.0,
                "path": [{"lat": 51.5074, "lng": -0.1278, "altitude": 45.0, "timestamp": "2025-09-29T13:42:01Z"}],
                "terrain_tags": ["Forest"],
                "is_live": True
            }
        }
    }


class LiveSessionStart(BaseModel):
    title: str
    start_time: datetime
    planned_route: List[GPSPoint] = []
    terrain_tags: List[str] = []


class LiveSessionUpdate(BaseModel):
    latest_point: Optional[GPSPoint] = None
    path: Optional[List[GPSPoint]] = None
    planned_route: Optional[List[GPSPoint]] = None
    distance_km: Optional[float] = None
    elevation_gain_m: Optional[float] = None
    is_live: Optional[bool] = None


class LiveSessionStartOut(BaseModel):
    share_id: str
    share_url: str


class LiveSessionOut(BaseModel):
    title: str
    start_time: datetime
    distance_km: float
    elevation_gain_m: float
    path: list[GPSPoint]
    planned_route: list[GPSPoint] = []
    terrain_tags: List[str] = []
    is_live: bool
    cheer_count: int = 0
