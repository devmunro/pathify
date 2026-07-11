from pydantic import BaseModel, ConfigDict, Field, field_validator
from datetime import datetime, timezone
from typing import Annotated, List, Literal, Optional


MAX_POINTS_PER_REQUEST = 2_000
MAX_TAGS_PER_REQUEST = 20
MAX_TAG_LENGTH = 64

Tag = Annotated[str, Field(min_length=1, max_length=MAX_TAG_LENGTH)]


class StrictRequestModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

class GPSPoint(StrictRequestModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    altitude: Optional[float] = Field(default=None, ge=-500, le=10_000)
    timestamp: datetime

    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={
            "example": {"lat": 51.5074, "lng": -0.1278, "altitude": 45.2, "timestamp": "2025-09-29T13:42:01Z"}
        }
    )


class GeoJSONPoint(StrictRequestModel):
    type: Literal["Point"]
    coordinates: tuple[float, float]

    @field_validator("coordinates")
    @classmethod
    def coordinates_are_valid(cls, value: tuple[float, float]) -> tuple[float, float]:
        lng, lat = value
        if not -180 <= lng <= 180 or not -90 <= lat <= 90:
            raise ValueError("GeoJSON coordinates must be [longitude, latitude] within valid bounds")
        return value


class HikeCreate(StrictRequestModel):
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=5_000)
    start_time: datetime
    path: list[GPSPoint] = Field(min_length=1, max_length=MAX_POINTS_PER_REQUEST)
    terrain_tags: List[Tag] = Field(default_factory=list, max_length=MAX_TAGS_PER_REQUEST)
    distance_km: float | None = Field(default=None, ge=0, le=2_000)
    duration_minutes: float | None = Field(default=None, ge=0, le=100_800)
    elevation_gain_m: float | None = Field(default=None, ge=0, le=20_000)
    difficulty: int | None = Field(default=None, ge=1, le=5)
    is_completed: bool = False

    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={
            "example": {
                "title": "Morning Walk",
                "start_time": "2025-09-29T13:42:01Z",
                "path": [
                    {"lat": 51.5074, "lng": -0.1278, "altitude": 45.0, "timestamp": "2025-09-29T13:42:01Z"}
                ],
                "terrain_tags": ["Forest", "Hills"]
            }
        }
    )

class HikeUpdate(StrictRequestModel):
    end_time: Optional[datetime] = None
    path: Optional[List[GPSPoint]] = Field(default=None, min_length=1, max_length=MAX_POINTS_PER_REQUEST)
    terrain_tags: Optional[List[Tag]] = Field(default=None, max_length=MAX_TAGS_PER_REQUEST)
    is_live: Optional[bool] = None

    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={
            "example": {
                "end_time": "2025-09-29T15:30:00Z",
                "path": [
                    {"lat": 51.5078, "lng": -0.1282, "altitude": 48.5, "timestamp": "2025-09-29T11:59:00Z"}
                ],
                "terrain_tags": ["Ridge", "Summit"],
                "is_live": False
            }
        }
    )

class HikeOut(BaseModel):
    id: str
    title: str
    description: str = ""
    start_time: datetime
    end_time: datetime | None
    distance_km: float
    duration_minutes: float = 0.0
    elevation_gain_m: float = 0.0
    difficulty: int | None = None
    path: list[GPSPoint]
    cheers: list
    terrain_tags: List[str] = []
    is_live: bool = False
    is_completed: bool = False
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


class LiveSessionStart(StrictRequestModel):
    title: str = Field(min_length=1, max_length=120)
    start_time: datetime
    planned_route: List[GPSPoint] = Field(default_factory=list, max_length=MAX_POINTS_PER_REQUEST)
    terrain_tags: List[Tag] = Field(default_factory=list, max_length=MAX_TAGS_PER_REQUEST)


class LiveSessionUpdate(StrictRequestModel):
    latest_point: Optional[GPSPoint] = None
    path: Optional[List[GPSPoint]] = Field(default=None, min_length=1, max_length=MAX_POINTS_PER_REQUEST)
    planned_route: Optional[List[GPSPoint]] = Field(default=None, max_length=MAX_POINTS_PER_REQUEST)
    distance_km: Optional[float] = Field(default=None, ge=0, le=1_000)
    elevation_gain_m: Optional[float] = Field(default=None, ge=0, le=20_000)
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
