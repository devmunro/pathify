import json
import unittest
from pathlib import Path
from typing import get_args

from pydantic import ValidationError

from schemas.hike import GPSPoint
from schemas.v1 import (
    SCHEMA_VERSION,
    CoordinateDTO,
    ElevationSource,
    HikeDTO,
    HikeLifecycle,
    MetricDTO,
    MetricState,
    MetricVersionDTO,
    PointDTO,
    RouteDTO,
    RouteSource,
    RouteVisibility,
    UnitSystem,
    UserDTO,
    UserRole,
    UserStatus,
)


CONTRACT_PATH = Path(__file__).resolve().parents[2] / "contracts" / "v1" / "domain-contract.json"

MODEL_TYPES = {
    "CoordinateDTO": CoordinateDTO,
    "UserDTO": UserDTO,
    "RouteDTO": RouteDTO,
    "PointDTO": PointDTO,
    "MetricVersionDTO": MetricVersionDTO,
    "MetricDTO": MetricDTO,
    "HikeDTO": HikeDTO,
}

ENUM_TYPES = {
    "UnitSystem": UnitSystem,
    "UserStatus": UserStatus,
    "UserRole": UserRole,
    "RouteVisibility": RouteVisibility,
    "RouteSource": RouteSource,
    "HikeLifecycle": HikeLifecycle,
    "MetricState": MetricState,
    "ElevationSource": ElevationSource,
}


class DomainContractV1Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.contract = json.loads(CONTRACT_PATH.read_text(encoding="utf-8"))

    def test_pydantic_fields_match_language_neutral_contract(self):
        for name, model_type in MODEL_TYPES.items():
            with self.subTest(model=name):
                self.assertEqual(
                    list(model_type.model_fields),
                    self.contract["models"][name]["fields"],
                )

    def test_all_fields_are_required_and_nullability_matches_contract(self):
        for name, model_type in MODEL_TYPES.items():
            nullable_fields = set(self.contract["models"][name]["nullable_fields"])
            for field_name, field in model_type.model_fields.items():
                with self.subTest(model=name, field=field_name):
                    self.assertTrue(field.is_required())
                    self.assertEqual(type(None) in get_args(field.annotation), field_name in nullable_fields)

    def test_enums_match_language_neutral_contract(self):
        self.assertEqual(SCHEMA_VERSION, self.contract["version"])
        for name, enum_type in ENUM_TYPES.items():
            with self.subTest(enum=name):
                self.assertEqual(
                    [member.value for member in enum_type],
                    self.contract["enums"][name],
                )

    def test_every_v1_dto_round_trips_without_field_loss(self):
        for name, model_type in MODEL_TYPES.items():
            with self.subTest(model=name):
                payload = self.contract["examples"][name]
                parsed = model_type.model_validate(payload)
                serialized = json.loads(parsed.model_dump_json())
                reparsed = model_type.model_validate(serialized)

                self.assertEqual(parsed, reparsed)
                self.assertEqual(serialized, payload)

    def test_altitude_zero_and_unknown_remain_distinct(self):
        zero = CoordinateDTO.model_validate({"lat": 0.0, "lng": 0.0, "altitude": 0.0})
        unknown = CoordinateDTO.model_validate({"lat": 0.0, "lng": 0.0, "altitude": None})

        self.assertEqual(zero.altitude, 0.0)
        self.assertIsNone(unknown.altitude)

    def test_legacy_alt_key_cannot_be_silently_discarded(self):
        with self.assertRaises(ValidationError):
            CoordinateDTO.model_validate({"lat": 54.5, "lng": -3.0, "altitude": None, "alt": 300.0})

    def test_legacy_gps_boundary_does_not_fabricate_unknown_altitude(self):
        point = GPSPoint.model_validate(
            {"lat": 54.5, "lng": -3.0, "timestamp": "2026-07-10T10:05:00Z"}
        )

        self.assertIsNone(point.altitude)

    def test_hike_preserves_ids_notes_duration_altitude_and_metric_version(self):
        hike = HikeDTO.model_validate(self.contract["examples"]["HikeDTO"])
        point = PointDTO.model_validate(self.contract["examples"]["PointDTO"])

        self.assertEqual(hike.id, "hike_01J2C63JSZYWP1KPY7SH1EH84J")
        self.assertEqual(hike.client_hike_id, "a38f63c0-ad18-42b9-81d4-88d947a313b1")
        self.assertEqual(hike.notes, "Cloud cleared above the ridge.")
        self.assertEqual(hike.metrics.elapsed_time_s, 10920)
        self.assertEqual(hike.metrics.version.distance_algorithm, "haversine-v1")
        self.assertEqual(point.altitude, 410.0)


if __name__ == "__main__":
    unittest.main()
