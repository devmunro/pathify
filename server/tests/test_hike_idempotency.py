import unittest
from types import SimpleNamespace

from bson import ObjectId
from fastapi.testclient import TestClient

from app import app
import routes.hikes as hikes_module
from schemas.point_batch import MAX_SEQUENCE
from utils.jwt_utils import get_current_user_record


CLIENT_HIKE_ID = "b39ca3a8-29b8-4fcf-836a-eba8e4b213e0"
FINALIZATION_ID = "86bf938d-399d-4ea0-a574-c5a8077b5595"


class FakeCursor:
    def __init__(self, docs):
        self.docs = list(docs)

    def sort(self, key, direction):
        self.docs.sort(key=lambda doc: doc.get(key), reverse=direction == -1)
        return self

    async def to_list(self, length=None):
        return list(self.docs if length is None else self.docs[:length])


class FakeCollection:
    def __init__(self):
        self.docs = {}

    @staticmethod
    def _matches(doc, query):
        for key, value in query.items():
            if isinstance(value, dict):
                if "$in" in value and doc.get(key) not in value["$in"]:
                    return False
                if "$exists" in value and (key in doc) != value["$exists"]:
                    return False
                continue
            if doc.get(key) != value:
                return False
        return True

    async def find_one(self, query):
        return next((doc for doc in self.docs.values() if self._matches(doc, query)), None)

    def find(self, query):
        return FakeCursor(doc for doc in self.docs.values() if self._matches(doc, query))

    async def insert_one(self, doc):
        inserted_id = ObjectId()
        self.docs[str(inserted_id)] = {**doc, "_id": inserted_id}
        return SimpleNamespace(inserted_id=inserted_id)

    async def find_one_and_update(self, query, update, return_document=None):
        doc = await self.find_one(query)
        if doc is None:
            return None
        doc.update(update.get("$set", {}))
        for key, value in update.get("$inc", {}).items():
            doc[key] = doc.get(key, 0) + value
        return doc


class FakeDB:
    def __init__(self):
        self.hikes = FakeCollection()
        self.hike_point_batches = FakeCollection()


