from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from pymongo import ASCENDING, DESCENDING
from pymongo.errors import OperationFailure


MIGRATION_VERSION = "20270102_09_local_auth_identity"
MIGRATIONS_COLLECTION = "pathify_schema_migrations"
UUID_PATTERN = "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"
SHA256_PATTERN = "^[0-9a-f]{64}$"
MAX_POINT_BATCH_SIZE = 200
MAX_POINT_BATCH_SEQUENCE = 9_007_199_254_740_990
MAX_LIVE_SNAPSHOT_POINTS = 2
MAX_LIVE_PLANNED_ROUTE_POINTS = 2_000
MAX_COMPLETION_EVENTS = 512


METRIC_VERSION_SCHEMA: dict[str, Any] = {
    "bsonType": "object",
    "additionalProperties": False,
    "required": [
        "distance_algorithm",
        "elevation_algorithm",
        "elevation_source",
        "moving_time_algorithm",
        "simplification_algorithm",
        "calculated_at",
        "point_sequence",
    ],
    "properties": {
        "distance_algorithm": {"bsonType": "string", "minLength": 1, "maxLength": 64},
        "elevation_algorithm": {"bsonType": "string", "minLength": 1, "maxLength": 64},
        "elevation_source": {
            "bsonType": "string",
            "enum": ["device", "barometer", "terrain", "fused", "unknown"],
        },
        "moving_time_algorithm": {"bsonType": "string", "minLength": 1, "maxLength": 64},
        "simplification_algorithm": {"bsonType": "string", "minLength": 1, "maxLength": 64},
        "calculated_at": {"bsonType": "date"},
        "point_sequence": {
            "bsonType": ["int", "long", "null"],
            "minimum": 0,
            "maximum": MAX_POINT_BATCH_SEQUENCE,
        },
    },
}


METRIC_VALUES_SCHEMA: dict[str, Any] = {
    "bsonType": "object",
    "additionalProperties": False,
    "required": [
        "schema_version",
        "state",
        "distance_m",
        "elapsed_time_s",
        "moving_time_s",
        "paused_time_s",
        "elevation_gain_m",
        "elevation_loss_m",
        "highest_altitude_m",
        "lowest_altitude_m",
        "point_count",
        "version",
    ],
    "properties": {
        "schema_version": {"bsonType": ["int", "long"], "enum": [1]},
        "state": {"bsonType": "string", "enum": ["canonical"]},
        "distance_m": {
            "bsonType": ["double", "int", "long", "decimal"],
            "minimum": 0,
            "maximum": 2_000_000,
        },
        "elapsed_time_s": {"bsonType": ["int", "long"], "minimum": 0, "maximum": 6_048_000},
        "moving_time_s": {"bsonType": ["int", "long"], "minimum": 0, "maximum": 6_048_000},
        "paused_time_s": {"bsonType": ["int", "long"], "minimum": 0, "maximum": 6_048_000},
        "elevation_gain_m": {
            "bsonType": ["double", "int", "long", "decimal"],
            "minimum": 0,
            "maximum": 20_000,
        },
        "elevation_loss_m": {
            "bsonType": ["double", "int", "long", "decimal"],
            "minimum": 0,
            "maximum": 20_000,
        },
        "highest_altitude_m": {
            "bsonType": ["double", "int", "long", "decimal", "null"],
            "minimum": -500,
            "maximum": 10_000,
        },
        "lowest_altitude_m": {
            "bsonType": ["double", "int", "long", "decimal", "null"],
            "minimum": -500,
            "maximum": 10_000,
        },
        "point_count": {
            "bsonType": ["int", "long"],
            "minimum": 0,
            "maximum": MAX_POINT_BATCH_SEQUENCE + 1,
        },
        "version": METRIC_VERSION_SCHEMA,
    },
}


PROVISIONAL_METRIC_VALUES_SCHEMA: dict[str, Any] = {
    **METRIC_VALUES_SCHEMA,
    "properties": {
        **METRIC_VALUES_SCHEMA["properties"],
        "state": {"bsonType": "string", "enum": ["provisional"]},
    },
}


