import unittest
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from uuid import UUID

from bson import ObjectId
from fastapi.testclient import TestClient
from pymongo.errors import DuplicateKeyError

from app import app
import routes.hikes as hikes_module
from schemas.point_batch import MAX_SEQUENCE, PointBatchAck, PointBatchCreate
from services.point_batch_ingest import (
    _build_ack,
    _request_fingerprint,
    _serialize_point,
    canonical_point_batch_bytes,
    calculate_point_batch_checksum,
)
from utils.jwt_utils import get_current_user_record


CLIENT_HIKE_ID = "b39ca3a8-29b8-4fcf-836a-eba8e4b213e0"
DEVICE_SESSION_ID = "3ab763ef-9e4b-4e39-899f-63dd813a1037"
SEGMENT_ID = "3a56a109-fca7-4e92-9066-86ad91209e31"
BATCH_ID = "ed6e8b7d-ea98-4fe9-9480-fbc73ea5904f"
CHECKSUM_FIXTURE = Path(__file__).parent / "fixtures" / "point_batch_checksum_v1.canonical.json"
CHECKSUM_GOLDEN_SHA256 = "edb797286860d134d268ff48fd253f6ded49786ef56a5cf7aae7328fbf582e46"


class FakeCursor:
    def __init__(self, docs):
        self.docs = list(docs)

    def sort(self, key, direction):
        self.docs.sort(key=lambda doc: doc.get(key), reverse=direction == -1)
        return self

    async def to_list(self, length=None):
        return list(self.docs if length is None else self.docs[:length])


class FakeCollection:
    def __init__(self, *, enforce_batch_uniqueness=False):
        self.docs = {}
        self.enforce_batch_uniqueness = enforce_batch_uniqueness
        self.fail_commit_once = False
        self.fail_after_insert_once = False
        self.before_find_once = None
        self.before_aggregate_once = None

    @staticmethod
    def _matches(doc, query):
        for key, value in query.items():
            if isinstance(value, dict):
                if "$in" in value and doc.get(key) not in value["$in"]:
                    return False
                if "$exists" in value and (key in doc) != value["$exists"]:
                    return False
                if "$lte" in value and not doc.get(key) <= value["$lte"]:
                    return False
                if "$lt" in value and not doc.get(key) < value["$lt"]:
                    return False
                if "$gte" in value and not doc.get(key) >= value["$gte"]:
                    return False
                if "$gt" in value and not doc.get(key) > value["$gt"]:
                    return False
                continue
            if doc.get(key) != value:
                return False
        return True

    async def find_one(self, query):
        return next((doc for doc in self.docs.values() if self._matches(doc, query)), None)

    def find(self, query):
        if self.before_find_once is not None:
            callback = self.before_find_once
            self.before_find_once = None
            callback()
        return FakeCursor(doc for doc in self.docs.values() if self._matches(doc, query))

    def aggregate(self, pipeline):
        if self.before_aggregate_once is not None:
            callback = self.before_aggregate_once
            self.before_aggregate_once = None
            callback()
        docs = list(self.docs.values())
        docs = [doc for doc in docs if self._matches(doc, pipeline[0]["$match"])]
        if not docs:
            return FakeCursor([])
        return FakeCursor(
            [
                {
                    "_id": None,
                    "batch_count": len(docs),
                    "point_count": sum(doc["point_count"] for doc in docs),
                    "accepted_count": sum(doc["accepted_count"] for doc in docs),
                    "rejected_count": sum(
                        doc["point_count"] - doc["accepted_count"] for doc in docs
                    ),
                }
            ]
        )

    async def insert_one(self, doc):
        if self.enforce_batch_uniqueness:
            for existing in self.docs.values():
                same_identity = (
                    existing.get("hike_id") == doc.get("hike_id")
                    and existing.get("device_session_id") == doc.get("device_session_id")
                    and existing.get("batch_id") == doc.get("batch_id")
                )
                same_first_sequence = (
                    existing.get("hike_id") == doc.get("hike_id")
                    and existing.get("first_sequence") == doc.get("first_sequence")
                    and existing.get("reservation_active", True)
                    and doc.get("reservation_active", True)
                )
                if same_identity or same_first_sequence:
                    raise DuplicateKeyError("duplicate point batch")
        inserted_id = ObjectId()
        self.docs[str(inserted_id)] = {**deepcopy(doc), "_id": inserted_id}
        if self.fail_after_insert_once:
            self.fail_after_insert_once = False
            raise RuntimeError("simulated process loss after reservation insert")
        return SimpleNamespace(inserted_id=inserted_id)

    async def find_one_and_update(self, query, update, return_document=None):
        if self.fail_commit_once and query.get("status") == "pending":
            self.fail_commit_once = False
            raise RuntimeError("simulated acknowledgement write loss")
        doc = await self.find_one(query)
        if doc is None:
            return None
        doc.update(deepcopy(update.get("$set", {})))
        for key, value in update.get("$inc", {}).items():
            doc[key] = doc.get(key, 0) + value
        return doc

    async def count_documents(self, query):
        return sum(1 for doc in self.docs.values() if self._matches(doc, query))


