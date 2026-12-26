from __future__ import annotations

import math
from datetime import datetime, timedelta
from typing import Any, Iterable


DISTANCE_ALGORITHM = "haversine-segments-v2"
ELEVATION_ALGORITHM = "noise-gate-vertical-accuracy-v2"
MOVING_TIME_ALGORITHM = "segment-events-v1"
SIMPLIFICATION_ALGORITHM = "none-v1"
METRIC_PROCESSOR_ALGORITHM = "server-canonical-metrics-v1"
ELEVATION_JITTER_THRESHOLD_M = 3.0
MAX_ELEVATION_VERTICAL_ACCURACY_M = 50.0


def _haversine_distance_m(left: dict[str, Any], right: dict[str, Any]) -> float:
    earth_radius_m = 6_371_000.0
    left_lat = math.radians(float(left["lat"]))
    right_lat = math.radians(float(right["lat"]))
    latitude_delta = right_lat - left_lat
    longitude_delta = math.radians(float(right["lng"]) - float(left["lng"]))
    haversine = (
        math.sin(latitude_delta / 2) ** 2
        + math.cos(left_lat) * math.cos(right_lat) * math.sin(longitude_delta / 2) ** 2
    )
    return 2 * earth_radius_m * math.atan2(
        math.sqrt(haversine),
        math.sqrt(1 - haversine),
    )


def _duration_metrics(events: list[dict[str, Any]], end_time: datetime) -> dict[str, int]:
    ordered = sorted(events, key=lambda event: int(event["event_order"]))
    start_time = ordered[0]["occurred_at"]
    elapsed_seconds = max(0, int((end_time - start_time).total_seconds()))
    paused_at: datetime | None = None
    paused_duration = timedelta()

    for event in ordered:
        occurred_at = event["occurred_at"]
        if event["event_type"] in {"paused", "interrupted"} and paused_at is None:
            paused_at = occurred_at
        elif event["event_type"] == "resumed" and paused_at is not None:
            paused_duration += max(timedelta(), occurred_at - paused_at)
            paused_at = None

    if paused_at is not None:
        paused_duration += max(timedelta(), end_time - paused_at)
    # The TypeScript v1 event algorithm sums exact pause intervals and floors
    # once. Flooring each interval would lose a second across short pauses.
    paused_seconds = max(0, int(paused_duration.total_seconds()))
    paused_seconds = min(elapsed_seconds, paused_seconds)
    return {
        "elapsed_time_s": elapsed_seconds,
        "moving_time_s": elapsed_seconds - paused_seconds,
        "paused_time_s": paused_seconds,
    }


def calculate_canonical_metrics(
    points: Iterable[dict[str, Any]],
    events: list[dict[str, Any]],
    *,
    end_time: datetime,
    calculated_at: datetime,
) -> dict[str, Any]:
    """Port the M1 metric algorithms over acknowledged accepted point facts."""
    ordered_points = sorted(points, key=lambda point: int(point["sequence"]))
    distance_m = 0.0
    elevation_gain_m = 0.0
    elevation_loss_m = 0.0
    highest_altitude_m: float | None = None
    lowest_altitude_m: float | None = None
    point_count = 0
    last_accepted_sequence: int | None = None
    last_distance_point: dict[str, Any] | None = None
    elevation_segment_id: str | None = None
    elevation_baseline_m: float | None = None
    elevation_candidate_high_m: float | None = None
    elevation_candidate_low_m: float | None = None

    for point in ordered_points:
        if not point.get("accepted", False):
            continue
        point_count += 1
        last_accepted_sequence = int(point["sequence"])

        if last_distance_point is not None and last_distance_point["segment_id"] == point["segment_id"]:
            distance_m += _haversine_distance_m(last_distance_point, point)
        last_distance_point = point

        altitude = point.get("altitude")
        vertical_accuracy = point.get("vertical_accuracy_m")
        altitude_usable = (
            altitude is not None
            and math.isfinite(float(altitude))
            and (
                vertical_accuracy is None
                or float(vertical_accuracy) <= MAX_ELEVATION_VERTICAL_ACCURACY_M
            )
        )
        if not altitude_usable:
            continue

        altitude_m = float(altitude)
        highest_altitude_m = (
            altitude_m if highest_altitude_m is None else max(highest_altitude_m, altitude_m)
        )
        lowest_altitude_m = (
            altitude_m if lowest_altitude_m is None else min(lowest_altitude_m, altitude_m)
        )

        if elevation_segment_id != point["segment_id"] or elevation_baseline_m is None:
            elevation_segment_id = point["segment_id"]
            elevation_baseline_m = altitude_m
            elevation_candidate_high_m = altitude_m
            elevation_candidate_low_m = altitude_m
            continue

        candidate_high_m = max(
            altitude_m if elevation_candidate_high_m is None else elevation_candidate_high_m,
            altitude_m,
        )
        candidate_low_m = min(
            altitude_m if elevation_candidate_low_m is None else elevation_candidate_low_m,
            altitude_m,
        )
        elevation_candidate_high_m = candidate_high_m
        elevation_candidate_low_m = candidate_low_m

        if candidate_high_m - elevation_baseline_m >= ELEVATION_JITTER_THRESHOLD_M:
            elevation_gain_m += candidate_high_m - elevation_baseline_m
            elevation_baseline_m = candidate_high_m
            elevation_candidate_low_m = candidate_high_m
        elif elevation_baseline_m - candidate_low_m >= ELEVATION_JITTER_THRESHOLD_M:
            elevation_loss_m += elevation_baseline_m - candidate_low_m
            elevation_baseline_m = candidate_low_m
            elevation_candidate_high_m = candidate_low_m

    return {
        "schema_version": 1,
        "state": "canonical",
        "distance_m": distance_m,
        **_duration_metrics(events, end_time),
        "elevation_gain_m": elevation_gain_m,
        "elevation_loss_m": elevation_loss_m,
        "highest_altitude_m": highest_altitude_m,
        "lowest_altitude_m": lowest_altitude_m,
        "point_count": point_count,
        "version": {
            "distance_algorithm": DISTANCE_ALGORITHM,
            "elevation_algorithm": ELEVATION_ALGORITHM,
            "elevation_source": "device",
            "moving_time_algorithm": MOVING_TIME_ALGORITHM,
            "simplification_algorithm": SIMPLIFICATION_ALGORITHM,
            "calculated_at": calculated_at,
            "point_sequence": last_accepted_sequence,
        },
    }