COMPLETION_EVENT_SCHEMA: dict[str, Any] = {
    "bsonType": "object",
    "additionalProperties": False,
    "required": [
        "event_id",
        "event_order",
        "segment_id",
        "event_type",
        "lifecycle_from",
        "lifecycle_to",
        "occurred_at",
        "recorded_at",
    ],
    "properties": {
        "event_id": {"bsonType": "string", "minLength": 1, "maxLength": 128},
        "event_order": {"bsonType": ["int", "long"], "minimum": 0, "maximum": 511},
        "segment_id": {"bsonType": "string", "minLength": 1, "maxLength": 128},
        "event_type": {
            "bsonType": "string",
            "enum": ["recording_started", "paused", "resumed", "completed", "interrupted"],
        },
        "lifecycle_from": {
            "bsonType": ["string", "null"],
            "enum": [None, "draft", "preparing", "recording", "paused", "interrupted", "completed_local", "sync_pending"],
        },
        "lifecycle_to": {
            "bsonType": "string",
            "enum": ["draft", "preparing", "recording", "paused", "interrupted", "completed_local", "sync_pending"],
        },
        "occurred_at": {"bsonType": "date"},
        "recorded_at": {"bsonType": "date"},
    },
}


COMPLETION_PUBLICATION_SCHEMA: dict[str, Any] = {
    "bsonType": "object",
    "additionalProperties": False,
    "required": [
        "finalization_id",
        "finalization_version",
        "expected_hike_version",
        "title",
        "notes",
        "end_time",
        "final_sequence",
        "route_id",
        "route_version",
        "events",
        "provisional_metrics",
    ],
    "properties": {
        "finalization_id": {"bsonType": "string", "pattern": UUID_PATTERN},
        "finalization_version": {"bsonType": ["int", "long"], "enum": [2]},
        "expected_hike_version": {"bsonType": ["int", "long"], "minimum": 1},
        "title": {"bsonType": "string", "minLength": 1, "maxLength": 120},
        "notes": {"bsonType": ["string", "null"], "maxLength": 5_000},
        "end_time": {"bsonType": "date"},
        "final_sequence": {
            "bsonType": ["int", "long", "null"],
            "minimum": 0,
            "maximum": MAX_POINT_BATCH_SEQUENCE,
        },
        "route_id": {"bsonType": ["string", "null"], "minLength": 1, "maxLength": 128},
        "route_version": {"bsonType": ["string", "null"], "minLength": 1, "maxLength": 64},
        "events": {
            "bsonType": "array",
            "minItems": 2,
            "maxItems": MAX_COMPLETION_EVENTS,
            "items": COMPLETION_EVENT_SCHEMA,
        },
        "provisional_metrics": PROVISIONAL_METRIC_VALUES_SCHEMA,
    },
}


COMPLETED_HIKE_ACK_SCHEMA: dict[str, Any] = {
    "bsonType": "object",
    "additionalProperties": False,
    "required": [
        "schema_version",
        "id",
        "client_hike_id",
        "hike_version",
        "lifecycle",
        "finalization_id",
        "finalization_version",
        "final_sequence",
        "latest_sequence",
        "route_id",
        "route_version",
        "title",
        "notes",
        "start_time",
        "end_time",
        "metrics",
        "current_metric_revision_id",
        "terrain_tags",
        "created_at",
        "updated_at",
    ],
    "properties": {
        "schema_version": {"bsonType": ["int", "long"], "enum": [1]},
        "id": {"bsonType": "string", "minLength": 1, "maxLength": 64},
        "client_hike_id": {"bsonType": "string", "pattern": UUID_PATTERN},
        "hike_version": {"bsonType": ["int", "long"], "minimum": 2},
        "lifecycle": {"bsonType": "string", "enum": ["synced"]},
        "finalization_id": {"bsonType": "string", "pattern": UUID_PATTERN},
        "finalization_version": {"bsonType": ["int", "long"], "enum": [2]},
        "final_sequence": {
            "bsonType": ["int", "long", "null"],
            "minimum": 0,
            "maximum": MAX_POINT_BATCH_SEQUENCE,
        },
        "latest_sequence": {
            "bsonType": ["int", "long", "null"],
            "minimum": 0,
            "maximum": MAX_POINT_BATCH_SEQUENCE,
        },
        "route_id": {"bsonType": ["string", "null"], "maxLength": 128},
        "route_version": {"bsonType": ["string", "null"], "maxLength": 64},
        "title": {"bsonType": "string", "minLength": 1, "maxLength": 120},
        "notes": {"bsonType": ["string", "null"], "maxLength": 5_000},
        "start_time": {"bsonType": "date"},
        "end_time": {"bsonType": "date"},
        "metrics": METRIC_VALUES_SCHEMA,
        "current_metric_revision_id": {"bsonType": "string", "pattern": UUID_PATTERN},
        "terrain_tags": {
            "bsonType": "array",
            "maxItems": 20,
            "items": {"bsonType": "string", "minLength": 1, "maxLength": 64},
        },
        "created_at": {"bsonType": "date"},
        "updated_at": {"bsonType": "date"},
    },
}


