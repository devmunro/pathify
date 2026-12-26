import asyncio
import unittest
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import UUID

from bson import ObjectId
from fastapi.testclient import TestClient
from pymongo.errors import DuplicateKeyError

from app import app
import routes.hikes as hikes_module
from schemas.completion import HikeFinalizeV2
from schemas.point_batch import PointBatchCreate
from services.canonical_metrics import calculate_canonical_metrics
from services.completion_publication import publish_completed_hike_v2
from services.point_batch_ingest import calculate_point_batch_checksum
from utils.jwt_utils import get_current_user_record


CLIENT_HIKE_ID = "b39ca3a8-29b8-4fcf-836a-eba8e4b213e0"
FINALIZATION_ID = "86bf938d-399d-4ea0-a574-c5a8077b5595"
DEVICE_SESSION_ID = "3ab763ef-9e4b-4e39-899f-63dd813a1037"
SEGMENT_A = "3a56a109-fca7-4e92-9066-86ad91209e31"
SEGMENT_B = "5eb1ec89-f816-4455-9333-b0bcdd55ee50"
BATCH_ID = "ed6e8b7d-ea98-4fe9-9480-fbc73ea5904f"


class FakeCursor:
    def __init__(self, documents):
        self.documents = list(documents)

    def sort(self, field_name, direction=None):
        if isinstance(field_name, list):
            for field, order in reversed(field_name):
                self.sort(field, order)
            return self
        self.documents.sort(
            key=lambda document: document.get(field_name),
            reverse=direction == -1,
        )
        return self

    def limit(self, count):
        self.documents = self.documents[:count]
        return self

    async def to_list(self, length=None):
        return list(self.documents if length is None else self.documents[:length])

    def __aiter__(self):
        self.index = 0
        return self

    async def __anext__(self):
        if self.index >= len(self.documents):
            raise StopAsyncIteration
        document = self.documents[self.index]
        self.index += 1
        return document


