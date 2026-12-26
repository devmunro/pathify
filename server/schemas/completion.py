from __future__ import annotations

from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator, model_validator

from schemas.hike import Tag
from schemas.point_batch import MAX_SEQUENCE


MAX_COMPLETION_EVENTS = 512
MAX_COMPLETION_SECONDS = 6_048_000
MAX_DISTANCE_METERS = 2_000_000
MAX_ELEVATION_METERS = 20_000
MAX_IDENTIFIER_LENGTH = 128

CompletionLifecycle = Literal[
    "draft",
    "preparing",
    "recording",
    "paused",
    "interrupted",
    "completed_local",
    "sync_pending",
]
CompletionEventType = Literal[
    "recording_started",
    "paused",
    "resumed",
    "completed",
    "interrupted",
]
ElevationSource = Literal["device", "barometer", "terrain", "fused", "unknown"]


class StrictCompletionModel(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class CompletionEvent(StrictCompletionModel):
    event_id: str = Field(min_length=1, max_length=MAX_IDENTIFIER_LENGTH)
    event_order: int = Field(ge=0, lt=MAX_COMPLETION_EVENTS)
    segment_id: str = Field(min_length=1, max_length=MAX_IDENTIFIER_LENGTH)
    event_type: CompletionEventType
    lifecycle_from: CompletionLifecycle | None
    lifecycle_to: CompletionLifecycle
    occurred_at: AwareDatetime
    recorded_at: AwareDatetime

    @field_validator("event_id", "segment_id")
    @classmethod
    def identifiers_are_trimmed(cls, value: str) -> str:
        if value != value.strip():
            raise ValueError("event and segment identifiers must be trimmed")
        return value

    @model_validator(mode="after")
    def recorded_time_does_not_precede_event(self):
        if self.recorded_at < self.occurred_at:
            raise ValueError("recorded_at cannot precede occurred_at")
        return self


class MetricVersionEvidence(StrictCompletionModel):
    distance_algorithm: str = Field(min_length=1, max_length=64)
    elevation_algorithm: str = Field(min_length=1, max_length=64)
    elevation_source: ElevationSource
    moving_time_algorithm: str = Field(min_length=1, max_length=64)
    simplification_algorithm: str = Field(min_length=1, max_length=64)
    calculated_at: AwareDatetime
    point_sequence: int | None = Field(default=None, ge=0, le=MAX_SEQUENCE)


class ProvisionalMetricEvidence(StrictCompletionModel):
    schema_version: Literal[1]
    state: Literal["provisional"]
    distance_m: float = Field(ge=0, le=MAX_DISTANCE_METERS)
    elapsed_time_s: int = Field(ge=0, le=MAX_COMPLETION_SECONDS)
    moving_time_s: int = Field(ge=0, le=MAX_COMPLETION_SECONDS)
    paused_time_s: int = Field(ge=0, le=MAX_COMPLETION_SECONDS)
    elevation_gain_m: float = Field(ge=0, le=MAX_ELEVATION_METERS)
    elevation_loss_m: float = Field(ge=0, le=MAX_ELEVATION_METERS)
    highest_altitude_m: float | None = Field(default=None, ge=-500, le=10_000)
    lowest_altitude_m: float | None = Field(default=None, ge=-500, le=10_000)
    point_count: int = Field(ge=0, le=MAX_SEQUENCE + 1)
    version: MetricVersionEvidence

    @model_validator(mode="after")
    def evidence_is_internally_consistent(self):
        if self.elapsed_time_s != self.moving_time_s + self.paused_time_s:
            raise ValueError("elapsed time must equal moving plus paused time")
        if (
            self.highest_altitude_m is not None
            and self.lowest_altitude_m is not None
            and self.highest_altitude_m < self.lowest_altitude_m
        ):
            raise ValueError("highest altitude cannot be below lowest altitude")
        if self.point_count == 0 and self.version.point_sequence is not None:
            raise ValueError("empty provisional metrics cannot claim a point sequence")
        if self.point_count > 0 and self.version.point_sequence is None:
            raise ValueError("non-empty provisional metrics require a point sequence")
        return self


class HikeFinalizeV2(StrictCompletionModel):
    finalization_id: UUID
    finalization_version: Literal[2]
    expected_hike_version: int = Field(ge=1, le=2_147_483_647)
    title: str = Field(min_length=1, max_length=120)
    notes: str | None = Field(default=None, max_length=5_000)
    end_time: AwareDatetime
    final_sequence: int | None = Field(default=None, ge=0, le=MAX_SEQUENCE)
    route_id: str | None = Field(default=None, min_length=1, max_length=128)
    route_version: str | None = Field(default=None, min_length=1, max_length=64)
    events: list[CompletionEvent] = Field(min_length=2, max_length=MAX_COMPLETION_EVENTS)
    provisional_metrics: ProvisionalMetricEvidence

    @field_validator("title")
    @classmethod
    def title_is_not_whitespace(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("title must contain visible characters")
        return value

    @model_validator(mode="after")
    def publication_envelope_is_ordered(self):
        if [event.event_order for event in self.events] != list(range(len(self.events))):
            raise ValueError("event_order must be contiguous and start at zero")
        event_ids = [event.event_id for event in self.events]
        if len(set(event_ids)) != len(event_ids):
            raise ValueError("event_id values must be unique within a finalization")
        if self.events[0].event_type != "recording_started":
            raise ValueError("the first lifecycle event must be recording_started")
        if self.events[-1].event_type != "completed":
            raise ValueError("the final lifecycle event must be completed")
        if self.events[-1].occurred_at != self.end_time:
            raise ValueError("the completed event must occur at end_time")
        if (self.end_time - self.events[0].occurred_at).total_seconds() > MAX_COMPLETION_SECONDS:
            raise ValueError("completion duration exceeds the bounded hike contract")

        previous_at = self.events[0].occurred_at
        current_lifecycle: CompletionLifecycle | None = None
        for index, event in enumerate(self.events):
            if event.occurred_at < previous_at:
                raise ValueError("lifecycle events must be ordered by occurred_at")
            previous_at = event.occurred_at

            if index == 0:
                if event.lifecycle_from not in {None, "draft", "preparing"}:
                    raise ValueError("recording_started has an invalid source lifecycle")
                if event.lifecycle_to != "recording":
                    raise ValueError("recording_started must enter recording")
            elif event.event_type == "paused":
                if current_lifecycle != "recording" or event.lifecycle_from != "recording" or event.lifecycle_to != "paused":
                    raise ValueError("paused must transition recording to paused")
            elif event.event_type == "resumed":
                if current_lifecycle not in {"paused", "interrupted"}:
                    raise ValueError("resumed must follow paused or interrupted")
                if event.lifecycle_from != current_lifecycle or event.lifecycle_to != "recording":
                    raise ValueError("resumed has inconsistent lifecycle fields")
            elif event.event_type == "interrupted":
                if current_lifecycle != "recording" or event.lifecycle_from != "recording" or event.lifecycle_to != "interrupted":
                    raise ValueError("interrupted must transition recording to interrupted")
            elif event.event_type == "completed":
                if index != len(self.events) - 1 or current_lifecycle not in {"recording", "paused", "interrupted"}:
                    raise ValueError("completed must terminate the active lifecycle")
                if event.lifecycle_from != current_lifecycle or event.lifecycle_to != "completed_local":
                    raise ValueError("completed has inconsistent lifecycle fields")
            else:
                raise ValueError("recording_started can only appear as the first event")
            current_lifecycle = event.lifecycle_to

        evidence_sequence = self.provisional_metrics.version.point_sequence
        if evidence_sequence is not None and (
            self.final_sequence is None or evidence_sequence > self.final_sequence
        ):
            raise ValueError("provisional point_sequence cannot exceed final_sequence")
        if self.provisional_metrics.point_count > 0 and self.final_sequence is None:
            raise ValueError("provisional point evidence requires a final_sequence")
        if (
            self.final_sequence is not None
            and self.provisional_metrics.point_count > self.final_sequence + 1
        ):
            raise ValueError("provisional point_count cannot exceed the observation sequence range")
        return self


class CanonicalMetricVersionOut(BaseModel):
    distance_algorithm: str = Field(min_length=1, max_length=64)
    elevation_algorithm: str = Field(min_length=1, max_length=64)
    elevation_source: ElevationSource
    moving_time_algorithm: str = Field(min_length=1, max_length=64)
    simplification_algorithm: str = Field(min_length=1, max_length=64)
    calculated_at: AwareDatetime
    point_sequence: int | None = Field(default=None, ge=0, le=MAX_SEQUENCE)


class CanonicalMetricsOut(BaseModel):
    schema_version: Literal[1]
    state: Literal["canonical"]
    distance_m: float = Field(ge=0, le=MAX_DISTANCE_METERS)
    elapsed_time_s: int = Field(ge=0, le=MAX_COMPLETION_SECONDS)
    moving_time_s: int = Field(ge=0, le=MAX_COMPLETION_SECONDS)
    paused_time_s: int = Field(ge=0, le=MAX_COMPLETION_SECONDS)
    elevation_gain_m: float = Field(ge=0, le=MAX_ELEVATION_METERS)
    elevation_loss_m: float = Field(ge=0, le=MAX_ELEVATION_METERS)
    highest_altitude_m: float | None = Field(default=None, ge=-500, le=10_000)
    lowest_altitude_m: float | None = Field(default=None, ge=-500, le=10_000)
    point_count: int = Field(ge=0, le=MAX_SEQUENCE + 1)
    version: CanonicalMetricVersionOut


class CompletedHikeOut(BaseModel):
    schema_version: Literal[1]
    id: str
    client_hike_id: str
    hike_version: int
    lifecycle: Literal["synced"]
    finalization_id: str
    finalization_version: Literal[2]
    final_sequence: int | None
    latest_sequence: int | None
    route_id: str | None
    route_version: str | None
    title: str = Field(min_length=1, max_length=120)
    notes: str | None = Field(default=None, max_length=5_000)
    start_time: AwareDatetime
    end_time: AwareDatetime
    metrics: CanonicalMetricsOut
    current_metric_revision_id: str = Field(min_length=1, max_length=36)
    terrain_tags: list[Tag] = Field(default_factory=list, max_length=20)
    created_at: AwareDatetime
    updated_at: AwareDatetime