LIVE_GPS_POINT_SCHEMA: dict[str, Any] = {
    "bsonType": "object",
    "additionalProperties": False,
    "required": ["lat", "lng", "timestamp"],
    "properties": {
        "lat": {"bsonType": ["double", "int", "long", "decimal"], "minimum": -90, "maximum": 90},
        "lng": {"bsonType": ["double", "int", "long", "decimal"], "minimum": -180, "maximum": 180},
        "altitude": {
            "bsonType": ["double", "int", "long", "decimal", "null"],
            "minimum": -500,
            "maximum": 10_000,
        },
        "timestamp": {"bsonType": "date"},
    },
}


PLANNED_ROUTE_POINT_SCHEMA: dict[str, Any] = {
    "bsonType": "object",
    "additionalProperties": False,
    "required": ["lat", "lng"],
    "properties": {
        "lat": {"bsonType": ["double", "int", "long", "decimal"], "minimum": -90, "maximum": 90},
        "lng": {"bsonType": ["double", "int", "long", "decimal"], "minimum": -180, "maximum": 180},
        "altitude": {
            "bsonType": ["double", "int", "long", "decimal", "null"],
            "minimum": -500,
            "maximum": 10_000,
        },
        "timestamp": {"bsonType": "date"},
    },
}


POINT_BATCH_POINT_SCHEMA: dict[str, Any] = {
    "bsonType": "object",
    "additionalProperties": False,
    "required": [
        "schema_version",
        "id",
        "hike_id",
        "device_session_id",
        "sequence",
        "segment_id",
        "lat",
        "lng",
        "observed_at",
        "received_at",
        "accepted",
        "processing_version",
    ],
    "properties": {
        "schema_version": {"bsonType": ["int", "long"], "enum": [1]},
        "id": {"bsonType": "string", "minLength": 1, "maxLength": 192},
        "hike_id": {"bsonType": "string", "pattern": UUID_PATTERN},
        "device_session_id": {"bsonType": "string", "minLength": 1, "maxLength": 128},
        "sequence": {
            "bsonType": ["int", "long"],
            "minimum": 0,
            "maximum": MAX_POINT_BATCH_SEQUENCE,
        },
        "segment_id": {"bsonType": "string", "minLength": 1, "maxLength": 128},
        "lat": {
            "bsonType": ["double", "int", "long", "decimal"],
            "minimum": -1_000_000_000,
            "maximum": 1_000_000_000,
        },
        "lng": {
            "bsonType": ["double", "int", "long", "decimal"],
            "minimum": -1_000_000_000,
            "maximum": 1_000_000_000,
        },
        "altitude": {
            "bsonType": ["double", "int", "long", "decimal", "null"],
            "minimum": -1_000_000_000,
            "maximum": 1_000_000_000,
        },
        "observed_at": {"bsonType": "date"},
        "received_at": {"bsonType": "date"},
        "horizontal_accuracy_m": {
            "bsonType": ["double", "int", "long", "decimal", "null"],
            "minimum": -1_000_000_000,
            "maximum": 1_000_000_000,
        },
        "vertical_accuracy_m": {
            "bsonType": ["double", "int", "long", "decimal", "null"],
            "minimum": -1_000_000_000,
            "maximum": 1_000_000_000,
        },
        "speed_m_s": {
            "bsonType": ["double", "int", "long", "decimal", "null"],
            "minimum": -1_000_000_000,
            "maximum": 1_000_000_000,
        },
        "heading_degrees": {
            "bsonType": ["double", "int", "long", "decimal", "null"],
            "minimum": -1_000_000_000,
            "maximum": 1_000_000_000,
        },
        "accepted": {"bsonType": "bool"},
        "rejection_reason": {"bsonType": ["string", "null"], "maxLength": 256},
        "processing_version": {"bsonType": "string", "minLength": 1, "maxLength": 64},
        "provider_timestamp_raw": {"bsonType": ["string", "null"], "maxLength": 256},
        "normalization_error": {"enum": [None, "invalid_timestamp"]},
    },
}