class FakeCollection:
    def __init__(self, kind):
        self.kind = kind
        self.documents = []
        self.lock = asyncio.Lock()
        self.fail_after_insert_once = False
        self.fail_commit_once = False

    @staticmethod
    def _matches(document, query):
        for field_name, expected in query.items():
            if field_name == "$or":
                if not any(FakeCollection._matches(document, branch) for branch in expected):
                    return False
                continue
            actual = document
            for key in field_name.split("."):
                actual = actual.get(key) if isinstance(actual, dict) else None
            if isinstance(expected, dict):
                if "$in" in expected and actual not in expected["$in"]:
                    return False
                if "$exists" in expected and (field_name in document) != expected["$exists"]:
                    return False
                if "$lte" in expected and not actual <= expected["$lte"]:
                    return False
                if "$lt" in expected and not actual < expected["$lt"]:
                    return False
                if "$gte" in expected and not actual >= expected["$gte"]:
                    return False
                if "$gt" in expected and not actual > expected["$gt"]:
                    return False
                continue
            if actual != expected:
                return False
        return True

    def _duplicate(self, document):
        for existing in self.documents:
            same_owner = existing.get("user_id") == document.get("user_id")
            same_hike = existing.get("hike_id") == document.get("hike_id")
            if self.kind == "hikes":
                if same_owner and existing.get("client_hike_id") == document.get("client_hike_id"):
                    return True
            elif self.kind == "batches":
                if (
                    same_hike
                    and existing.get("device_session_id") == document.get("device_session_id")
                    and existing.get("batch_id") == document.get("batch_id")
                ):
                    return True
                if (
                    same_hike
                    and existing.get("first_sequence") == document.get("first_sequence")
                    and existing.get("reservation_active", True)
                    and document.get("reservation_active", True)
                ):
                    return True
            elif self.kind == "finalizations":
                if (
                    same_owner
                    and same_hike
                    and existing.get("finalization_id") == document.get("finalization_id")
                ):
                    return True
                if (
                    same_owner
                    and same_hike
                    and existing.get("status") == "pending"
                    and document.get("status") == "pending"
                ):
                    return True
            elif self.kind == "events":
                if same_owner and same_hike and (
                    existing.get("event_id") == document.get("event_id")
                    or existing.get("event_order") == document.get("event_order")
                ):
                    return True
            elif self.kind == "revisions":
                if same_owner and same_hike and (
                    existing.get("revision_id") == document.get("revision_id")
                    or existing.get("input_fingerprint") == document.get("input_fingerprint")
                ):
                    return True
        return False

    async def replace_one(self, query, replacement):
        from types import SimpleNamespace
        for index, doc in enumerate(self.documents):
            if self._matches(doc, query):
                self.documents[index] = {**replacement, "_id": doc["_id"]}
                return SimpleNamespace(matched_count=1)
        return SimpleNamespace(matched_count=0)

    async def delete_many(self, query):
        self.documents[:] = [doc for doc in self.documents if not self._matches(doc, query)]

    async def find_one(self, query, projection=None):
        await asyncio.sleep(0)
        return next(
            (document for document in self.documents if self._matches(document, query)),
            None,
        )

    def find(self, query, projection=None):
        return FakeCursor(
            document for document in self.documents if self._matches(document, query)
        )

    async def count_documents(self, query):
        return sum(1 for document in self.documents if self._matches(document, query))

    async def insert_one(self, document):
        await asyncio.sleep(0)
        async with self.lock:
            if self._duplicate(document):
                raise DuplicateKeyError(f"duplicate {self.kind}")
            inserted_id = ObjectId()
            self.documents.append({**deepcopy(document), "_id": inserted_id})
            if self.fail_after_insert_once:
                self.fail_after_insert_once = False
                raise RuntimeError(f"simulated {self.kind} process loss after insert")
            return SimpleNamespace(inserted_id=inserted_id)

    async def find_one_and_update(self, query, update, return_document=None):
        await asyncio.sleep(0)
        async with self.lock:
            document = next(
                (item for item in self.documents if self._matches(item, query)),
                None,
            )
            if document is None:
                return None
            if (
                self.fail_commit_once
                and update.get("$set", {}).get("status") == "committed"
            ):
                self.fail_commit_once = False
                raise RuntimeError("simulated final acknowledgement write loss")
            document.update(deepcopy(update.get("$set", {})))
            for field_name in update.get("$unset", {}):
                document.pop(field_name, None)
            for field_name, value in update.get("$inc", {}).items():
                document[field_name] = document.get(field_name, 0) + value
            return document


class FakeDB:
    def __init__(self):
        self.hikes = FakeCollection("hikes")
        self.live_sessions = FakeCollection("live")
        self.hike_point_batches = FakeCollection("batches")
        self.hike_finalizations = FakeCollection("finalizations")
        self.hike_segment_events = FakeCollection("events")
        self.hike_metric_revisions = FakeCollection("revisions")


def point(sequence, *, segment_id, altitude, accepted=True, lat=None, lng=-0.12):
    return {
        "schema_version": 1,
        "id": f"{CLIENT_HIKE_ID}:{DEVICE_SESSION_ID}:{sequence}",
        "hike_id": CLIENT_HIKE_ID,
        "device_session_id": DEVICE_SESSION_ID,
        "sequence": sequence,
        "segment_id": segment_id,
        "lat": (51.5 + sequence * 0.0001) if lat is None else lat,
        "lng": lng,
        "altitude": altitude,
        "observed_at": f"2026-08-17T09:00:{sequence:02d}Z",
        "received_at": f"2026-08-17T09:00:{sequence:02d}Z",
        "horizontal_accuracy_m": 5,
        "vertical_accuracy_m": 5,
        "speed_m_s": 1,
        "heading_degrees": 90,
        "accepted": accepted,
        "rejection_reason": None if accepted else "invalid_coordinate",
        "processing_version": "point-validation-v2",
        "provider_timestamp_raw": None,
        "normalization_error": None,
    }


