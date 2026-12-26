from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator, model_validator


MAX_POINT_BATCH_SIZE = 200
# Keep the transport sequence and its ``next_sequence`` acknowledgement inside
# JavaScript's exactly representable integer range. The persisted canonical DTO
# may use int64, but recorder commands originate in a JS client.
MAX_SEQUENCE = 9_007_199_254_740_990
MAX_NEXT_SEQUENCE = MAX_SEQUENCE + 1
MAX_RAW_SENSOR_MAGNITUDE = 1_000_000_000
SHA256_PATTERN = r"^[0-9a-f]{64}$"

VersionName = Annotated[str, Field(min_length=1, max_length=64)]
Reason = Annotated[str, Field(min_length=1, max_length=256)]
Identifier = Annotated[str, Field(min_length=1, max_length=128)]


class StrictPointBatchModel(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class PointBatchPoint(StrictPointBatchModel):
    """Canonical v1 point shape carried inside a bounded ingest batch."""

    schema_version: Literal[1]
    # 36-char hike UUID + 128-char device identifier + 16-char safe sequence
    # plus separators is at most 182 characters.
    id: str = Field(min_length=1, max_length=192)
    hike_id: UUID
    device_session_id: Identifier
    sequence: int = Field(ge=0, le=MAX_SEQUENCE)
    segment_id: Identifier
    lat: float = Field(ge=-MAX_RAW_SENSOR_MAGNITUDE, le=MAX_RAW_SENSOR_MAGNITUDE)
    lng: float = Field(ge=-MAX_RAW_SENSOR_MAGNITUDE, le=MAX_RAW_SENSOR_MAGNITUDE)
    altitude: float | None = Field(
        default=None,
        ge=-MAX_RAW_SENSOR_MAGNITUDE,
        le=MAX_RAW_SENSOR_MAGNITUDE,
    )
    observed_at: AwareDatetime
    received_at: AwareDatetime
    horizontal_accuracy_m: float | None = Field(
        default=None,
        ge=-MAX_RAW_SENSOR_MAGNITUDE,
        le=MAX_RAW_SENSOR_MAGNITUDE,
    )
    vertical_accuracy_m: float | None = Field(
        default=None,
        ge=-MAX_RAW_SENSOR_MAGNITUDE,
        le=MAX_RAW_SENSOR_MAGNITUDE,
    )
    speed_m_s: float | None = Field(
        default=None,
        ge=-MAX_RAW_SENSOR_MAGNITUDE,
        le=MAX_RAW_SENSOR_MAGNITUDE,
    )
    heading_degrees: float | None = Field(
        default=None,
        ge=-MAX_RAW_SENSOR_MAGNITUDE,
        le=MAX_RAW_SENSOR_MAGNITUDE,
    )
    accepted: bool
    rejection_reason: Reason | None = None
    processing_version: VersionName
    provider_timestamp_raw: str | None = Field(default=None, max_length=256)
    normalization_error: Literal["invalid_timestamp"] | None = None

    @field_validator("id", "device_session_id", "segment_id", "processing_version", "rejection_reason")
    @classmethod
    def identifiers_are_trimmed(cls, value):
        if value is not None and value.strip() != value:
            raise ValueError("identifier fields must be trimmed")
        return value

    @model_validator(mode="after")
    def validate_identity_and_processing_result(self):
        expected_id = f"{self.hike_id}:{self.device_session_id}:{self.sequence}"
        if self.id != expected_id:
            raise ValueError("point id must match hike_id, device_session_id, and sequence")
        if self.accepted and (self.rejection_reason is not None or self.normalization_error is not None):
            raise ValueError("accepted points cannot carry rejection or normalization errors")
        if not self.accepted and self.rejection_reason is None:
            raise ValueError("rejected points require a rejection_reason")
        if self.accepted:
            if not -90 <= self.lat <= 90 or not -180 <= self.lng <= 180:
                raise ValueError("accepted points require valid geographic coordinates")
            accepted_sensor_bounds = (
                ("altitude", self.altitude, -500, 10_000),
                ("horizontal_accuracy_m", self.horizontal_accuracy_m, 0, 100_000),
                ("vertical_accuracy_m", self.vertical_accuracy_m, 0, 100_000),
                ("speed_m_s", self.speed_m_s, 0, 500),
                ("heading_degrees", self.heading_degrees, 0, 360),
            )
            for field_name, value, minimum, maximum in accepted_sensor_bounds:
                if value is not None and not minimum <= value <= maximum:
                    raise ValueError(f"accepted point {field_name} is outside its canonical bounds")
        return self


class PointBatchCreate(StrictPointBatchModel):
    batch_id: UUID
    device_session_id: Identifier
    first_sequence: int = Field(ge=0, le=MAX_SEQUENCE)
    last_sequence: int = Field(ge=0, le=MAX_SEQUENCE)
    checksum: str = Field(pattern=SHA256_PATTERN)
    points: list[PointBatchPoint] = Field(min_length=1, max_length=MAX_POINT_BATCH_SIZE)

    @field_validator("device_session_id")
    @classmethod
    def device_session_id_is_trimmed(cls, value):
        if value.strip() != value:
            raise ValueError("device_session_id must be trimmed")
        return value

    @model_validator(mode="after")
    def validate_contiguous_ordered_sequence(self):
        expected_last = self.first_sequence + len(self.points) - 1
        if expected_last > MAX_SEQUENCE or self.last_sequence != expected_last:
            raise ValueError("sequence range must exactly match the point count")
        expected_sequences = list(range(self.first_sequence, self.last_sequence + 1))
        if [point.sequence for point in self.points] != expected_sequences:
            raise ValueError("points must be ordered with contiguous sequence values")
        if any(point.device_session_id != self.device_session_id for point in self.points):
            raise ValueError("every point must match the batch device_session_id")
        if len({point.hike_id for point in self.points}) != 1:
            raise ValueError("every point in a batch must belong to one hike")
        return self

    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={
            "example": {
                "batch_id": "ed6e8b7d-ea98-4fe9-9480-fbc73ea5904f",
                "device_session_id": "3ab763ef-9e4b-4e39-899f-63dd813a1037",
                "first_sequence": 0,
                "last_sequence": 0,
                "checksum": "0" * 64,
                "points": [
                    {
                        "schema_version": 1,
                        "id": "b39ca3a8-29b8-4fcf-836a-eba8e4b213e0:3ab763ef-9e4b-4e39-899f-63dd813a1037:0",
                        "hike_id": "b39ca3a8-29b8-4fcf-836a-eba8e4b213e0",
                        "device_session_id": "3ab763ef-9e4b-4e39-899f-63dd813a1037",
                        "sequence": 0,
                        "segment_id": "3a56a109-fca7-4e92-9066-86ad91209e31",
                        "lat": 51.5074,
                        "lng": -0.1278,
                        "altitude": 45.2,
                        "observed_at": "2026-08-17T09:00:00Z",
                        "received_at": "2026-08-17T09:00:01Z",
                        "horizontal_accuracy_m": 8.0,
                        "vertical_accuracy_m": 12.0,
                        "speed_m_s": 1.2,
                        "heading_degrees": 90.0,
                        "accepted": True,
                        "rejection_reason": None,
                        "processing_version": "point-validation-v2",
                        "provider_timestamp_raw": "1786957200000",
                        "normalization_error": None,
                    }
                ],
            }
        },
    )