class HikeIdempotencyHttpTests(unittest.TestCase):
    def setUp(self):
        self.fake_db = FakeDB()
        hikes_module.db = self.fake_db
        self.owner = {"user_id": "68da8ca9de8c84d77af2e156", "email": "owner@example.com"}
        self.other_owner = {"user_id": "68da8ca9de8c84d77af2e157", "email": "other@example.com"}
        app.dependency_overrides[get_current_user_record] = lambda: self.owner
        self.client = TestClient(app)

    def tearDown(self):
        app.dependency_overrides.pop(get_current_user_record, None)
        self.client.close()

    @staticmethod
    def create_payload(**overrides):
        # Exact HTTP body produced from recorder_hike_create after the local
        # owner_id envelope field is stripped by the dispatcher.
        payload = {
            "client_hike_id": CLIENT_HIKE_ID,
            "title": "Recorded hike",
            "description": "",
            "start_time": "2026-04-02T08:00:00Z",
            "route_id": None,
            "route_version": None,
        }
        payload.update(overrides)
        return payload

    @staticmethod
    def finalization_payload(**overrides):
        # Exact HTTP body produced from recorder_hike_update after owner_id and
        # client_hike_id are consumed by the dispatcher/URL.
        payload = {
            "finalization_id": FINALIZATION_ID,
            "finalization_version": 1,
            "expected_hike_version": 1,
            "end_time": "2026-04-02T09:00:00Z",
            "final_sequence": None,
        }
        payload.update(overrides)
        return payload

    def test_create_retries_return_same_resource_and_conflicting_data_is_409(self):
        first = self.client.post("/hike/hikes", json=self.create_payload())
        semantic_retry = self.client.post(
            "/hike/hikes",
            json=self.create_payload(start_time="2026-04-02T09:00:00+01:00"),
        )
        conflict = self.client.post(
            "/hike/hikes",
            json=self.create_payload(description="Different immutable notes"),
        )

        self.assertEqual(first.status_code, 200)
        self.assertEqual(semantic_retry.status_code, 200)
        self.assertEqual(semantic_retry.json(), first.json())
        self.assertEqual(conflict.status_code, 409)
        self.assertEqual(len(self.fake_db.hikes.docs), 1)

    def test_same_client_id_is_isolated_per_owner(self):
        first = self.client.post("/hike/hikes", json=self.create_payload())
        app.dependency_overrides[get_current_user_record] = lambda: self.other_owner
        second = self.client.post("/hike/hikes", json=self.create_payload())

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertNotEqual(first.json()["id"], second.json()["id"])
        self.assertEqual(len(self.fake_db.hikes.docs), 2)

    def test_finalise_is_cas_idempotent_and_owner_scoped(self):
        created = self.client.post("/hike/hikes", json=self.create_payload())
        # Motor's default tz_aware=False reads BSON UTC datetimes as naive.
        stored = next(iter(self.fake_db.hikes.docs.values()))
        stored["start_time"] = stored["start_time"].replace(tzinfo=None)
        stale_compare_and_swap = self.client.post(
            f"/hike/hikes/{CLIENT_HIKE_ID}/finalise",
            json=self.finalization_payload(expected_hike_version=2),
        )
        non_null_without_batches = self.client.post(
            f"/hike/hikes/{CLIENT_HIKE_ID}/finalise",
            json=self.finalization_payload(final_sequence=0),
        )
        first = self.client.post(
            f"/hike/hikes/{CLIENT_HIKE_ID}/finalise",
            json=self.finalization_payload(),
        )
        stored["end_time"] = stored["end_time"].replace(tzinfo=None)
        lost_response_retry = self.client.post(
            f"/hike/hikes/{CLIENT_HIKE_ID}/finalise",
            json=self.finalization_payload(),
        )
        changed_same_identity = self.client.post(
            f"/hike/hikes/{CLIENT_HIKE_ID}/finalise",
            json=self.finalization_payload(end_time="2026-04-02T09:01:00Z"),
        )
        different_identity = self.client.post(
            f"/hike/hikes/{CLIENT_HIKE_ID}/finalise",
            json=self.finalization_payload(finalization_id="a63ca78e-2648-473b-88fd-a300db48cf82"),
        )
        app.dependency_overrides[get_current_user_record] = lambda: self.other_owner
        hidden_from_other_owner = self.client.post(
            f"/hike/hikes/{CLIENT_HIKE_ID}/finalise",
            json=self.finalization_payload(),
        )

        self.assertEqual(created.status_code, 200)
        self.assertEqual(stale_compare_and_swap.status_code, 409)
        self.assertEqual(non_null_without_batches.status_code, 409)
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.json()["hike_version"], 2)
        self.assertEqual(first.json()["lifecycle"], "synced")
        self.assertIsNone(first.json()["final_sequence"])
        self.assertEqual(lost_response_retry.json(), first.json())
        self.assertEqual(changed_same_identity.status_code, 409)
        self.assertEqual(different_identity.status_code, 409)
        self.assertEqual(hidden_from_other_owner.status_code, 404)
        self.assertEqual(len(self.fake_db.hikes.docs), 1)

    def test_invalid_or_missing_command_targets_return_422_or_404(self):
        bad_create_id = self.client.post(
            "/hike/hikes",
            json=self.create_payload(client_hike_id="not-a-uuid"),
        )
        naive_start = self.client.post(
            "/hike/hikes",
            json=self.create_payload(start_time="2026-04-02T08:00:00"),
        )
        missing_recorder_placeholder = self.client.post(
            "/hike/hikes",
            json=self.create_payload(title=""),
        )
        bad_path_id = self.client.post(
            "/hike/hikes/not-a-uuid/finalise",
            json=self.finalization_payload(),
        )
        missing = self.client.post(
            "/hike/hikes/4a494439-47c2-43c9-82ce-61dba5999b36/finalise",
            json=self.finalization_payload(),
        )
        leaking_local_envelope = self.client.post(
            "/hike/hikes",
            json=self.create_payload(owner_id=str(self.owner["user_id"])),
        )
        negative_final_sequence = self.client.post(
            f"/hike/hikes/{CLIENT_HIKE_ID}/finalise",
            json=self.finalization_payload(final_sequence=-1),
        )
        impossible_final_sequence = self.client.post(
            f"/hike/hikes/{CLIENT_HIKE_ID}/finalise",
            json=self.finalization_payload(final_sequence=MAX_SEQUENCE + 1),
        )
        leaking_final_envelope = self.client.post(
            f"/hike/hikes/{CLIENT_HIKE_ID}/finalise",
            json=self.finalization_payload(client_hike_id=CLIENT_HIKE_ID),
        )

        self.assertEqual(bad_create_id.status_code, 422)
        self.assertEqual(naive_start.status_code, 422)
        self.assertEqual(missing_recorder_placeholder.status_code, 422)
        self.assertEqual(bad_path_id.status_code, 422)
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(leaking_local_envelope.status_code, 422)
        self.assertEqual(negative_final_sequence.status_code, 422)
        self.assertEqual(impossible_final_sequence.status_code, 422)
        self.assertEqual(leaking_final_envelope.status_code, 422)


if __name__ == "__main__":
    unittest.main()
