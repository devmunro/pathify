import unittest
from datetime import datetime, timezone

from pydantic import ValidationError

from schemas.auth import GoogleLoginSchema
from schemas.editor_hike import EditorHikeCreate
from schemas.hike import HikeCreate
from schemas.v1.domain import CoordinateDTO
from schemas.user import UserUpdate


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