POINT_BATCH_ACK_SCHEMA: dict[str, Any] = {
    "bsonType": "object",
    "additionalProperties": False,
    "required": [
        "batch_id",
        "device_session_id",
        "first_sequence",
        "last_sequence",
        "point_count",
        "accepted_count",
        "rejected_count",
        "latest_sequence",
        "next_sequence",
        "checksum",
    ],
    "properties": {
        "batch_id": {"bsonType": "string", "pattern": UUID_PATTERN},
        "device_session_id": {"bsonType": "string", "minLength": 1, "maxLength": 128},
        "first_sequence": {
            "bsonType": ["int", "long"],
            "minimum": 0,
            "maximum": MAX_POINT_BATCH_SEQUENCE,
        },
        "last_sequence": {
            "bsonType": ["int", "long"],
            "minimum": 0,
            "maximum": MAX_POINT_BATCH_SEQUENCE,
        },
        "point_count": {
            "bsonType": ["int", "long"],
            "minimum": 1,
            "maximum": MAX_POINT_BATCH_SIZE,
        },
        "accepted_count": {
            "bsonType": ["int", "long"],
            "minimum": 0,
            "maximum": MAX_POINT_BATCH_SIZE,
        },
        "rejected_count": {
            "bsonType": ["int", "long"],
            "minimum": 0,
            "maximum": MAX_POINT_BATCH_SIZE,
        },
        "latest_sequence": {
            "bsonType": ["int", "long"],
            "minimum": 0,
            "maximum": MAX_POINT_BATCH_SEQUENCE,
        },
        "next_sequence": {
            "bsonType": ["int", "long"],
            "minimum": 1,
            "maximum": MAX_POINT_BATCH_SEQUENCE + 1,
        },
        "checksum": {"bsonType": "string", "pattern": SHA256_PATTERN},
    },
}


def _validator(required: list[str], properties: dict[str, Any]) -> dict[str, Any]:
    return {"$jsonSchema": {"bsonType": "object", "required": required, "properties": properties}}