class PointBatchAck(StrictPointBatchModel):
    batch_id: UUID
    device_session_id: Identifier
    first_sequence: int = Field(ge=0, le=MAX_SEQUENCE)
    last_sequence: int = Field(ge=0, le=MAX_SEQUENCE)
    point_count: int = Field(ge=1, le=MAX_POINT_BATCH_SIZE)
    accepted_count: int = Field(ge=0, le=MAX_POINT_BATCH_SIZE)
    rejected_count: int = Field(ge=0, le=MAX_POINT_BATCH_SIZE)
    latest_sequence: int = Field(ge=0, le=MAX_SEQUENCE)
    next_sequence: int = Field(ge=1, le=MAX_NEXT_SEQUENCE)
    checksum: str = Field(pattern=SHA256_PATTERN)


class PointBatchReceipt(StrictPointBatchModel):
    batch_id: UUID
    device_session_id: Identifier
    first_sequence: int = Field(ge=0, le=MAX_SEQUENCE)
    last_sequence: int = Field(ge=0, le=MAX_SEQUENCE)
    point_count: int = Field(ge=1, le=MAX_POINT_BATCH_SIZE)
    accepted_count: int = Field(ge=0, le=MAX_POINT_BATCH_SIZE)
    rejected_count: int = Field(ge=0, le=MAX_POINT_BATCH_SIZE)
    checksum: str = Field(pattern=SHA256_PATTERN)

    @model_validator(mode="after")
    def counts_and_range_are_consistent(self):
        if self.accepted_count + self.rejected_count != self.point_count:
            raise ValueError("receipt accepted and rejected counts must equal point_count")
        if self.last_sequence - self.first_sequence + 1 != self.point_count:
            raise ValueError("receipt sequence range must equal point_count")
        return self


