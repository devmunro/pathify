from datetime import datetime
from enum import Enum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field


SCHEMA_VERSION = 1

Identifier = Annotated[str, Field(min_length=1, max_length=128)]
ShortText = Annotated[str, Field(min_length=1, max_length=120)]
LongText = Annotated[str, Field(max_length=5_000)]
Tag = Annotated[str, Field(min_length=1, max_length=64)]
VersionName = Annotated[str, Field(min_length=1, max_length=64)]


class UnitSystem(str, Enum):
    METRIC = "metric"
    IMPERIAL = "imperial"


class UserStatus(str, Enum):
    ACTIVE = "active"
    DISABLED = "disabled"
    DELETION_PENDING = "deletion_pending"


class UserRole(str, Enum):
    USER = "user"
    EDITOR = "editor"
    ADMIN = "admin"


class RouteVisibility(str, Enum):
    PRIVATE = "private"
    CURATED = "curated"
    PUBLISHED = "published"


class RouteSource(str, Enum):
    USER = "user"
    CURATED = "curated"
    IMPORTED = "imported"


class HikeLifecycle(str, Enum):
    DRAFT = "draft"
    PREPARING = "preparing"
    RECORDING = "recording"
    PAUSED = "paused"
    INTERRUPTED = "interrupted"
    COMPLETED_LOCAL = "completed_local"
    SYNC_PENDING = "sync_pending"
    SYNCED = "synced"
    START_FAILED = "start_failed"
    DISCARDED = "discarded"
    DELETED = "deleted"


class MetricState(str, Enum):
    PROVISIONAL = "provisional"
    CANONICAL = "canonical"


class ElevationSource(str, Enum):
    DEVICE = "device"
    BAROMETER = "barometer"
    TERRAIN = "terrain"
    FUSED = "fused"
    UNKNOWN = "unknown"


class ContractDTO(BaseModel):
    """Exact, bounded v1 wire shape."""

    model_config = ConfigDict(extra="forbid")


class CoordinateDTO(ContractDTO):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    altitude: float | None = Field(ge=-500, le=10_000)


class UserDTO(ContractDTO):
    schema_version: Literal[1]
    id: Identifier
    email: Annotated[str, Field(min_length=3, max_length=320)]
    name: ShortText
    profile_picture: Annotated[str, Field(max_length=2_048)] | None
    bio: Annotated[str, Field(max_length=1_000)] | None
    location: Annotated[str, Field(max_length=200)] | None
    units: UnitSystem
    status: UserStatus
    role: UserRole
    provider: Annotated[str, Field(min_length=1, max_length=64)]
    created_at: datetime
    updated_at: datetime


class RouteDTO(ContractDTO):
    schema_version: Literal[1]
    id: Identifier | None
    client_route_id: Identifier
    owner_id: Identifier
    visibility: RouteVisibility
    source: RouteSource
    title: ShortText
    description: LongText | None
    difficulty: Annotated[int, Field(ge=1, le=5)] | None
    terrain_tags: Annotated[list[Tag], Field(max_length=20)]
    geometry: Annotated[list[CoordinateDTO], Field(min_length=1, max_length=2_000)]
    geometry_version: VersionName
    estimated_distance_m: Annotated[float, Field(ge=0, le=2_000_000)] | None
    estimated_elevation_gain_m: Annotated[float, Field(ge=0, le=20_000)] | None
    estimated_duration_s: Annotated[int, Field(ge=0, le=6_048_000)] | None
    created_at: datetime
    updated_at: datetime


class PointDTO(ContractDTO):
    schema_version: Literal[1]
    id: Identifier
    hike_id: Identifier
    device_session_id: Identifier
    sequence: int = Field(ge=0, le=9_223_372_036_854_775_807)
    segment_id: Identifier
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    altitude: float | None = Field(ge=-500, le=10_000)
    observed_at: datetime
    received_at: datetime
    horizontal_accuracy_m: float | None = Field(ge=0, le=100_000)
    vertical_accuracy_m: float | None = Field(ge=0, le=100_000)
    speed_m_s: float | None = Field(ge=0, le=500)
    heading_degrees: float | None = Field(ge=0, le=360)
    accepted: bool | None
    rejection_reason: Annotated[str, Field(max_length=256)] | None
    processing_version: VersionName | None


class MetricVersionDTO(ContractDTO):
    distance_algorithm: VersionName
    elevation_algorithm: VersionName
    elevation_source: ElevationSource
    moving_time_algorithm: VersionName
    simplification_algorithm: VersionName
    calculated_at: datetime
    point_sequence: Annotated[int, Field(ge=0, le=9_223_372_036_854_775_807)] | None


class MetricDTO(ContractDTO):
    schema_version: Literal[1]
    state: MetricState
    distance_m: float = Field(ge=0, le=2_000_000)
    elapsed_time_s: int = Field(ge=0, le=6_048_000)
    moving_time_s: int = Field(ge=0, le=6_048_000)
    paused_time_s: int = Field(ge=0, le=6_048_000)
    elevation_gain_m: float = Field(ge=0, le=20_000)
    elevation_loss_m: float = Field(ge=0, le=20_000)
    highest_altitude_m: float | None = Field(ge=-500, le=10_000)
    lowest_altitude_m: float | None = Field(ge=-500, le=10_000)
    point_count: int = Field(ge=0, le=100_000_000)
    version: MetricVersionDTO


class HikeDTO(ContractDTO):
    schema_version: Literal[1]
    id: Identifier | None
    client_hike_id: Identifier
    owner_id: Identifier
    route_id: Identifier | None
    route_version: VersionName | None
    title: ShortText
    notes: LongText | None
    lifecycle: HikeLifecycle
    start_time: datetime
    end_time: datetime | None
    metrics: MetricDTO
    latest_sequence: Annotated[int, Field(ge=0, le=9_223_372_036_854_775_807)] | None
    terrain_tags: Annotated[list[Tag], Field(max_length=20)]
    created_at: datetime
    updated_at: datetime