def batch_body():
    points = [
        point(0, segment_id=SEGMENT_A, altitude=100),
        point(1, segment_id=SEGMENT_A, altitude=104),
        point(2, segment_id=SEGMENT_B, altitude=110),
        point(3, segment_id=SEGMENT_B, altitude=106),
        point(4, segment_id=SEGMENT_B, altitude=500, accepted=False, lat=91),
    ]
    body = {
        "batch_id": BATCH_ID,
        "device_session_id": DEVICE_SESSION_ID,
        "first_sequence": 0,
        "last_sequence": 4,
        "checksum": "0" * 64,
        "points": points,
    }
    model = PointBatchCreate.model_validate(body)
    body["checksum"] = calculate_point_batch_checksum(CLIENT_HIKE_ID, model)
    return body


def publication_body(**overrides):
    body = {
        "finalization_id": FINALIZATION_ID,
        "finalization_version": 2,
        "expected_hike_version": 1,
        "title": "Canonical ridge walk",
        "notes": "Cloud cleared above the ridge.",
        "end_time": "2026-08-17T10:00:00Z",
        "final_sequence": 4,
        "route_id": None,
        "route_version": None,
        "events": [
            {
                "event_id": "event-start",
                "event_order": 0,
                "segment_id": SEGMENT_A,
                "event_type": "recording_started",
                "lifecycle_from": "preparing",
                "lifecycle_to": "recording",
                "occurred_at": "2026-08-17T09:00:00Z",
                "recorded_at": "2026-08-17T09:00:00Z",
            },
            {
                "event_id": "event-pause",
                "event_order": 1,
                "segment_id": SEGMENT_A,
                "event_type": "paused",
                "lifecycle_from": "recording",
                "lifecycle_to": "paused",
                "occurred_at": "2026-08-17T09:10:00Z",
                "recorded_at": "2026-08-17T09:10:01Z",
            },
            {
                "event_id": "event-resume",
                "event_order": 2,
                "segment_id": SEGMENT_B,
                "event_type": "resumed",
                "lifecycle_from": "paused",
                "lifecycle_to": "recording",
                "occurred_at": "2026-08-17T09:20:00Z",
                "recorded_at": "2026-08-17T09:20:00Z",
            },
            {
                "event_id": "event-complete",
                "event_order": 3,
                "segment_id": SEGMENT_B,
                "event_type": "completed",
                "lifecycle_from": "recording",
                "lifecycle_to": "completed_local",
                "occurred_at": "2026-08-17T10:00:00Z",
                "recorded_at": "2026-08-17T10:00:00Z",
            },
        ],
        # Deliberately false but internally valid device evidence. The server
        # must retain this evidence while ignoring it for canonical truth.
        "provisional_metrics": {
            "schema_version": 1,
            "state": "provisional",
            "distance_m": 12_345,
            "elapsed_time_s": 3_600,
            "moving_time_s": 3_600,
            "paused_time_s": 0,
            "elevation_gain_m": 1_000,
            "elevation_loss_m": 1_000,
            "highest_altitude_m": 9_000,
            "lowest_altitude_m": -400,
            "point_count": 4,
            "version": {
                "distance_algorithm": "haversine-segments-v2",
                "elevation_algorithm": "noise-gate-vertical-accuracy-v2",
                "elevation_source": "device",
                "moving_time_algorithm": "segment-events-v1",
                "simplification_algorithm": "none-v1",
                "calculated_at": "2026-08-17T10:00:00Z",
                "point_sequence": 3,
            },
        },
    }
    body.update(overrides)
    return body