SyncLifecycle = Literal[
    "recording",
    "paused",
    "interrupted",
    "sync_pending",
    "publishing",
    "synced",
    "discarded",
    "deleted",
]


class HikeSyncState(StrictPointBatchModel):
    client_hike_id: UUID
    hike_version: int = Field(ge=1, le=2_147_483_647)
    lifecycle: SyncLifecycle
    latest_sequence: int | None = Field(default=None, ge=0, le=MAX_SEQUENCE)
    next_sequence: int = Field(ge=0, le=MAX_NEXT_SEQUENCE)
    final_sequence: int | None = Field(default=None, ge=0, le=MAX_SEQUENCE)
    batch_count: int = Field(ge=0, le=MAX_SEQUENCE)
    point_count: int = Field(ge=0, le=MAX_NEXT_SEQUENCE)
    accepted_count: int = Field(ge=0, le=MAX_NEXT_SEQUENCE)
    rejected_count: int = Field(ge=0, le=MAX_NEXT_SEQUENCE)
    receipts: list[PointBatchReceipt] = Field(max_length=MAX_POINT_BATCH_SIZE)
    has_more: bool
    continuation_after_sequence: int | None = Field(default=None, ge=0, le=MAX_SEQUENCE)

    @model_validator(mode="after")
    def snapshot_and_pagination_are_consistent(self):
        expected_next = 0 if self.latest_sequence is None else self.latest_sequence + 1
        if self.next_sequence != expected_next:
            raise ValueError("next_sequence must follow latest_sequence")
        if self.accepted_count + self.rejected_count != self.point_count:
            raise ValueError("snapshot accepted and rejected counts must equal point_count")
        if self.latest_sequence is None:
            if any((self.batch_count, self.point_count, self.accepted_count, self.rejected_count)):
                raise ValueError("an empty sequence snapshot must have zero cumulative counts")
        elif self.point_count != self.latest_sequence + 1:
            raise ValueError("point_count must cover every contiguous sequence through latest_sequence")
        for previous, current in zip(self.receipts, self.receipts[1:]):
            if current.first_sequence != previous.last_sequence + 1:
                raise ValueError("receipt pages must be ordered and contiguous")
        if self.has_more:
            if not self.receipts or self.continuation_after_sequence != self.receipts[-1].last_sequence:
                raise ValueError("continued pages require the last returned receipt as their cursor")
        elif self.continuation_after_sequence is not None:
            raise ValueError("complete pages cannot include a continuation cursor")
        return self