COLLECTION_VALIDATORS: dict[str, dict[str, Any]] = {
    "users": _validator(["email"], {"email": {"bsonType": "string"}}),
    "hikes": _validator(
        [
            "user_id",
            "client_hike_id",
            "hike_version",
            "lifecycle",
            "create_fingerprint",
            "batch_count",
            "point_count",
            "accepted_count",
            "rejected_count",
            "title",
            "start_time",
            "path",
        ],
        {
            "user_id": {"bsonType": "objectId"},
            "client_hike_id": {"bsonType": "string", "pattern": UUID_PATTERN},
            "hike_version": {"bsonType": ["int", "long"], "minimum": 1},
            "lifecycle": {
                "bsonType": "string",
                "enum": ["recording", "paused", "interrupted", "sync_pending", "publishing", "synced", "discarded", "deleted"],
            },
            "create_fingerprint": {"bsonType": "string", "pattern": "^[0-9a-f]{64}$"},
            "finalization_id": {"bsonType": "string", "pattern": UUID_PATTERN},
            "finalization_version": {"bsonType": ["int", "long"], "enum": [1, 2]},
            "finalization_fingerprint": {"bsonType": "string", "pattern": "^[0-9a-f]{64}$"},
            "publication_reservation_id": {"bsonType": "string", "pattern": UUID_PATTERN},
            "publication_fingerprint": {"bsonType": "string", "pattern": SHA256_PATTERN},
            "final_sequence": {"bsonType": ["int", "long", "null"], "minimum": 0},
            "latest_sequence": {"bsonType": ["int", "long", "null"], "minimum": 0},
            "batch_count": {"bsonType": ["int", "long"], "minimum": 0},
            "point_count": {"bsonType": ["int", "long"], "minimum": 0},
            "accepted_count": {"bsonType": ["int", "long"], "minimum": 0},
            "rejected_count": {"bsonType": ["int", "long"], "minimum": 0},
            "title": {"bsonType": "string"},
            "notes": {"bsonType": ["string", "null"], "maxLength": 5_000},
            "start_time": {"bsonType": "date"},
            "path": {"bsonType": "array", "maxItems": 2_000},
            "metrics": METRIC_VALUES_SCHEMA,
            "current_metric_revision_id": {"bsonType": "string", "pattern": UUID_PATTERN},
        },
    ),
    "hike_point_batches": _validator(
        [
            "user_id",
            "hike_id",
            "client_hike_id",
            "device_session_id",
            "batch_id",
            "first_sequence",
            "last_sequence",
            "point_count",
            "accepted_count",
            "checksum",
            "request_fingerprint",
            "points",
            "acknowledgement",
            "status",
            "reservation_active",
            "received_at",
            "created_at",
        ],
        {
            "user_id": {"bsonType": "objectId"},
            "hike_id": {"bsonType": "objectId"},
            "client_hike_id": {"bsonType": "string", "pattern": UUID_PATTERN},
            "device_session_id": {"bsonType": "string", "minLength": 1, "maxLength": 128},
            "batch_id": {"bsonType": "string", "pattern": UUID_PATTERN},
            "first_sequence": {
                "bsonType": ["int", "long"],
                "minimum": 0,
                "maximum": MAX_POINT_BATCH_SEQUENCE,
            },
            "last_sequence": {
                "bsonType": ["int", "long"],
                "minimum": 0,
                "maximum": MAX_POINT_BATCH_SEQUENCE,
            },
            "point_count": {
                "bsonType": ["int", "long"],
                "minimum": 1,
                "maximum": MAX_POINT_BATCH_SIZE,
            },
            "accepted_count": {
                "bsonType": ["int", "long"],
                "minimum": 0,
                "maximum": MAX_POINT_BATCH_SIZE,
            },
            "checksum": {"bsonType": "string", "pattern": SHA256_PATTERN},
            "request_fingerprint": {"bsonType": "string", "pattern": SHA256_PATTERN},
            "points": {
                "bsonType": "array",
                "minItems": 1,
                "maxItems": MAX_POINT_BATCH_SIZE,
                "items": POINT_BATCH_POINT_SCHEMA,
            },
            "status": {"bsonType": "string", "enum": ["pending", "committed", "aborted"]},
            "reservation_active": {"bsonType": "bool"},
            "acknowledgement": POINT_BATCH_ACK_SCHEMA,
            "received_at": {"bsonType": "date"},
            "created_at": {"bsonType": "date"},
            "committed_at": {"bsonType": "date"},
            "aborted_at": {"bsonType": "date"},
            "abort_reason": {
                "bsonType": "string",
                "enum": ["sequence_overlap", "terminal_hike"],
            },
        },
    ),
    "hike_segment_events": _validator(
        [
            "user_id",
            "hike_id",
            "client_hike_id",
            "finalization_id",
            *COMPLETION_EVENT_SCHEMA["required"],
            "event_fingerprint",
            "created_at",
        ],
        {
            "user_id": {"bsonType": "objectId"},
            "hike_id": {"bsonType": "objectId"},
            "client_hike_id": {"bsonType": "string", "pattern": UUID_PATTERN},
            "finalization_id": {"bsonType": "string", "pattern": UUID_PATTERN},
            **COMPLETION_EVENT_SCHEMA["properties"],
            "event_fingerprint": {"bsonType": "string", "pattern": SHA256_PATTERN},
            "created_at": {"bsonType": "date"},
        },
    ),
    "hike_finalizations": _validator(
        [
            "user_id",
            "hike_id",
            "client_hike_id",
            "finalization_id",
            "finalization_version",
            "command_fingerprint",
            "publication",
            "status",
            "metric_revision_id",
            "calculated_at",
            "created_at",
        ],
        {
            "user_id": {"bsonType": "objectId"},
            "hike_id": {"bsonType": "objectId"},
            "client_hike_id": {"bsonType": "string", "pattern": UUID_PATTERN},
            "finalization_id": {"bsonType": "string", "pattern": UUID_PATTERN},
            "finalization_version": {"bsonType": ["int", "long"], "enum": [2]},
            "command_fingerprint": {"bsonType": "string", "pattern": SHA256_PATTERN},
            "publication": COMPLETION_PUBLICATION_SCHEMA,
            "status": {"bsonType": "string", "enum": ["pending", "committed", "aborted"]},
            "metric_revision_id": {"bsonType": "string", "pattern": UUID_PATTERN},
            "input_fingerprint": {"bsonType": "string", "pattern": SHA256_PATTERN},
            "metric_revision_fingerprint": {"bsonType": "string", "pattern": SHA256_PATTERN},
            "calculated_metrics": METRIC_VALUES_SCHEMA,
            "acknowledgement": COMPLETED_HIKE_ACK_SCHEMA,
            "calculated_at": {"bsonType": "date"},
            "created_at": {"bsonType": "date"},
            "committed_at": {"bsonType": "date"},
            "aborted_at": {"bsonType": "date"},
            "abort_reason": {
                "bsonType": "string",
                "enum": ["hike_compare_and_swap_lost", "canonical_metric_out_of_bounds"],
            },
        },
    ),
    "hike_metric_revisions": _validator(
        [
            "schema_version",
            "revision_id",
            "user_id",
            "hike_id",
            "client_hike_id",
            "finalization_id",
            "processor_algorithm",
            "input_high_water_sequence",
            "input_fingerprint",
            "provisional_evidence_fingerprint",
            "metrics",
            "calculated_at",
            "revision_fingerprint",
        ],
        {
            "schema_version": {"bsonType": ["int", "long"], "enum": [1]},
            "revision_id": {"bsonType": "string", "pattern": UUID_PATTERN},
            "user_id": {"bsonType": "objectId"},
            "hike_id": {"bsonType": "objectId"},
            "client_hike_id": {"bsonType": "string", "pattern": UUID_PATTERN},
            "finalization_id": {"bsonType": "string", "pattern": UUID_PATTERN},
            "processor_algorithm": {"bsonType": "string", "minLength": 1, "maxLength": 64},
            "input_high_water_sequence": {
                "bsonType": ["int", "long", "null"],
                "minimum": 0,
                "maximum": MAX_POINT_BATCH_SEQUENCE,
            },
            "input_fingerprint": {"bsonType": "string", "pattern": SHA256_PATTERN},
            "provisional_evidence_fingerprint": {"bsonType": "string", "pattern": SHA256_PATTERN},
            "metrics": METRIC_VALUES_SCHEMA,
            "calculated_at": {"bsonType": "date"},
            "revision_fingerprint": {"bsonType": "string", "pattern": SHA256_PATTERN},
        },
    ),
    "user_routes": _validator(
        ["user_id", "title", "description", "path", "created_at"],
        {
            "user_id": {"bsonType": "objectId"},
            "client_route_id": {"bsonType": "string", "pattern": UUID_PATTERN},
            "route_version": {"bsonType": ["int", "long"], "enum": [1]},
            "geometry_source": {"bsonType": "string", "enum": ["mapbox_directions"]},
            "routing_profile": {"bsonType": "string", "enum": ["walking"]},
            "create_fingerprint": {"bsonType": "string", "pattern": SHA256_PATTERN},
            "quota_slot": {
                "bsonType": ["int", "long"],
                "minimum": 0,
                "maximum": 9,
            },
            "title": {"bsonType": "string", "minLength": 1, "maxLength": 120},
            "description": {"bsonType": "string", "minLength": 1, "maxLength": 5_000},
            "difficulty": {"bsonType": ["int", "long"], "minimum": 1, "maximum": 5},
            "terrain_tags": {
                "bsonType": "array",
                "maxItems": 20,
                "items": {"bsonType": "string", "minLength": 1, "maxLength": 64},
            },
            "estimated_duration_minutes": {
                "bsonType": ["int", "long"],
                "minimum": 1,
                "maximum": 100_800,
            },
            "distance_km": {
                "bsonType": ["double", "int", "long", "decimal"],
                "minimum": 0,
                "maximum": 2_000,
            },
            "elevation_gain_m": {
                "bsonType": ["double", "int", "long", "decimal"],
                "minimum": 0,
                "maximum": 20_000,
            },
            "path": {
                "bsonType": "array",
                "minItems": 1,
                "maxItems": 2_000,
                "items": PLANNED_ROUTE_POINT_SCHEMA,
            },
            "start_location": {"bsonType": "object"},
            "image_url": {"bsonType": ["string", "null"], "maxLength": 2_048},
            "created_at": {"bsonType": "date"},
        },
    ),
    "editor_routes": _validator(
        ["title", "description", "path"],
        {
            "title": {"bsonType": "string"},
            "description": {"bsonType": "string"},
            "path": {"bsonType": "array"},
            "start_location": {"bsonType": "object"},
        },
    ),
    "live_sessions": _validator(
        ["user_id", "title", "start_time", "share_id", "is_live"],
        {
            "user_id": {"bsonType": "objectId"},
            "title": {"bsonType": "string", "minLength": 1, "maxLength": 120},
            "start_time": {"bsonType": "date"},
            "share_id": {"bsonType": "string"},
            "is_live": {"bsonType": "bool"},
            "path": {
                "bsonType": "array",
                "maxItems": MAX_LIVE_SNAPSHOT_POINTS,
                "items": LIVE_GPS_POINT_SCHEMA,
            },
            "planned_route": {
                "bsonType": "array",
                "maxItems": MAX_LIVE_PLANNED_ROUTE_POINTS,
                "items": LIVE_GPS_POINT_SCHEMA,
            },
            "latest_point": {
                **LIVE_GPS_POINT_SCHEMA,
                "bsonType": ["object", "null"],
            },
            "terrain_tags": {
                "bsonType": "array",
                "maxItems": 20,
                "items": {"bsonType": "string", "minLength": 1, "maxLength": 64},
            },
            "distance_km": {
                "bsonType": ["double", "int", "long", "decimal"],
                "minimum": 0,
                "maximum": 1_000,
            },
            "elevation_gain_m": {
                "bsonType": ["double", "int", "long", "decimal"],
                "minimum": 0,
                "maximum": 20_000,
            },
            "cheer_count": {"bsonType": ["int", "long"], "minimum": 0},
            "created_at": {"bsonType": "date"},
            "updated_at": {"bsonType": "date"},
        },
    ),
    "rate_limits": _validator(["expires_at"], {"expires_at": {"bsonType": "date"}}),
}

