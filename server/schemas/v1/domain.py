from datetime import datetime
from enum import Enum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


SCHEMA_VERSION = 1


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
    """Exact v1 wire shape; endpoint size/range bounds are added by PATH-007."""

    model_config = ConfigDict(extra="forbid")


class CoordinateDTO(ContractDTO):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    altitude: float | None = Field(ge=-500, le=10_000)


class UserDTO(ContractDTO):
    schema_version: Literal[1]
    id: str
    email: str
    name: str
    profile_picture: str | None
    bio: str | None
    location: str | None
    units: UnitSystem
    status: UserStatus
    role: UserRole
    provider: str
    created_at: datetime
    updated_at: datetime


class RouteDTO(ContractDTO):
    schema_version: Literal[1]
    id: str | None
    client_route_id: str
    owner_id: str
    visibility: RouteVisibility
    source: RouteSource
    title: str
    description: str | None
    difficulty: int | None
    terrain_tags: list[str]
    geometry: list[CoordinateDTO]
    geometry_version: str
    estimated_distance_m: float | None
    estimated_elevation_gain_m: float | None
    estimated_duration_s: int | None
    created_at: datetime
    updated_at: datetime


class PointDTO(ContractDTO):
    schema_version: Literal[1]
    id: str
    hike_id: str
    device_session_id: str
    sequence: int
    segment_id: str
    lat: float
    lng: float
    altitude: float | None
    observed_at: datetime
    received_at: datetime
    horizontal_accuracy_m: float | None
    vertical_accuracy_m: float | None
    speed_m_s: float | None
    heading_degrees: float | None
    accepted: bool | None
    rejection_reason: str | None
    processing_version: str | None


class MetricVersionDTO(ContractDTO):
    distance_algorithm: str
    elevation_algorithm: str
    elevation_source: ElevationSource
    moving_time_algorithm: str
    simplification_algorithm: str
    calculated_at: datetime
    point_sequence: int | None


class MetricDTO(ContractDTO):
    schema_version: Literal[1]
    state: MetricState
    distance_m: float
    elapsed_time_s: int
    moving_time_s: int
    paused_time_s: int
    elevation_gain_m: float
    elevation_loss_m: float
    highest_altitude_m: float | None
    lowest_altitude_m: float | None
    point_count: int
    version: MetricVersionDTO


class HikeDTO(ContractDTO):
    schema_version: Literal[1]
    id: str | None
    client_hike_id: str
    owner_id: str
    route_id: str | None
    route_version: str | None
    title: str
    notes: str | None
    lifecycle: HikeLifecycle
    start_time: datetime
    end_time: datetime | None
    metrics: MetricDTO
    latest_sequence: int | None
    terrain_tags: list[str]
    created_at: datetime
    updated_at: datetime