class FakeDB:
    def __init__(self):
        self.hikes = FakeCollection()
        self.hike_point_batches = FakeCollection(enforce_batch_uniqueness=True)


class PointBatchIngestHttpTests(unittest.TestCase):
    def setUp(self):
        self.fake_db = FakeDB()
        hikes_module.db = self.fake_db
        self.owner = {"user_id": "68da8ca9de8c84d77af2e156", "email": "owner@example.com"}
        self.other_owner = {"user_id": "68da8ca9de8c84d77af2e157", "email": "other@example.com"}
        app.dependency_overrides[get_current_user_record] = lambda: self.owner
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

    def tearDown(self):
        app.dependency_overrides.pop(get_current_user_record, None)
        self.client.close()

    @staticmethod
    def point(sequence, **overrides):
        point = {
            "schema_version": 1,
            "id": f"{CLIENT_HIKE_ID}:{DEVICE_SESSION_ID}:{sequence}",
            "hike_id": CLIENT_HIKE_ID,
            "device_session_id": DEVICE_SESSION_ID,
            "sequence": sequence,
            "segment_id": SEGMENT_ID,
            "lat": 51.5074 + sequence * 0.0001,
            "lng": -0.1278,
            "altitude": 45.2,
            "observed_at": f"2026-08-17T09:00:{sequence:02d}Z",
            "received_at": f"2026-08-17T09:00:{sequence:02d}Z",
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
        point.update(overrides)
        return point

    @classmethod
    def batch_payload(cls, first=0, count=2, batch_id=BATCH_ID, point_overrides=None):
        points = []
        for sequence in range(first, first + count):
            overrides = (point_overrides or {}).get(sequence, {})
            points.append(cls.point(sequence, **overrides))
        payload = {
            "batch_id": batch_id,
            "device_session_id": DEVICE_SESSION_ID,
            "first_sequence": first,
            "last_sequence": first + count - 1,
            "checksum": "0" * 64,
            "points": points,
        }
        draft = PointBatchCreate.model_validate(payload)
        payload["checksum"] = calculate_point_batch_checksum(UUID(CLIENT_HIKE_ID), draft)
        return payload

    def post_batch(self, payload, hike_id=CLIENT_HIKE_ID):
        return self.client.post(f"/hike/hikes/{hike_id}/point-batches", json=payload)

    def pending_reservation(self, payload):
        batch = PointBatchCreate.model_validate(payload)
        hike = next(iter(self.fake_db.hikes.docs.values()))
        now_utc = datetime.now(timezone.utc)
        return {
            "hike_id": hike["_id"],
            "device_session_id": batch.device_session_id,
            "batch_id": str(batch.batch_id),
            "user_id": hike["user_id"],
            "client_hike_id": CLIENT_HIKE_ID,
            "first_sequence": batch.first_sequence,
            "last_sequence": batch.last_sequence,
            "point_count": len(batch.points),
            "accepted_count": sum(1 for point in batch.points if point.accepted),
            "checksum": batch.checksum,
            "request_fingerprint": _request_fingerprint(UUID(CLIENT_HIKE_ID), batch),
            "points": [_serialize_point(point) for point in batch.points],
            "acknowledgement": _build_ack(batch),
            "status": "pending",
            "reservation_active": True,
            "received_at": now_utc,
            "created_at": now_utc,
        }

    def test_exact_bounded_batch_replay_returns_same_ack_without_growing_hike_path(self):
        payload = self.batch_payload(
            count=3,
            point_overrides={
                1: {
                    "segment_id": f"{DEVICE_SESSION_ID}:gap:1",
                    "lat": 91,
                    "accepted": False,
                    "rejection_reason": "invalid_coordinate",
                },
                2: {
                    "altitude": -999,
                    "horizontal_accuracy_m": -1,
                    "vertical_accuracy_m": -1,
                    "speed_m_s": -1,
                    "heading_degrees": 361,
                    "accepted": False,
                    "rejection_reason": "invalid_sensor_metadata",
                },
            }
        )

        first = self.post_batch(payload)
        lost_response_retry = self.post_batch(payload)

        self.assertEqual(first.status_code, 200)
        self.assertEqual(lost_response_retry.json(), first.json())
        self.assertEqual(first.json()["first_sequence"], 0)
        self.assertEqual(first.json()["last_sequence"], 2)
        self.assertEqual(first.json()["next_sequence"], 3)
        self.assertEqual(first.json()["accepted_count"], 1)
        self.assertEqual(first.json()["rejected_count"], 2)
        self.assertEqual(len(self.fake_db.hike_point_batches.docs), 1)
        hike = next(iter(self.fake_db.hikes.docs.values()))
        self.assertEqual(hike["latest_sequence"], 2)
        self.assertEqual(hike["path"], [])
        stored_batch = next(iter(self.fake_db.hike_point_batches.docs.values()))
        self.assertEqual(stored_batch["points"][1]["segment_id"], f"{DEVICE_SESSION_ID}:gap:1")
        self.assertEqual(stored_batch["points"][1]["lat"], 91.0)
        self.assertEqual(stored_batch["points"][2]["speed_m_s"], -1.0)

    def test_checksum_v1_matches_language_neutral_golden_bytes(self):
        payload = self.batch_payload(
            count=3,
            point_overrides={
                1: {
                    "segment_id": f"{DEVICE_SESSION_ID}:gap:1",
                    "lat": 91,
                    "accepted": False,
                    "rejection_reason": "invalid_coordinate",
                },
                2: {
                    "altitude": -999,
                    "horizontal_accuracy_m": -1,
                    "vertical_accuracy_m": -1,
                    "speed_m_s": -1,
                    "heading_degrees": 361,
                    "accepted": False,
                    "rejection_reason": "invalid_sensor_metadata",
                },
            },
        )
        batch = PointBatchCreate.model_validate(payload)
        canonical_bytes = canonical_point_batch_bytes(UUID(CLIENT_HIKE_ID), batch)

        self.assertEqual(canonical_bytes, CHECKSUM_FIXTURE.read_bytes().rstrip(b"\r\n"))
        self.assertEqual(calculate_point_batch_checksum(UUID(CLIENT_HIKE_ID), batch), CHECKSUM_GOLDEN_SHA256)

    def test_actual_recorder_gap_point_maps_to_the_canonical_batch_contract(self):
        recorder_body = {
            "owner_id": self.owner["user_id"],
            "ownerId": self.owner["user_id"],
            "hikeId": CLIENT_HIKE_ID,
            "deviceSessionId": DEVICE_SESSION_ID,
            "segmentId": f"{DEVICE_SESSION_ID}:gap:0",
            "sequence": 0,
            "latitude": 91,
            "longitude": -0.1278,
            "altitudeM": -999,
            "observedAt": "2026-08-17T09:00:00Z",
            "receivedAt": "2026-08-17T09:00:00Z",
            "horizontalAccuracyM": -1,
            "verticalAccuracyM": -1,
            "speedMps": -1,
            "headingDegrees": 361,
            "accepted": False,
            "rejectionReason": "invalid_sensor_metadata",
            "processingVersion": "point-validation-v2",
            "providerTimestampRaw": "1786957200000",
            "normalizationError": None,
        }
        canonical_point = {
            "schema_version": 1,
            "id": f"{recorder_body['hikeId']}:{recorder_body['deviceSessionId']}:{recorder_body['sequence']}",
            "hike_id": recorder_body["hikeId"],
            "device_session_id": recorder_body["deviceSessionId"],
            "sequence": recorder_body["sequence"],
            "segment_id": recorder_body["segmentId"],
            "lat": recorder_body["latitude"],
            "lng": recorder_body["longitude"],
            "altitude": recorder_body["altitudeM"],
            "observed_at": recorder_body["observedAt"],
            "received_at": recorder_body["receivedAt"],
            "horizontal_accuracy_m": recorder_body["horizontalAccuracyM"],
            "vertical_accuracy_m": recorder_body["verticalAccuracyM"],
            "speed_m_s": recorder_body["speedMps"],
            "heading_degrees": recorder_body["headingDegrees"],
            "accepted": recorder_body["accepted"],
            "rejection_reason": recorder_body["rejectionReason"],
            "processing_version": recorder_body["processingVersion"],
            "provider_timestamp_raw": recorder_body["providerTimestampRaw"],
            "normalization_error": recorder_body["normalizationError"],
        }
        payload = {
            "batch_id": BATCH_ID,
            "device_session_id": DEVICE_SESSION_ID,
            "first_sequence": 0,
            "last_sequence": 0,
            "checksum": "0" * 64,
            "points": [canonical_point],
        }
        draft = PointBatchCreate.model_validate(payload)
        payload["checksum"] = calculate_point_batch_checksum(UUID(CLIENT_HIKE_ID), draft)

        response = self.post_batch(payload)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["accepted_count"], 0)
        self.assertEqual(response.json()["rejected_count"], 1)
        stored = next(iter(self.fake_db.hike_point_batches.docs.values()))
        self.assertEqual(stored["points"][0]["segment_id"], f"{DEVICE_SESSION_ID}:gap:0")
        self.assertEqual(stored["points"][0]["lat"], 91.0)

    def test_identity_sequence_owner_and_terminal_conflicts_are_explicit(self):
        payload = self.batch_payload(count=1)
        first = self.post_batch(payload)
        changed = self.batch_payload(
            count=1,
            point_overrides={0: {"lat": 51.6}},
        )
        changed_same_identity = self.post_batch(changed)
        duplicate_range = self.post_batch(
            self.batch_payload(count=1, batch_id="61c28652-48a2-493a-b635-1cfe55523137")
        )
        gap = self.post_batch(
            self.batch_payload(first=2, count=1, batch_id="65ce5ddb-370e-44f2-a217-3c3b4cc235f1")
        )
        next_batch = self.post_batch(
            self.batch_payload(first=1, count=1, batch_id="51302301-1f8e-4b07-90da-c332e8c644a1")
        )

        app.dependency_overrides[get_current_user_record] = lambda: self.other_owner
        hidden_from_other_owner = self.post_batch(
            self.batch_payload(first=2, count=1, batch_id="866db950-a7b5-488e-aa5f-e76787316ee7")
        )
        app.dependency_overrides[get_current_user_record] = lambda: self.owner
        hike = next(iter(self.fake_db.hikes.docs.values()))
        hike["lifecycle"] = "synced"
        terminal = self.post_batch(
            self.batch_payload(first=2, count=1, batch_id="866db950-a7b5-488e-aa5f-e76787316ee7")
        )

        self.assertEqual(first.status_code, 200)
        self.assertEqual(changed_same_identity.status_code, 409)
        self.assertEqual(duplicate_range.status_code, 409)
        self.assertEqual(gap.status_code, 409)
        self.assertEqual(next_batch.status_code, 200)
        self.assertEqual(hidden_from_other_owner.status_code, 404)
        self.assertEqual(terminal.status_code, 409)
        self.assertEqual(hike["latest_sequence"], 1)

    def test_checksum_and_canonical_point_validation_return_422(self):
        bad_checksum = self.batch_payload(count=1)
        bad_checksum["checksum"] = "f" * 64
        invalid_order = self.batch_payload(count=2)
        invalid_order["points"].reverse()
        invalid_coordinate = self.batch_payload(count=1)
        invalid_coordinate["points"][0]["lat"] = 91
        inconsistent_rejection = self.batch_payload(count=1)
        inconsistent_rejection["points"][0]["accepted"] = False
        wrong_hike = self.batch_payload(count=1)
        wrong_hike_id = "4a494439-47c2-43c9-82ce-61dba5999b36"
        wrong_hike["points"][0]["hike_id"] = wrong_hike_id
        wrong_hike["points"][0]["id"] = f"{wrong_hike_id}:{DEVICE_SESSION_ID}:0"
        draft = PointBatchCreate.model_validate(wrong_hike)
        wrong_hike["checksum"] = calculate_point_batch_checksum(UUID(CLIENT_HIKE_ID), draft)

        self.assertEqual(self.post_batch(bad_checksum).status_code, 422)
        self.assertEqual(self.post_batch(invalid_order).status_code, 422)
        self.assertEqual(self.post_batch(invalid_coordinate).status_code, 422)
        self.assertEqual(self.post_batch(inconsistent_rejection).status_code, 422)
        self.assertEqual(self.post_batch(wrong_hike).status_code, 422)
        self.assertEqual(len(self.fake_db.hike_point_batches.docs), 0)

    def test_batch_count_uuid_and_identifier_bounds_return_422(self):
        oversized = {
            "batch_id": BATCH_ID,
            "device_session_id": DEVICE_SESSION_ID,
            "first_sequence": 0,
            "last_sequence": 200,
            "checksum": "0" * 64,
            "points": [
                self.point(
                    sequence,
                    observed_at="2026-08-17T09:00:00Z",
                    received_at="2026-08-17T09:00:00Z",
                )
                for sequence in range(201)
            ],
        }
        invalid_batch_id = self.batch_payload(count=1)
        invalid_batch_id["batch_id"] = "not-a-uuid"
        untrimmed_device = self.batch_payload(count=1)
        untrimmed_device["device_session_id"] = f" {DEVICE_SESSION_ID}"

        self.assertEqual(self.post_batch(oversized).status_code, 422)
        self.assertEqual(self.post_batch(invalid_batch_id).status_code, 422)
        self.assertEqual(self.post_batch(untrimmed_device).status_code, 422)

    def test_max_component_identity_and_next_sequence_stay_exact_in_javascript(self):
        device_session_id = "d" * 128
        point = self.point(
            MAX_SEQUENCE,
            id=f"{CLIENT_HIKE_ID}:{device_session_id}:{MAX_SEQUENCE}",
            device_session_id=device_session_id,
            lat=51.5,
            lng=-0.12,
            observed_at="2026-08-17T09:00:00Z",
            received_at="2026-08-17T09:00:00Z",
        )
        batch = PointBatchCreate(
            batch_id=BATCH_ID,
            device_session_id=device_session_id,
            first_sequence=MAX_SEQUENCE,
            last_sequence=MAX_SEQUENCE,
            checksum="0" * 64,
            points=[point],
        )
        acknowledgement = PointBatchAck(
            batch_id=batch.batch_id,
            device_session_id=device_session_id,
            first_sequence=MAX_SEQUENCE,
            last_sequence=MAX_SEQUENCE,
            point_count=1,
            accepted_count=1,
            rejected_count=0,
            latest_sequence=MAX_SEQUENCE,
            next_sequence=MAX_SEQUENCE + 1,
            checksum="0" * 64,
        )

        self.assertLessEqual(len(batch.points[0].id), 192)
        self.assertEqual(acknowledgement.next_sequence, 9_007_199_254_740_991)

    def test_retry_repairs_commit_after_hike_cas_succeeds_but_ack_write_is_lost(self):
        payload = self.batch_payload(count=1)
        self.fake_db.hike_point_batches.fail_commit_once = True

        interrupted = self.post_batch(payload)
        retry = self.post_batch(payload)

        self.assertEqual(interrupted.status_code, 500)
        self.assertEqual(retry.status_code, 200)
        self.assertEqual(retry.json()["latest_sequence"], 0)
        self.assertEqual(len(self.fake_db.hike_point_batches.docs), 1)
        batch = next(iter(self.fake_db.hike_point_batches.docs.values()))
        self.assertEqual(batch["status"], "committed")

    def test_sync_state_is_owner_scoped_bounded_and_cumulatively_complete(self):
        first_payload = self.batch_payload(
            count=3,
            point_overrides={
                1: {
                    "lat": 91,
                    "accepted": False,
                    "rejection_reason": "invalid_coordinate",
                },
                2: {
                    "speed_m_s": -1,
                    "accepted": False,
                    "rejection_reason": "invalid_sensor_metadata",
                },
            },
        )
        second_payload = self.batch_payload(
            first=3,
            count=1,
            batch_id="51302301-1f8e-4b07-90da-c332e8c644a1",
        )
        self.assertEqual(self.post_batch(first_payload).status_code, 200)
        self.assertEqual(self.post_batch(second_payload).status_code, 200)

        first_page = self.client.get(
            f"/hike/hikes/{CLIENT_HIKE_ID}/sync-state",
            params={"limit": 1},
        )
        second_page = self.client.get(
            f"/hike/hikes/{CLIENT_HIKE_ID}/sync-state",
            params={"after_sequence": 2, "limit": 1},
        )
        invalid_boundary = self.client.get(
            f"/hike/hikes/{CLIENT_HIKE_ID}/sync-state",
            params={"after_sequence": 1},
        )
        ahead = self.client.get(
            f"/hike/hikes/{CLIENT_HIKE_ID}/sync-state",
            params={"after_sequence": 99},
        )
        invalid_limit = self.client.get(
            f"/hike/hikes/{CLIENT_HIKE_ID}/sync-state",
            params={"limit": 201},
        )
        app.dependency_overrides[get_current_user_record] = lambda: self.other_owner
        hidden = self.client.get(f"/hike/hikes/{CLIENT_HIKE_ID}/sync-state")

        self.assertEqual(first_page.status_code, 200)
        self.assertEqual(first_page.json()["latest_sequence"], 3)
        self.assertEqual(first_page.json()["next_sequence"], 4)
        self.assertEqual(first_page.json()["batch_count"], 2)
        self.assertEqual(first_page.json()["point_count"], 4)
        self.assertEqual(first_page.json()["accepted_count"], 2)
        self.assertEqual(first_page.json()["rejected_count"], 2)
        self.assertTrue(first_page.json()["has_more"])
        self.assertEqual(first_page.json()["continuation_after_sequence"], 2)
        self.assertEqual(len(first_page.json()["receipts"]), 1)
        self.assertNotIn("points", first_page.json()["receipts"][0])
        self.assertNotIn("path", first_page.json())
        self.assertEqual(second_page.status_code, 200)
        self.assertFalse(second_page.json()["has_more"])
        self.assertIsNone(second_page.json()["continuation_after_sequence"])
        self.assertEqual(second_page.json()["receipts"][0]["first_sequence"], 3)
        self.assertEqual(invalid_boundary.status_code, 409)
        self.assertEqual(ahead.status_code, 409)
        self.assertEqual(invalid_limit.status_code, 422)
        self.assertEqual(hidden.status_code, 404)

    def test_finalise_repairs_inserted_reservation_and_requires_exact_sequence(self):
        payload = self.batch_payload(count=1)
        self.fake_db.hike_point_batches.fail_after_insert_once = True
        interrupted = self.post_batch(payload)
        finalized = self.client.post(
            f"/hike/hikes/{CLIENT_HIKE_ID}/finalise",
            json={
                "finalization_id": "86bf938d-399d-4ea0-a574-c5a8077b5595",
                "finalization_version": 1,
                "expected_hike_version": 1,
                "end_time": "2026-08-17T10:00:00Z",
                "final_sequence": 0,
            },
        )
        replay = self.client.post(
            f"/hike/hikes/{CLIENT_HIKE_ID}/finalise",
            json={
                "finalization_id": "86bf938d-399d-4ea0-a574-c5a8077b5595",
                "finalization_version": 1,
                "expected_hike_version": 1,
                "end_time": "2026-08-17T10:00:00Z",
                "final_sequence": 0,
            },
        )

        self.assertEqual(interrupted.status_code, 500)
        self.assertEqual(finalized.status_code, 200)
        self.assertEqual(replay.json(), finalized.json())
        self.assertEqual(finalized.json()["latest_sequence"], 0)
        self.assertEqual(finalized.json()["final_sequence"], 0)
        batch = next(iter(self.fake_db.hike_point_batches.docs.values()))
        self.assertEqual(batch["status"], "committed")

    def test_finalise_rejects_ahead_and_behind_sequence_claims(self):
        self.assertEqual(self.post_batch(self.batch_payload(count=3)).status_code, 200)
        base = {
            "finalization_id": "86bf938d-399d-4ea0-a574-c5a8077b5595",
            "finalization_version": 1,
            "expected_hike_version": 1,
            "end_time": "2026-08-17T10:00:00Z",
        }

        behind = self.client.post(
            f"/hike/hikes/{CLIENT_HIKE_ID}/finalise",
            json={**base, "final_sequence": 1},
        )
        ahead = self.client.post(
            f"/hike/hikes/{CLIENT_HIKE_ID}/finalise",
            json={**base, "final_sequence": 3},
        )
        exact = self.client.post(
            f"/hike/hikes/{CLIENT_HIKE_ID}/finalise",
            json={**base, "final_sequence": 2},
        )

        self.assertEqual(behind.status_code, 409)
        self.assertEqual(ahead.status_code, 409)
        self.assertEqual(exact.status_code, 200)

    def test_gap_ahead_pending_reservation_waits_for_its_missing_predecessor(self):
        self.assertEqual(self.post_batch(self.batch_payload(count=1)).status_code, 200)
        gap_payload = self.batch_payload(
            first=2,
            count=1,
            batch_id="65ce5ddb-370e-44f2-a217-3c3b4cc235f1",
        )
        import asyncio

        asyncio.run(self.fake_db.hike_point_batches.insert_one(self.pending_reservation(gap_payload)))
        before_predecessor = self.client.get(f"/hike/hikes/{CLIENT_HIKE_ID}/sync-state")
        gap_doc = next(
            doc
            for doc in self.fake_db.hike_point_batches.docs.values()
            if doc["batch_id"] == gap_payload["batch_id"]
        )
        status_before_predecessor = gap_doc["status"]
        predecessor = self.post_batch(
            self.batch_payload(
                first=1,
                count=1,
                batch_id="51302301-1f8e-4b07-90da-c332e8c644a1",
            )
        )
        after_predecessor = self.client.get(f"/hike/hikes/{CLIENT_HIKE_ID}/sync-state")

        self.assertEqual(before_predecessor.status_code, 200)
        self.assertEqual(before_predecessor.json()["latest_sequence"], 0)
        self.assertEqual(status_before_predecessor, "pending")
        self.assertEqual(gap_doc["status"], "committed")
        self.assertEqual(predecessor.status_code, 200)
        self.assertEqual(after_predecessor.status_code, 200)
        self.assertEqual(after_predecessor.json()["latest_sequence"], 2)
        self.assertEqual(after_predecessor.json()["point_count"], 3)

    def test_sync_state_excludes_batches_committed_after_its_snapshot(self):
        self.assertEqual(self.post_batch(self.batch_payload(count=1)).status_code, 200)
        later_payload = self.batch_payload(
            first=1,
            count=1,
            batch_id="51302301-1f8e-4b07-90da-c332e8c644a1",
        )
        later_doc = self.pending_reservation(later_payload)
        later_doc["status"] = "committed"
        later_doc["committed_at"] = datetime.now(timezone.utc)

        def commit_after_snapshot():
            hike = next(iter(self.fake_db.hikes.docs.values()))
            hike["latest_sequence"] = 1
            hike["batch_count"] += 1
            hike["point_count"] += 1
            hike["accepted_count"] += 1
            inserted_id = ObjectId()
            self.fake_db.hike_point_batches.docs[str(inserted_id)] = {
                **deepcopy(later_doc),
                "_id": inserted_id,
            }

        self.fake_db.hike_point_batches.before_aggregate_once = commit_after_snapshot
        snapshot = self.client.get(f"/hike/hikes/{CLIENT_HIKE_ID}/sync-state")

        self.assertEqual(snapshot.status_code, 200)
        self.assertEqual(snapshot.json()["latest_sequence"], 0)
        self.assertEqual(snapshot.json()["batch_count"], 1)
        self.assertEqual(len(snapshot.json()["receipts"]), 1)
        hike = next(iter(self.fake_db.hikes.docs.values()))
        self.assertEqual(hike["latest_sequence"], 1)

    def test_terminal_abort_releases_the_sequence_range_for_a_new_identity(self):
        original_payload = self.batch_payload(count=1)
        import asyncio

        asyncio.run(
            self.fake_db.hike_point_batches.insert_one(
                self.pending_reservation(original_payload)
            )
        )
        hike = next(iter(self.fake_db.hikes.docs.values()))
        hike["lifecycle"] = "synced"
        reconciled = self.client.get(f"/hike/hikes/{CLIENT_HIKE_ID}/sync-state")
        aborted = next(iter(self.fake_db.hike_point_batches.docs.values()))

        hike["lifecycle"] = "recording"
        replacement = self.post_batch(
            self.batch_payload(
                count=1,
                batch_id="61c28652-48a2-493a-b635-1cfe55523137",
            )
        )

        self.assertEqual(reconciled.status_code, 200)
        self.assertEqual(aborted["status"], "aborted")
        self.assertFalse(aborted["reservation_active"])
        self.assertEqual(replacement.status_code, 200)
        self.assertEqual(len(self.fake_db.hike_point_batches.docs), 2)

    def test_sync_state_rejects_inconsistent_stored_acknowledgement(self):
        self.assertEqual(self.post_batch(self.batch_payload(count=1)).status_code, 200)
        stored = next(iter(self.fake_db.hike_point_batches.docs.values()))
        stored["acknowledgement"]["accepted_count"] = 0
        stored["acknowledgement"]["rejected_count"] = 1

        response = self.client.get(f"/hike/hikes/{CLIENT_HIKE_ID}/sync-state")

        self.assertEqual(response.status_code, 500)


if __name__ == "__main__":
    unittest.main()