# This collection is new and exclusively written through the strict ingest
# service, so its persisted shape can reject unknown fields as well. Existing
# legacy collections intentionally remain permissive during staged migration.
COLLECTION_VALIDATORS["hike_point_batches"]["$jsonSchema"]["additionalProperties"] = False
COLLECTION_VALIDATORS["hike_point_batches"]["$jsonSchema"]["properties"]["_id"] = {
    "bsonType": "objectId",
}
for strict_collection_name in (
    "hike_segment_events",
    "hike_finalizations",
    "hike_metric_revisions",
):
    COLLECTION_VALIDATORS[strict_collection_name]["$jsonSchema"]["additionalProperties"] = False
    COLLECTION_VALIDATORS[strict_collection_name]["$jsonSchema"]["properties"]["_id"] = {
        "bsonType": "objectId",
    }

COLLECTION_INDEXES: dict[str, list[tuple[list[tuple[str, int]], dict[str, Any]]]] = {
    "users": [
        ([("email", ASCENDING)], {"name": "users_email"}),
        ([("email_canonical", ASCENDING)], {
            "name": "users_canonical_email",
            "unique": True,
            "partialFilterExpression": {"email_canonical": {"$type": "string"}},
        }),
        ([("google_id", ASCENDING)], {
            "name": "users_google_identity",
            "unique": True,
            "partialFilterExpression": {"google_id": {"$type": "string"}},
        }),
    ],
    "hikes": [
        ([("user_id", ASCENDING), ("start_time", DESCENDING)], {"name": "hikes_owner_start_time"}),
        (
            [("user_id", ASCENDING), ("client_hike_id", ASCENDING)],
            {
                "name": "hikes_owner_client_hike_id",
                "unique": True,
                "partialFilterExpression": {"client_hike_id": {"$type": "string"}},
            },
        ),
        ([("start_location", "2dsphere")], {"name": "hikes_start_location"}),
    ],
    "hike_point_batches": [
        (
            [("hike_id", ASCENDING), ("device_session_id", ASCENDING), ("batch_id", ASCENDING)],
            {"name": "hike_point_batches_identity", "unique": True},
        ),
        (
            [("hike_id", ASCENDING), ("first_sequence", ASCENDING)],
            {
                "name": "hike_point_batches_hike_first_sequence",
                "unique": True,
                "partialFilterExpression": {"reservation_active": True},
            },
        ),
    ],
    "hike_segment_events": [
        (
            [("user_id", ASCENDING), ("hike_id", ASCENDING), ("event_id", ASCENDING)],
            {"name": "hike_segment_events_owner_hike_event", "unique": True},
        ),
        (
            [("user_id", ASCENDING), ("hike_id", ASCENDING), ("event_order", ASCENDING)],
            {"name": "hike_segment_events_owner_hike_order", "unique": True},
        ),
    ],
    "hike_finalizations": [
        (
            [("user_id", ASCENDING), ("hike_id", ASCENDING), ("finalization_id", ASCENDING)],
            {"name": "hike_finalizations_owner_hike_identity", "unique": True},
        ),
        (
            [("user_id", ASCENDING), ("hike_id", ASCENDING)],
            {
                "name": "hike_finalizations_owner_hike_pending",
                "unique": True,
                "partialFilterExpression": {"status": "pending"},
            },
        ),
    ],
    "hike_metric_revisions": [
        (
            [("user_id", ASCENDING), ("hike_id", ASCENDING), ("revision_id", ASCENDING)],
            {"name": "hike_metric_revisions_owner_hike_revision", "unique": True},
        ),
        (
            [("user_id", ASCENDING), ("hike_id", ASCENDING), ("input_fingerprint", ASCENDING)],
            {"name": "hike_metric_revisions_owner_hike_input", "unique": True},
        ),
    ],
    "user_routes": [
        ([("user_id", ASCENDING), ("created_at", DESCENDING)], {"name": "user_routes_owner_created_at"}),
        (
            [("user_id", ASCENDING), ("client_route_id", ASCENDING)],
            {
                "name": "user_routes_owner_client_route_id",
                "unique": True,
                "partialFilterExpression": {"client_route_id": {"$type": "string"}},
            },
        ),
        (
            [("user_id", ASCENDING), ("quota_slot", ASCENDING)],
            {
                "name": "user_routes_owner_quota_slot",
                "unique": True,
                "partialFilterExpression": {"quota_slot": {"$exists": True}},
            },
        ),
        ([("start_location", "2dsphere")], {"name": "user_routes_start_location"}),
    ],
    "editor_routes": [([("start_location", "2dsphere")], {"name": "editor_routes_start_location"})],
    "live_sessions": [
        ([("share_id", ASCENDING)], {"name": "live_sessions_share_id", "unique": True}),
        ([("user_id", ASCENDING), ("is_live", ASCENDING), ("created_at", DESCENDING)], {"name": "live_sessions_owner_status_created_at"}),
    ],
    "rate_limits": [([("expires_at", ASCENDING)], {"name": "rate_limits_expires_at", "expireAfterSeconds": 0})],
}


