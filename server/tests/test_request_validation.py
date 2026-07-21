import unittest
from datetime import datetime, timezone

from pydantic import ValidationError

from schemas.auth import GoogleLoginSchema
from schemas.editor_hike import EditorHikeCreate
from schemas.hike import HikeCreate, HikeUpdate, LiveSessionUpdate
from schemas.v1.domain import CoordinateDTO, HikeDTO, MetricDTO, MetricVersionDTO, PointDTO, RouteDTO, UserDTO
from schemas.user import UserCreate, UserUpdate


class RequestValidationTests(unittest.TestCase):
    def test_hike_rejects_unknown_fields_and_out_of_range_coordinates(self):
        payload = {
            "title": "Morning loop",
            "start_time": datetime.now(timezone.utc),
            "path": [{"lat": 91, "lng": 0, "timestamp": datetime.now(timezone.utc)}],
            "unexpected": True,
        }

        with self.assertRaises(ValidationError) as exc:
            HikeCreate(**payload)

        errors = exc.exception.errors()
        self.assertTrue(any(error["loc"] == ("unexpected",) for error in errors))
        self.assertTrue(any(error["loc"] == ("path", 0, "lat") for error in errors))

    def test_request_models_enforce_string_list_and_numeric_bounds(self):
        with self.assertRaises(ValidationError):
            GoogleLoginSchema(id_token="", extra="field")
        with self.assertRaises(ValidationError):
            UserUpdate(units="nautical")
        with self.assertRaises(ValidationError):
            EditorHikeCreate(
                title="Route",
                description="x",
                difficulty=6,
                estimated_duration_minutes=0,
                distance_km=-1,
                elevation_gain_m=-1,
                path=[],
            )
        with self.assertRaises(ValidationError):
            HikeCreate(
                title="Route",
                start_time=datetime.now(timezone.utc),
                path=[{"lat": 51, "lng": 0, "timestamp": datetime.now(timezone.utc)}],
                terrain_tags=["x" * 65],
            )
        with self.assertRaises(ValidationError):
            EditorHikeCreate(
                title="Route",
                description="x",
                estimated_duration_minutes=60,
                distance_km=1,
                elevation_gain_m=10,
                path=[{"lat": 51, "lng": 0, "timestamp": datetime.now(timezone.utc)}],
                start_location={"type": "Point", "coordinates": [181, 0]},
            )
        with self.assertRaises(ValidationError):
            CoordinateDTO(lat=91, lng=0, altitude=None)

    def test_completed_hike_payload_is_accepted_without_field_loss(self):
        hike = HikeCreate(
            title="Morning loop",
            description="Windy at the summit",
            start_time=datetime.now(timezone.utc),
            path=[{"lat": 51, "lng": 0, "altitude": 12, "timestamp": datetime.now(timezone.utc)}],
            distance_km=4.2,
            duration_minutes=72,
            elevation_gain_m=280,
            difficulty=3,
            is_completed=True,
        )

        self.assertEqual(hike.description, "Windy at the summit")
        self.assertEqual(hike.duration_minutes, 72)
        self.assertEqual(hike.elevation_gain_m, 280)
        self.assertEqual(hike.difficulty, 3)
        self.assertTrue(hike.is_completed)

    def test_every_canonical_dto_rejects_oversized_or_out_of_range_values(self):
        from tests.test_domain_contract_v1 import CONTRACT_PATH, MODEL_TYPES
        import json

        examples = json.loads(CONTRACT_PATH.read_text(encoding="utf-8"))["examples"]
        invalid_payloads = {
            CoordinateDTO: {**examples["CoordinateDTO"], "lat": 91},
            UserDTO: {**examples["UserDTO"], "name": "x" * 121},
            RouteDTO: {**examples["RouteDTO"], "terrain_tags": ["x" * 65]},
            PointDTO: {**examples["PointDTO"], "sequence": -1},
            MetricVersionDTO: {**examples["MetricVersionDTO"], "distance_algorithm": "x" * 65},
            MetricDTO: {**examples["MetricDTO"], "distance_m": -1},
            HikeDTO: {**examples["HikeDTO"], "notes": "x" * 5_001},
        }

        for model_type, payload in invalid_payloads.items():
            with self.subTest(model=model_type.__name__), self.assertRaises(ValidationError):
                model_type.model_validate(payload)

        self.assertEqual(set(MODEL_TYPES), {model.__name__ for model in invalid_payloads})

    def test_user_and_live_session_nested_strings_are_bounded(self):
        from schemas.hike import LiveSessionStart

        with self.assertRaises(ValidationError):
            LiveSessionStart(
                title="Live route",
                start_time=datetime.now(timezone.utc),
                terrain_tags=["x" * 65],
            )
        with self.assertRaises(ValidationError):
            UserCreate(
                email="hiker@example.com",
                name="Hiker",
                faved_hike_ids=["x" * 129],
            )

    def test_removed_share_lifecycle_fields_are_rejected(self):
        for field_name in ("is_live", "share_id"):
            with self.subTest(model="HikeUpdate", field=field_name), self.assertRaises(ValidationError):
                HikeUpdate.model_validate({field_name: True if field_name == "is_live" else "legacy-share"})

        with self.assertRaises(ValidationError):
            LiveSessionUpdate.model_validate({"is_live": True})

    def test_routes_reject_unknown_query_parameters(self):
        from fastapi.testclient import TestClient
        from app import app
        client = TestClient(app)
        response = client.get("/healthz", params={"unexpected_param": "1"})
        self.assertEqual(response.status_code, 422)
        self.assertIn("unexpected_param", response.json()["detail"])

    def test_payload_exceeding_max_bytes_returns_413(self):
        from fastapi.testclient import TestClient
        from app import app
        client = TestClient(app)
        # Create a massive body payload exceeding 1 MiB
        massive_payload = "A" * (1048576 + 1)
        response = client.post("/auth/login/google", content=massive_payload)
        self.assertEqual(response.status_code, 413)
