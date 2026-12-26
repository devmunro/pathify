import unittest
from datetime import datetime, timezone

from pydantic import ValidationError

from schemas.auth import GoogleLoginSchema
from schemas.editor_hike import EditorHikeCreate
from schemas.hike import HikeCreate, HikeFinalize, HikeUpdate, LiveSessionOut, LiveSessionUpdate
from schemas.point_batch import HikeSyncState, PointBatchReceipt
from schemas.planned_route import UserPlannedRouteCreate
from schemas.v1.domain import CoordinateDTO, HikeDTO, MetricDTO, MetricVersionDTO, PointDTO, RouteDTO, UserDTO
from schemas.user import UserCreate, UserUpdate


class RequestValidationTests(unittest.TestCase):
    def test_hike_rejects_unknown_fields_and_out_of_range_coordinates(self):
        payload = {
            "client_hike_id": "b39ca3a8-29b8-4fcf-836a-eba8e4b213e0",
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
                client_hike_id="b39ca3a8-29b8-4fcf-836a-eba8e4b213e0",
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

    def test_completion_requires_a_versioned_finalization_command(self):
        with self.assertRaises(ValidationError):
            HikeCreate(
                client_hike_id="b39ca3a8-29b8-4fcf-836a-eba8e4b213e0",
                title="Morning loop",
                start_time=datetime.now(timezone.utc),
                is_completed=True,
            )

        hike = HikeCreate(
            client_hike_id="b39ca3a8-29b8-4fcf-836a-eba8e4b213e0",
            title="Morning loop",
            description="Windy at the summit",
            start_time=datetime.now(timezone.utc),
            path=[{"lat": 51, "lng": 0, "altitude": 12, "timestamp": datetime.now(timezone.utc)}],
            difficulty=3,
        )
        finalization = HikeFinalize(
            finalization_id="86bf938d-399d-4ea0-a574-c5a8077b5595",
            finalization_version=1,
            expected_hike_version=1,
            end_time=datetime.now(timezone.utc),
            final_sequence=12,
            distance_km=4.2,
            duration_minutes=72,
            elevation_gain_m=280,
        )

        self.assertEqual(hike.description, "Windy at the summit")
        self.assertEqual(hike.difficulty, 3)
        self.assertFalse(hike.is_completed)
        self.assertEqual(finalization.duration_minutes, 72)
        self.assertEqual(finalization.elevation_gain_m, 280)

    def test_hike_command_ids_and_timestamps_are_strict(self):
        with self.assertRaises(ValidationError):
            HikeCreate(
                client_hike_id="not-a-uuid",
                title="Route",
                start_time=datetime.now(timezone.utc),
            )
        with self.assertRaises(ValidationError):
            HikeCreate(
                client_hike_id="b39ca3a8-29b8-4fcf-836a-eba8e4b213e0",
                title="Route",
                start_time=datetime.now(),
            )
        with self.assertRaises(ValidationError):
            HikeFinalize(
                finalization_id="not-a-uuid",
                finalization_version=2,
                expected_hike_version=0,
                end_time=datetime.now(),
            )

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

    def test_live_session_update_and_output_enforce_the_compact_snapshot_boundary(self):
        point = {
            "lat": 51.5,
            "lng": -0.12,
            "altitude": 25.0,
            "timestamp": datetime.now(timezone.utc),
        }
        valid = LiveSessionUpdate(path=[point, point])
        self.assertEqual(len(valid.path), 2)

        with self.assertRaises(ValidationError):
            LiveSessionUpdate(path=[point, point, point])
        with self.assertRaises(ValidationError):
            LiveSessionUpdate.model_validate({"planned_route": [point]})
        with self.assertRaises(ValidationError):
            LiveSessionOut(
                title="Bounded share",
                start_time=datetime.now(timezone.utc),
                distance_km=1,
                elevation_gain_m=2,
                path=[point, point, point],
                planned_route=[],
                terrain_tags=[],
                is_live=True,
            )

    def test_planned_route_identity_tuple_is_strict_and_timestamps_are_optional(self):
        body = {
            "title": "Walking route",
            "description": "Provider geometry without observation timestamps.",
            "difficulty": 2,
            "estimated_duration_minutes": 45,
            "distance_km": 3.4,
            "elevation_gain_m": 110,
            "path": [{"lat": 51.5, "lng": -0.12, "altitude": 25}],
        }
        legacy = UserPlannedRouteCreate.model_validate(body)
        durable = UserPlannedRouteCreate.model_validate(
            {
                **body,
                "client_route_id": "f706cbb8-c8f4-4f4b-9170-2a837584fb5b",
                "route_version": 1,
                "geometry_source": "mapbox_directions",
                "routing_profile": "walking",
            }
        )

        self.assertIsNone(legacy.path[0].timestamp)
        self.assertEqual(durable.route_version, 1)
        for invalid in (
            {**body, "client_route_id": "not-a-uuid"},
            {
                **body,
                "client_route_id": "f706cbb8-c8f4-4f4b-9170-2a837584fb5b",
                "route_version": 1,
            },
            {**body, "route_version": 1},
            {**body, "unexpected": True},
        ):
            with self.subTest(invalid=invalid), self.assertRaises(ValidationError):
                UserPlannedRouteCreate.model_validate(invalid)

    def test_sync_state_requires_consistent_counts_and_bounded_receipts(self):
        receipt = PointBatchReceipt(
            batch_id="ed6e8b7d-ea98-4fe9-9480-fbc73ea5904f",
            device_session_id="3ab763ef-9e4b-4e39-899f-63dd813a1037",
            first_sequence=0,
            last_sequence=1,
            point_count=2,
            accepted_count=1,
            rejected_count=1,
            checksum="0" * 64,
        )
        valid = HikeSyncState(
            client_hike_id="b39ca3a8-29b8-4fcf-836a-eba8e4b213e0",
            hike_version=1,
            lifecycle="recording",
            latest_sequence=1,
            next_sequence=2,
            final_sequence=None,
            batch_count=1,
            point_count=2,
            accepted_count=1,
            rejected_count=1,
            receipts=[receipt],
            has_more=False,
            continuation_after_sequence=None,
        )

        self.assertEqual(valid.point_count, 2)
        with self.assertRaises(ValidationError):
            HikeSyncState.model_validate(
                {
                    **valid.model_dump(mode="python"),
                    "accepted_count": 2,
                    "path": [],
                }
            )
        with self.assertRaises(ValidationError):
            PointBatchReceipt.model_validate(
                {
                    **receipt.model_dump(mode="python"),
                    "rejected_count": 0,
                }
            )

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