async def _apply_validator(database, collection_name: str, validator: dict[str, Any]) -> None:
    command = {
        "collMod": collection_name,
        "validator": validator,
        "validationLevel": "moderate",
        "validationAction": "error",
    }
    try:
        await database.command(command)
    except OperationFailure as exc:
        if exc.code != 26:  # NamespaceNotFound
            raise
        await database.create_collection(
            collection_name,
            validator=validator,
            validationLevel="moderate",
            validationAction="error",
        )


async def _trim_legacy_live_session_paths(database) -> int:
    """Keep only the newest two legacy path points before installing the bound."""
    result = await database["live_sessions"].update_many(
        {f"path.{MAX_LIVE_SNAPSHOT_POINTS}": {"$exists": True}},
        [{"$set": {"path": {"$slice": ["$path", -MAX_LIVE_SNAPSHOT_POINTS]}}}],
    )
    return int(result.modified_count)


def _same_index_keys(existing: dict[str, Any], keys: list[tuple[str, Any]]) -> bool:
    return list(existing.get("key", [])) == list(keys)


def _compatible_index_options(existing: dict[str, Any], options: dict[str, Any]) -> bool:
    return (
        bool(existing.get("unique", False)) == bool(options.get("unique", False))
        and existing.get("expireAfterSeconds") == options.get("expireAfterSeconds")
        and existing.get("partialFilterExpression") == options.get("partialFilterExpression")
    )


