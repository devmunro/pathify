from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from schemas.completion import CanonicalMetricsOut
from schemas.hike import Tag
from schemas.point_batch import MAX_SEQUENCE


MAX_HISTORY_PAGE_SIZE = 100
DEFAULT_HISTORY_PAGE_SIZE = 25
MAX_HISTORY_CURSOR_LENGTH = 512
MAX_LIFETIME_VALUE = 9_007_199_254_740_991


class StrictHistoryModel(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class HikeMetricSummaryOut(StrictHistoryModel):
    distance_m: float = Field(ge=0, le=2_000_000)
    elapsed_time_s: int = Field(ge=0, le=6_048_000)
    moving_time_s: int = Field(ge=0, le=6_048_000)
    paused_time_s: int = Field(ge=0, le=6_048_000)
    elevation_gain_m: float = Field(ge=0, le=20_000)
    elevation_loss_m: float = Field(ge=0, le=20_000)
    highest_altitude_m: float | None = Field(default=None, ge=-500, le=10_000)
    lowest_altitude_m: float | None = Field(default=None, ge=-500, le=10_000)
    point_count: int = Field(ge=0, le=MAX_SEQUENCE + 1)

    @model_validator(mode="after")
    def metric_values_are_consistent(self):
        if self.elapsed_time_s != self.moving_time_s + self.paused_time_s:
            raise ValueError("elapsed time must equal moving plus paused time")
        if (
            self.highest_altitude_m is not None
            and self.lowest_altitude_m is not None
            and self.highest_altitude_m < self.lowest_altitude_m
        ):
            raise ValueError("highest altitude cannot be below lowest altitude")
        return self


class LifetimeContributionValues(StrictHistoryModel):
    distance_m: float = Field(ge=0, le=2_000_000)
    elapsed_time_s: int = Field(ge=0, le=6_048_000)
    moving_time_s: int = Field(ge=0, le=6_048_000)
    paused_time_s: int = Field(ge=0, le=6_048_000)
    elevation_gain_m: float = Field(ge=0, le=20_000)
    elevation_loss_m: float = Field(ge=0, le=20_000)
    accepted_point_count: int = Field(ge=0, le=MAX_SEQUENCE + 1)

    @model_validator(mode="after")
    def durations_are_consistent(self):
        if self.elapsed_time_s != self.moving_time_s + self.paused_time_s:
            raise ValueError("elapsed time must equal moving plus paused time")
        return self


class HikeSummaryOut(StrictHistoryModel):
    schema_version: Literal[1]
    client_hike_id: UUID
    hike_version: int = Field(ge=2, le=2_147_483_647)
    lifecycle: Literal["synced"]
    title: str = Field(min_length=1, max_length=120)
    start_time: AwareDatetime
    end_time: AwareDatetime
    route_id: str | None = Field(default=None, min_length=1, max_length=128)
    route_version: str | None = Field(default=None, min_length=1, max_length=64)
    final_sequence: int | None = Field(default=None, ge=0, le=MAX_SEQUENCE)
    latest_sequence: int | None = Field(default=None, ge=0, le=MAX_SEQUENCE)
    metrics: HikeMetricSummaryOut
    current_metric_revision_id: UUID
    terrain_tags: list[Tag] = Field(default_factory=list, max_length=20)
    updated_at: AwareDatetime

    @model_validator(mode="after")
    def summary_is_consistent(self):
        if self.end_time < self.start_time:
            raise ValueError("end_time cannot precede start_time")
        if self.final_sequence != self.latest_sequence:
            raise ValueError("final_sequence must equal latest_sequence")
        return self


class HikeHistoryPageOut(StrictHistoryModel):
    schema_version: Literal[1]
    items: list[HikeSummaryOut] = Field(max_length=MAX_HISTORY_PAGE_SIZE)
    has_more: bool
    next_cursor: str | None = Field(default=None, min_length=1, max_length=MAX_HISTORY_CURSOR_LENGTH)

    @model_validator(mode="after")
    def continuation_is_consistent(self):
        if self.has_more and (not self.items or self.next_cursor is None):
            raise ValueError("continued history pages require a cursor and at least one item")
        if not self.has_more and self.next_cursor is not None:
            raise ValueError("complete history pages cannot include a cursor")
        return self


class HikeDetailOut(StrictHistoryModel):
    schema_version: Literal[1]
    client_hike_id: UUID
    hike_version: int = Field(ge=2, le=2_147_483_647)
    lifecycle: Literal["synced"]
    finalization_id: UUID
    finalization_version: Literal[2]
    final_sequence: int | None = Field(default=None, ge=0, le=MAX_SEQUENCE)
    latest_sequence: int | None = Field(default=None, ge=0, le=MAX_SEQUENCE)
    route_id: str | None = Field(default=None, min_length=1, max_length=128)
    route_version: str | None = Field(default=None, min_length=1, max_length=64)
    title: str = Field(min_length=1, max_length=120)
    notes: str | None = Field(default=None, max_length=5_000)
    start_time: AwareDatetime
    end_time: AwareDatetime
    metrics: CanonicalMetricsOut
    current_metric_revision_id: UUID
    terrain_tags: list[Tag] = Field(default_factory=list, max_length=20)
    created_at: AwareDatetime
    updated_at: AwareDatetime

    @model_validator(mode="after")
    def detail_is_consistent(self):
        if self.end_time < self.start_time:
            raise ValueError("end_time cannot precede start_time")
        if self.final_sequence != self.latest_sequence:
            raise ValueError("final_sequence must equal latest_sequence")
        return self


class LifetimeAggregateOut(StrictHistoryModel):
    schema_version: Literal[1]
    hike_count: int = Field(ge=0, le=MAX_LIFETIME_VALUE)
    total_distance_m: float = Field(ge=0, le=MAX_LIFETIME_VALUE)
    total_elapsed_time_s: int = Field(ge=0, le=MAX_LIFETIME_VALUE)
    total_moving_time_s: int = Field(ge=0, le=MAX_LIFETIME_VALUE)
    total_paused_time_s: int = Field(ge=0, le=MAX_LIFETIME_VALUE)
    total_elevation_gain_m: float = Field(ge=0, le=MAX_LIFETIME_VALUE)
    total_elevation_loss_m: float = Field(ge=0, le=MAX_LIFETIME_VALUE)
    total_accepted_point_count: int = Field(ge=0, le=MAX_LIFETIME_VALUE)
    aggregate_version: int = Field(ge=0, le=MAX_LIFETIME_VALUE)
    updated_at: AwareDatetime | None

    @model_validator(mode="after")
    def durations_are_consistent(self):
        if self.total_elapsed_time_s != self.total_moving_time_s + self.total_paused_time_s:
            raise ValueError("lifetime elapsed time must equal moving plus paused time")
        return self
