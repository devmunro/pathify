from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator
from typing import Annotated, List, Literal, Optional
from uuid import UUID

from schemas.point_batch import MAX_SEQUENCE


MAX_POINTS_PER_REQUEST = 2_000
MAX_LIVE_SNAPSHOT_POINTS = 2
MAX_TAGS_PER_REQUEST = 20
MAX_TAG_LENGTH = 64

Tag = Annotated[str, Field(min_length=1, max_length=MAX_TAG_LENGTH)]


class StrictRequestModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

class GPSPoint(StrictRequestModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    altitude: Optional[float] = Field(default=None, ge=-500, le=10_000)
    timestamp: AwareDatetime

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
    client_hike_id: UUID
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=5_000)
    start_time: AwareDatetime
    route_id: str | None = Field(default=None, min_length=1, max_length=128)
    route_version: str | None = Field(default=None, min_length=1, max_length=64)
    # Kept only as a bounded one-shot compatibility snapshot. Recording points
    # must move to PATH-031/032 batches and can no longer be appended here.
    path: list[GPSPoint] = Field(default_factory=list, max_length=MAX_POINTS_PER_REQUEST)
    terrain_tags: List[Tag] = Field(default_factory=list, max_length=MAX_TAGS_PER_REQUEST)
    distance_km: float | None = Field(default=None, ge=0, le=2_000)
    duration_minutes: float | None = Field(default=None, ge=0, le=100_800)
    elevation_gain_m: float | None = Field(default=None, ge=0, le=20_000)
    difficulty: int | None = Field(default=None, ge=1, le=5)
    is_completed: Literal[False] = False

    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={
            "example": {
                "client_hike_id": "b39ca3a8-29b8-4fcf-836a-eba8e4b213e0",
                "title": "Recorded hike",
                "description": "",
                "start_time": "2025-09-29T13:42:01Z",
                "route_id": None,
                "route_version": None,
            }
        }
    )

class HikeUpdate(StrictRequestModel):
    end_time: Optional[AwareDatetime] = None
    terrain_tags: Optional[List[Tag]] = Field(default=None, max_length=MAX_TAGS_PER_REQUEST)

    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={
            "example": {
                "end_time": "2025-09-29T15:30:00Z",
                "terrain_tags": ["Ridge", "Summit"]
            }
        }
    )


class HikeFinalize(StrictRequestModel):
    finalization_id: UUID
    finalization_version: Literal[1]
    expected_hike_version: int = Field(ge=1, le=2_147_483_647)
    end_time: AwareDatetime
    final_sequence: int | None = Field(default=None, ge=0, le=MAX_SEQUENCE)
    distance_km: float | None = Field(default=None, ge=0, le=2_000)
    duration_minutes: float | None = Field(default=None, ge=0, le=100_800)
    elevation_gain_m: float | None = Field(default=None, ge=0, le=20_000)

    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={
            "example": {
                "finalization_id": "86bf938d-399d-4ea0-a574-c5a8077b5595",
                "finalization_version": 1,
                "expected_hike_version": 1,
                "end_time": "2025-09-29T15:30:00Z",
                "final_sequence": None,
            }
        },
    )

class HikeOut(BaseModel):
    id: str
    client_hike_id: str | None = None
    hike_version: int = 1
    lifecycle: str = "recording"
    finalization_id: str | None = None
    finalization_version: int | None = None
    final_sequence: int | None = None
    latest_sequence: int | None = None
    route_id: str | None = None
    route_version: str | None = None
    title: str
    description: str = ""
    start_time: AwareDatetime
    end_time: AwareDatetime | None
    distance_km: float
    duration_minutes: float = 0.0
    elevation_gain_m: float = 0.0
    difficulty: int | None = None
    path: list[GPSPoint]
    cheers: list
    terrain_tags: List[str] = Field(default_factory=list)
    is_completed: bool = False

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
                "terrain_tags": ["Coastal", "Beach"]
            }
        }
    }

class LiveSessionStart(StrictRequestModel):
    title: str = Field(min_length=1, max_length=120)
    start_time: AwareDatetime
    planned_route: List[GPSPoint] = Field(default_factory=list, max_length=MAX_POINTS_PER_REQUEST)
    terrain_tags: List[Tag] = Field(default_factory=list, max_length=MAX_TAGS_PER_REQUEST)


class LiveSessionUpdate(StrictRequestModel):
    latest_point: Optional[GPSPoint] = None
    # Legacy Live Share carries only a compact replace-only location snapshot.
    # The immutable planned route is accepted solely by LiveSessionStart.
    path: Optional[List[GPSPoint]] = Field(
        default=None,
        min_length=1,
        max_length=MAX_LIVE_SNAPSHOT_POINTS,
    )
    distance_km: Optional[float] = Field(default=None, ge=0, le=1_000)
    elevation_gain_m: Optional[float] = Field(default=None, ge=0, le=20_000)


class LiveSessionStartOut(BaseModel):
    share_id: str
    share_url: str


class LiveSessionOut(BaseModel):
    ended_at: Optional[AwareDatetime] = None
    title: str
    start_time: AwareDatetime
    distance_km: float = Field(ge=0, le=1_000)
    elevation_gain_m: float = Field(ge=0, le=20_000)
    path: list[GPSPoint] = Field(default_factory=list, max_length=MAX_LIVE_SNAPSHOT_POINTS)
    planned_route: list[GPSPoint] = Field(default_factory=list, max_length=MAX_POINTS_PER_REQUEST)
    terrain_tags: List[Tag] = Field(default_factory=list, max_length=MAX_TAGS_PER_REQUEST)
    is_live: bool
    cheer_count: int = Field(default=0, ge=0, le=2_147_483_647)