async def _index_plan(database) -> tuple[list[tuple[Any, list[tuple[str, Any]], dict[str, Any]]], int]:
    """Return indexes to create and count compatible legacy/current indexes."""
    indexes_to_create = []
    compatible_existing = 0

    for collection_name, indexes in COLLECTION_INDEXES.items():
        collection = database[collection_name]
        try:
            existing_indexes = await collection.index_information()
        except OperationFailure as exc:
            if exc.code != 26:  # NamespaceNotFound
                raise
            existing_indexes = {}

        for keys, options in indexes:
            same_key_indexes = [index for index in existing_indexes.values() if _same_index_keys(index, keys)]
            if not same_key_indexes:
                indexes_to_create.append((collection, keys, options))
                continue
            if any(_compatible_index_options(index, options) for index in same_key_indexes):
                compatible_existing += 1
                continue
            raise RuntimeError(
                f"Existing {collection_name} index for {keys!r} conflicts with required options; resolve it before migration"
            )

    return indexes_to_create, compatible_existing


async def apply_database_schema(database, *, dry_run: bool = False) -> dict[str, int | str]:
    """Apply bounded validators after required compatibility rewrites."""
    indexes_to_create, compatible_existing = await _index_plan(database)
    total_indexes = sum(len(indexes) for indexes in COLLECTION_INDEXES.values())

    if dry_run:
        return {
            "version": MIGRATION_VERSION,
            "validators": len(COLLECTION_VALIDATORS),
            "indexes": total_indexes,
            "indexes_to_create": len(indexes_to_create),
            "compatible_existing_indexes": compatible_existing,
            "status": "dry-run",
        }

    live_session_paths_trimmed = await _trim_legacy_live_session_paths(database)

    for collection_name, validator in COLLECTION_VALIDATORS.items():
        await _apply_validator(database, collection_name, validator)

    for collection, keys, options in indexes_to_create:
        await collection.create_index(keys, **options)

    await database[MIGRATIONS_COLLECTION].update_one(
        {"version": MIGRATION_VERSION},
        {"$set": {"applied_at": datetime.now(timezone.utc), "status": "applied"}},
        upsert=True,
    )
    return {
        "version": MIGRATION_VERSION,
        "validators": len(COLLECTION_VALIDATORS),
        "indexes": total_indexes,
        "indexes_created": len(indexes_to_create),
        "compatible_existing_indexes": compatible_existing,
        "live_session_paths_trimmed": live_session_paths_trimmed,
        "status": "applied",
    }
