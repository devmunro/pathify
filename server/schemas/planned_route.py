from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from schemas.hike import GeoJSONPoint, Tag


class StrictPlannedRouteModel(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class PlannedRoutePoint(StrictPlannedRouteModel):
    """Provider geometry point; observation time is legacy-only metadata."""

    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    altitude: float | None = Field(default=None, ge=-500, le=10_000)
    timestamp: AwareDatetime | None = None


class UserPlannedRouteBase(BaseModel):
    client_route_id: UUID | None = None
    route_version: Literal[1] | None = None
    geometry_source: Literal["mapbox_directions"] | None = None
    routing_profile: Literal["walking"] | None = None
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(min_length=1, max_length=5_000)
    difficulty: int = Field(default=1, ge=1, le=5)
    terrain_tags: list[Tag] = Field(default_factory=list, max_length=20)
    estimated_duration_minutes: int = Field(ge=1, le=100_800)
    distance_km: float = Field(ge=0, le=2_000)
    elevation_gain_m: float = Field(ge=0, le=20_000)
    path: list[PlannedRoutePoint] = Field(min_length=1, max_length=2_000)
    start_location: GeoJSONPoint | None = None
    image_url: str | None = Field(default=None, max_length=2_048)

    @model_validator(mode="after")
    def idempotency_tuple_is_all_or_none(self):
        tuple_values = (
            self.client_route_id,
            self.route_version,
            self.geometry_source,
            self.routing_profile,
        )
        if any(value is not None for value in tuple_values) and not all(
            value is not None for value in tuple_values
        ):
            raise ValueError("client route identity metadata must be supplied as one complete tuple")
        return self


class UserPlannedRouteCreate(UserPlannedRouteBase):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class UserPlannedRouteOut(UserPlannedRouteBase):
    id: str
    created_at: AwareDatetime