class CompletionPublicationHttpTests(unittest.TestCase):
    def setUp(self):
        self.database = FakeDB()
        hikes_module.db = self.database
        self.owner = {"user_id": str(ObjectId()), "email": "owner@example.com"}
        self.other_owner = {"user_id": str(ObjectId()), "email": "other@example.com"}
        self.current_user = self.owner

        async def override_user():
            return self.current_user

        app.dependency_overrides[get_current_user_record] = override_user
        self.client = TestClient(app)
        created = self.client.post(
            "/hike/hikes",
            json={
                "client_hike_id": CLIENT_HIKE_ID,
                "title": "Recorded hike",
                "description": "",
                "start_time": "2026-08-17T09:00:00Z",
                "route_id": None,
                "route_version": None,
            },
        )
        self.assertEqual(created.status_code, 200)
        ingested = self.client.post(
            f"/hike/hikes/{CLIENT_HIKE_ID}/point-batches",
            json=batch_body(),
        )
        self.assertEqual(ingested.status_code, 200)

    def tearDown(self):
        app.dependency_overrides.pop(get_current_user_record, None)
        self.client.close()

    def post_publication(self, body=None):
        return self.client.post(
            f"/hike/hikes/{CLIENT_HIKE_ID}/finalise-v2",
            json=body or publication_body(),
        )

    def test_owner_delete_retries_cleanup_and_blocks_recreation(self):
        from unittest.mock import patch
        endpoint = f"/hike/hikes/{CLIENT_HIKE_ID}"
        self.assertEqual(self.client.delete(endpoint).status_code, 409)
        self.assertEqual(self.post_publication().status_code, 200)
        self.current_user = self.other_owner
        self.assertEqual(self.client.delete(endpoint).status_code, 404)
        self.current_user = self.owner
        hike = self.database.hikes.documents[0]
        self.database.live_sessions.documents.append({"user_id": hike["user_id"], "hike_id": hike["_id"]})
        with patch.object(self.database.hike_point_batches, "delete_many", side_effect=RuntimeError("interrupted")):
            with self.assertRaises(RuntimeError):
                self.client.delete(endpoint)
        self.assertEqual(self.client.get(endpoint).status_code, 404)
        for _ in range(2):
            self.assertEqual(self.client.delete(endpoint).json(), {"deleted": True})
        for collection in (self.database.hike_point_batches, self.database.hike_finalizations,
                           self.database.hike_segment_events, self.database.hike_metric_revisions,
                           self.database.live_sessions):
            self.assertEqual(collection.documents, [])
        self.assertNotIn("metrics", self.database.hikes.documents[0])
        self.assertEqual(self.client.post("/hike/hikes", json={
            "client_hike_id": CLIENT_HIKE_ID, "title": "Recorded hike", "description": "",
            "start_time": "2026-08-17T09:00:00Z", "route_id": None, "route_version": None,
        }).status_code, 409)

    def test_bounded_history_and_owner_only_detail_after_completion(self):
        from unittest.mock import patch
        from core import config
        with patch.object(config, "JWT_SECRET", "test-history-key"):
            self.assertEqual(self.client.get("/hike/hikes").json()["items"], [])
            self.assertEqual(self.post_publication().status_code, 200)
            collection = self.database.hikes
            collection.documents.append({
                **collection.documents[0], "_id": ObjectId(),
                "client_hike_id": "00000000-0000-4000-8000-000000000001",
            })
            page = self.client.get("/hike/hikes?limit=1").json()
            self.assertEqual(len(page["items"]), 1)
            self.assertNotIn("path", page["items"][0])
            self.assertTrue(page["has_more"])
            params = {"cursor": page["next_cursor"]}
            last = self.client.get("/hike/hikes", params=params).json()
            self.assertFalse(last["has_more"])
            self.assertEqual(len(last["items"]), 1)
            self.assertNotEqual(last["items"][0]["client_hike_id"], page["items"][0]["client_hike_id"])
            detail = f"/hike/hikes/{CLIENT_HIKE_ID}"
            self.assertEqual(self.client.get(detail).json()["client_hike_id"], CLIENT_HIKE_ID)
            self.assertEqual(self.client.get("/hike/hikes?limit=101").status_code, 422)
            self.current_user = self.other_owner
            self.assertEqual(self.client.get("/hike/hikes", params=params).status_code, 422)
            self.assertEqual(self.client.get(detail).status_code, 404)

    def test_v2_publishes_canonical_metrics_without_raw_path_and_replays_exactly(self):
        # A bounded legacy compatibility snapshot is discarded at publication.
        self.database.hikes.documents[0]["path"] = [
            {
                "lat": 51.5,
                "lng": -0.12,
                "altitude": 100,
                "timestamp": datetime(2026, 8, 17, 9, 0, tzinfo=timezone.utc),
            }
        ]

        first = self.post_publication()
        replay = self.post_publication()
        changed = self.post_publication(publication_body(notes="Changed immutable notes"))

        self.assertEqual(first.status_code, 200)
        self.assertEqual(replay.json(), first.json())
        self.assertEqual(changed.status_code, 409)
        self.assertNotIn("path", first.json())
        self.assertNotIn("points", first.json())
        metrics = first.json()["metrics"]
        self.assertNotEqual(metrics["distance_m"], 12_345)
        self.assertAlmostEqual(metrics["distance_m"], 22.24, places=1)
        self.assertEqual(metrics["elapsed_time_s"], 3_600)
        self.assertEqual(metrics["moving_time_s"], 3_000)
        self.assertEqual(metrics["paused_time_s"], 600)
        self.assertEqual(metrics["elevation_gain_m"], 4)
        self.assertEqual(metrics["elevation_loss_m"], 4)
        self.assertEqual(metrics["highest_altitude_m"], 110)
        self.assertEqual(metrics["lowest_altitude_m"], 100)
        self.assertEqual(metrics["point_count"], 4)
        self.assertEqual(metrics["version"]["point_sequence"], 3)
        self.assertEqual(self.database.hikes.documents[0]["path"], [])
        self.assertEqual(len(self.database.hike_segment_events.documents), 4)
        self.assertEqual(len(self.database.hike_metric_revisions.documents), 1)
        self.assertEqual(len(self.database.hike_finalizations.documents), 1)
        reservation = self.database.hike_finalizations.documents[0]
        self.assertEqual(reservation["status"], "committed")
        self.assertIn("provisional_metrics", reservation["publication"])
        revision = self.database.hike_metric_revisions.documents[0]
        self.assertEqual(revision["input_high_water_sequence"], 4)
        self.assertEqual(len(revision["input_fingerprint"]), 64)

    def test_reservation_insert_crash_and_naive_mongo_retry_repair(self):
        self.database.hike_finalizations.fail_after_insert_once = True
        interrupted = self.post_publication()
        reservation = self.database.hike_finalizations.documents[0]
        reservation["calculated_at"] = reservation["calculated_at"].replace(tzinfo=None)
        reservation["publication"]["end_time"] = reservation["publication"]["end_time"].replace(tzinfo=None)
        for event in reservation["publication"]["events"]:
            event["occurred_at"] = event["occurred_at"].replace(tzinfo=None)
            event["recorded_at"] = event["recorded_at"].replace(tzinfo=None)
        reservation["publication"]["provisional_metrics"]["version"]["calculated_at"] = (
            reservation["publication"]["provisional_metrics"]["version"]["calculated_at"].replace(tzinfo=None)
        )
        hike = self.database.hikes.documents[0]
        hike["start_time"] = hike["start_time"].replace(tzinfo=None)
        hike["created_at"] = hike["created_at"].replace(tzinfo=None)

        repaired = self.post_publication()
        replay = self.post_publication()

        self.assertEqual(interrupted.status_code, 500)
        self.assertEqual(repaired.status_code, 200)
        self.assertEqual(replay.json(), repaired.json())
        self.assertEqual(len(self.database.hike_finalizations.documents), 1)
        self.assertEqual(len(self.database.hike_metric_revisions.documents), 1)

    def test_partial_event_revision_and_lost_acknowledgement_are_repaired(self):
        self.database.hike_segment_events.fail_after_insert_once = True
        event_cut = self.post_publication()
        self.database.hike_metric_revisions.fail_after_insert_once = True
        revision_cut = self.post_publication()
        self.database.hike_finalizations.fail_commit_once = True
        acknowledgement_cut = self.post_publication()
        repaired = self.post_publication()

        self.assertEqual(event_cut.status_code, 500)
        self.assertEqual(revision_cut.status_code, 500)
        self.assertEqual(acknowledgement_cut.status_code, 500)
        self.assertEqual(repaired.status_code, 200)
        self.assertEqual(len(self.database.hike_segment_events.documents), 4)
        self.assertEqual(len(self.database.hike_metric_revisions.documents), 1)
        self.assertEqual(self.database.hike_finalizations.documents[0]["status"], "committed")

    def test_owner_sequence_and_strict_envelope_fail_closed(self):
        self.current_user = self.other_owner
        hidden = self.post_publication()
        self.current_user = self.owner
        behind = self.post_publication(publication_body(final_sequence=3))
        unordered = publication_body()
        unordered["events"][1]["event_order"] = 2
        invalid_events = self.post_publication(unordered)
        raw_path = self.post_publication(publication_body(path=[]))
        too_long = publication_body(end_time="2026-10-27T09:00:01Z")
        too_long["events"][-1]["occurred_at"] = too_long["end_time"]
        too_long["events"][-1]["recorded_at"] = too_long["end_time"]
        oversized_duration = self.post_publication(too_long)

        self.assertEqual(hidden.status_code, 404)
        self.assertEqual(behind.status_code, 409)
        self.assertEqual(invalid_events.status_code, 422)
        self.assertEqual(raw_path.status_code, 422)
        self.assertEqual(oversized_duration.status_code, 422)

    def test_out_of_bounds_canonical_result_conflicts_before_freezing_hike(self):
        self.database.hike_point_batches.documents.clear()
        hike = self.database.hikes.documents[0]
        hike.update(
            {
                "latest_sequence": None,
                "batch_count": 0,
                "point_count": 0,
                "accepted_count": 0,
                "rejected_count": 0,
            }
        )
        points = [
            point(0, segment_id=SEGMENT_A, altitude=0, lat=0, lng=0),
            point(1, segment_id=SEGMENT_A, altitude=0, lat=0, lng=180),
        ]
        body = {
            "batch_id": "35ebd6f0-34e2-4d0e-ae3a-cdb39938942f",
            "device_session_id": DEVICE_SESSION_ID,
            "first_sequence": 0,
            "last_sequence": 1,
            "checksum": "0" * 64,
            "points": points,
        }
        model = PointBatchCreate.model_validate(body)
        body["checksum"] = calculate_point_batch_checksum(CLIENT_HIKE_ID, model)
        ingested = self.client.post(
            f"/hike/hikes/{CLIENT_HIKE_ID}/point-batches",
            json=body,
        )
        self.assertEqual(ingested.status_code, 200)
        publication = publication_body(final_sequence=1)
        publication["provisional_metrics"]["point_count"] = 2
        publication["provisional_metrics"]["version"]["point_sequence"] = 1

        response = self.post_publication(publication)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(
            response.json()["detail"],
            "Acknowledged hike data cannot produce bounded canonical metrics",
        )
        self.assertEqual(hike["lifecycle"], "recording")
        self.assertNotIn("publication_reservation_id", hike)
        reservation = self.database.hike_finalizations.documents[0]
        self.assertEqual(reservation["status"], "aborted")
        self.assertEqual(reservation["abort_reason"], "canonical_metric_out_of_bounds")

    def test_no_point_publication_requires_and_preserves_null_high_water(self):
        self.database.hike_point_batches.documents.clear()
        hike = self.database.hikes.documents[0]
        hike.update(
            {
                "latest_sequence": None,
                "batch_count": 0,
                "point_count": 0,
                "accepted_count": 0,
                "rejected_count": 0,
            }
        )
        body = publication_body(final_sequence=None)
        body["provisional_metrics"].update(
            {
                "distance_m": 0,
                "elevation_gain_m": 0,
                "elevation_loss_m": 0,
                "highest_altitude_m": None,
                "lowest_altitude_m": None,
                "point_count": 0,
            }
        )
        body["provisional_metrics"]["version"]["point_sequence"] = None

        response = self.post_publication(body)

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.json()["final_sequence"])
        self.assertIsNone(response.json()["latest_sequence"])
        self.assertEqual(response.json()["metrics"]["point_count"], 0)
        self.assertEqual(response.json()["metrics"]["distance_m"], 0)
        self.assertIsNone(response.json()["metrics"]["version"]["point_sequence"])

    def test_concurrent_duplicate_publications_converge_on_one_revision(self):
        publication = HikeFinalizeV2.model_validate(publication_body())

        async def publish_twice():
            calls = [
                publish_completed_hike_v2(
                    self.database.hikes,
                    self.database.hike_point_batches,
                    self.database.hike_finalizations,
                    self.database.hike_segment_events,
                    self.database.hike_metric_revisions,
                    UUID(CLIENT_HIKE_ID),
                    publication,
                    self.owner,
                )
                for _ in range(2)
            ]
            return await asyncio.gather(*calls)

        first, second = asyncio.run(publish_twice())

        self.assertEqual(first.model_dump(mode="json"), second.model_dump(mode="json"))
        self.assertEqual(len(self.database.hike_finalizations.documents), 1)
        self.assertEqual(len(self.database.hike_metric_revisions.documents), 1)
        self.assertEqual(len(self.database.hike_segment_events.documents), 4)

    def test_canonical_elevation_preserves_a_zero_metre_candidate(self):
        calculated_at = datetime(2026, 8, 17, 10, 0, tzinfo=timezone.utc)
        points = [
            {
                "sequence": sequence,
                "segment_id": "sea-level",
                "lat": 0.0,
                "lng": 0.0,
                "altitude": altitude,
                "vertical_accuracy_m": 5.0,
                "accepted": True,
            }
            for sequence, altitude in enumerate((0.0, 2.0, -2.0, 4.0))
        ]
        events = [
            {
                "event_order": 0,
                "event_type": "recording_started",
                "occurred_at": calculated_at,
            },
            {
                "event_order": 1,
                "event_type": "completed",
                "occurred_at": calculated_at,
            },
        ]

        metrics = calculate_canonical_metrics(
            points,
            events,
            end_time=calculated_at,
            calculated_at=calculated_at,
        )

        # Matches the TypeScript v2 accumulator's nullish-coalescing behavior;
        # zero is evidence, not a missing candidate.
        self.assertEqual(metrics["elevation_gain_m"], 4.0)
        self.assertEqual(metrics["elevation_loss_m"], 0.0)
        self.assertEqual(metrics["highest_altitude_m"], 4.0)
        self.assertEqual(metrics["lowest_altitude_m"], -2.0)

    def test_canonical_duration_floors_after_summing_pause_intervals(self):
        started_at = datetime(2026, 8, 17, 10, 0, tzinfo=timezone.utc)
        offsets_and_types = (
            (0, "recording_started"),
            (100, "paused"),
            (700, "resumed"),
            (1_100, "paused"),
            (1_700, "resumed"),
            (2_000, "completed"),
        )
        events = [
            {
                "event_order": order,
                "event_type": event_type,
                "occurred_at": started_at + timedelta(milliseconds=offset_ms),
            }
            for order, (offset_ms, event_type) in enumerate(offsets_and_types)
        ]

        metrics = calculate_canonical_metrics(
            [],
            events,
            end_time=events[-1]["occurred_at"],
            calculated_at=events[-1]["occurred_at"],
        )

        self.assertEqual(metrics["elapsed_time_s"], 2)
        self.assertEqual(metrics["paused_time_s"], 1)
        self.assertEqual(metrics["moving_time_s"], 1)


if __name__ == "__main__":
    unittest.main()
