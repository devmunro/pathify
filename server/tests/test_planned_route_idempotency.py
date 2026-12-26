import asyncio
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import UUID

from bson import ObjectId
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pymongo.errors import DuplicateKeyError

from app import app
import routes.hikes as hikes_module
from schemas.planned_route import UserPlannedRouteCreate
from services.hikes_service import serialize_user_planned_route
from services.planned_route_idempotency import create_user_planned_route_idempotently
from utils.jwt_utils import get_current_user_record


CLIENT_ROUTE_ID = "f706cbb8-c8f4-4f4b-9170-2a837584fb5b"


class FakeCursor:
    def __init__(self, documents):
        self.documents = list(documents)

    def sort(self, field_name, direction):
        self.documents.sort(key=lambda document: document.get(field_name), reverse=direction == -1)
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


class FakePlannedRouteCollection:
    def __init__(self):
        self.documents = []
        self.lock = asyncio.Lock()
        self.fail_after_insert_once = False

    @staticmethod
    def _matches(document, query):
        for field_name, expected in query.items():
            if isinstance(expected, dict) and "$exists" in expected:
                if (field_name in document) != expected["$exists"]:
                    return False
                continue
            if document.get(field_name) != expected:
                return False
        return True

    async def find_one(self, query):
        await asyncio.sleep(0)
        return next((document for document in self.documents if self._matches(document, query)), None)

    async def count_documents(self, query):
        await asyncio.sleep(0)
        return sum(1 for document in self.documents if self._matches(document, query))

    def find(self, query):
        return FakeCursor(document for document in self.documents if self._matches(document, query))

    async def insert_one(self, document):
        await asyncio.sleep(0)
        async with self.lock:
            for existing in self.documents:
                same_owner = existing.get("user_id") == document.get("user_id")
                same_identity = (
                    same_owner
                    and document.get("client_route_id") is not None
                    and existing.get("client_route_id") == document.get("client_route_id")
                )
                same_slot = (
                    same_owner
                    and "quota_slot" in document
                    and existing.get("quota_slot") == document.get("quota_slot")
                )
                if same_identity or same_slot:
                    raise DuplicateKeyError("duplicate planned route identity or quota slot")
            inserted_id = ObjectId()
            stored = {**document, "_id": inserted_id}
            self.documents.append(stored)
            if self.fail_after_insert_once:
                self.fail_after_insert_once = False
                raise RuntimeError("simulated lost response after commit")
            return SimpleNamespace(inserted_id=inserted_id)

    async def delete_one(self, query):
        for index, document in enumerate(self.documents):
            if self._matches(document, query):
                self.documents.pop(index)
                return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)


def route_body(client_route_id=CLIENT_ROUTE_ID, **overrides):
    body = {
        "client_route_id": client_route_id,
        "route_version": 1,
        "geometry_source": "mapbox_directions",
        "routing_profile": "walking",
        "title": "Provider walking route",
        "description": "A typed local-first planned route.",
        "difficulty": 2,
        "terrain_tags": ["forest"],
        "estimated_duration_minutes": 45,
        "distance_km": 3.4,
        "elevation_gain_m": 110.0,
        "path": [
            {"lat": 51.5, "lng": -0.12, "altitude": 25.0},
            {"lat": 51.501, "lng": -0.121, "altitude": 30.0},
        ],
        "start_location": {"type": "Point", "coordinates": [-0.12, 51.5]},
    }
    body.update(overrides)
    return body


class PlannedRouteIdempotencyTests(unittest.TestCase):
    def setUp(self):
        self.collection = FakePlannedRouteCollection()
        self.owner = {"user_id": str(ObjectId()), "email": "owner@example.com"}
        self.other_owner = {"user_id": str(ObjectId()), "email": "other@example.com"}

    def run_async(self, coroutine):
        return asyncio.run(coroutine)

    def test_same_identity_replays_after_lost_response_and_changed_body_conflicts(self):
        route = UserPlannedRouteCreate.model_validate(route_body())
        self.collection.fail_after_insert_once = True
        with self.assertRaisesRegex(RuntimeError, "lost response"):
            self.run_async(create_user_planned_route_idempotently(self.collection, route, self.owner))

        replay = self.run_async(create_user_planned_route_idempotently(self.collection, route, self.owner))
        same_for_other_owner = self.run_async(
            create_user_planned_route_idempotently(self.collection, route, self.other_owner)
        )
        with self.assertRaises(HTTPException) as conflict:
            self.run_async(
                create_user_planned_route_idempotently(
                    self.collection,
                    route.model_copy(update={"title": "Changed immutable title"}),
                    self.owner,
                )
            )

        self.assertEqual(len(self.collection.documents), 2)
        self.assertEqual(replay["_id"], self.collection.documents[0]["_id"])
        self.assertNotEqual(replay["_id"], same_for_other_owner["_id"])
        self.assertEqual(conflict.exception.status_code, 409)

    def test_concurrent_different_ids_respect_capacity_reserved_by_legacy_rows(self):
        owner_id = ObjectId(self.owner["user_id"])
        for index in range(3):
            self.collection.documents.append(
                {
                    "_id": ObjectId(),
                    "user_id": owner_id,
                    "title": f"Legacy {index}",
                    "client_route_id": None,
                }
            )

        async def create_all():
            requests = [
                create_user_planned_route_idempotently(
                    self.collection,
                    UserPlannedRouteCreate.model_validate(
                        route_body(client_route_id=str(UUID(int=index + 1)), title=f"Route {index}")
                    ),
                    self.owner,
                )
                for index in range(12)
            ]
            return await asyncio.gather(*requests, return_exceptions=True)

        results = self.run_async(create_all())
        successes = [result for result in results if isinstance(result, dict)]
        capacity_errors = [
            result for result in results if isinstance(result, HTTPException) and result.status_code == 400
        ]

        self.assertEqual(len(successes), 7)
        self.assertEqual(len(capacity_errors), 5)
        self.assertEqual(len(self.collection.documents), 10)
        self.assertEqual({document["quota_slot"] for document in successes}, set(range(7)))

    def test_replay_is_checked_before_a_full_quota(self):
        routes = []
        for index in range(10):
            route = UserPlannedRouteCreate.model_validate(
                route_body(client_route_id=str(UUID(int=index + 1)), title=f"Route {index}")
            )
            routes.append(
                self.run_async(create_user_planned_route_idempotently(self.collection, route, self.owner))
            )

        replay = self.run_async(
            create_user_planned_route_idempotently(
                self.collection,
                UserPlannedRouteCreate.model_validate(
                    route_body(client_route_id=str(UUID(int=1)), title="Route 0")
                ),
                self.owner,
            )
        )
        self.assertEqual(replay["_id"], routes[0]["_id"])
        self.assertEqual(len(self.collection.documents), 10)

        with self.assertRaises(HTTPException) as changed:
            self.run_async(
                create_user_planned_route_idempotently(
                    self.collection,
                    UserPlannedRouteCreate.model_validate(
                        route_body(client_route_id=str(UUID(int=1)), title="Changed route")
                    ),
                    self.owner,
                )
            )
        self.assertEqual(changed.exception.status_code, 409)

    def test_semantically_equal_timestamp_offsets_share_the_same_fingerprint(self):
        first_body = route_body(
            path=[
                {
                    "lat": 51.5,
                    "lng": -0.12,
                    "timestamp": "2026-08-17T10:00:00+01:00",
                }
            ]
        )
        retry_body = route_body(
            path=[
                {
                    "lat": 51.5,
                    "lng": -0.12,
                    "timestamp": "2026-08-17T09:00:00Z",
                }
            ]
        )

        first = self.run_async(
            create_user_planned_route_idempotently(
                self.collection,
                UserPlannedRouteCreate.model_validate(first_body),
                self.owner,
            )
        )
        retry = self.run_async(
            create_user_planned_route_idempotently(
                self.collection,
                UserPlannedRouteCreate.model_validate(retry_body),
                self.owner,
            )
        )

        self.assertEqual(retry["_id"], first["_id"])
        self.assertEqual(len(self.collection.documents), 1)

    def test_legacy_naive_mongo_timestamps_are_normalized_on_output(self):
        naive = datetime(2026, 8, 17, 9, 0)
        output = serialize_user_planned_route(
            {
                "_id": ObjectId(),
                "title": "Legacy route",
                "description": "Legacy timestamp remains readable.",
                "difficulty": 2,
                "terrain_tags": [],
                "estimated_duration_minutes": 45,
                "distance_km": 3.4,
                "elevation_gain_m": 110,
                "path": [{"lat": 51.5, "lng": -0.12, "timestamp": naive}],
                "created_at": naive,
            }
        )

        self.assertEqual(output.created_at.tzinfo, timezone.utc)
        self.assertEqual(output.path[0].timestamp.tzinfo, timezone.utc)
        self.assertIsNone(output.client_route_id)


class PlannedRouteHttpTests(unittest.TestCase):
    def setUp(self):
        self.collection = FakePlannedRouteCollection()
        self.owner = {"user_id": str(ObjectId()), "email": "owner@example.com"}
        self.current_user = self.owner
        hikes_module.db = SimpleNamespace(user_routes=self.collection)

        async def override_user():
            return self.current_user

        app.dependency_overrides[get_current_user_record] = override_user
        self.client = TestClient(app)

    def tearDown(self):
        app.dependency_overrides.pop(get_current_user_record, None)
        self.client.close()

    def test_http_replay_conflict_validation_and_uuid_delete_are_owner_hidden(self):
        body = route_body()
        first = self.client.post("/hike/user-planned", json=body)
        replay = self.client.post("/hike/user-planned", json=body)
        changed = self.client.post("/hike/user-planned", json={**body, "distance_km": 3.5})
        partial_tuple = self.client.post(
            "/hike/user-planned",
            json={key: value for key, value in body.items() if key != "routing_profile"},
        )

        self.current_user = {"user_id": str(ObjectId()), "email": "other@example.com"}
        hidden = self.client.delete(f"/hike/user-planned/{CLIENT_ROUTE_ID}")
        self.current_user = self.owner
        deleted = self.client.delete(f"/hike/user-planned/{CLIENT_ROUTE_ID}")
        retry_ack = self.client.delete(f"/hike/user-planned/{CLIENT_ROUTE_ID}")

        self.assertEqual(first.status_code, 200)
        self.assertEqual(replay.status_code, 200)
        self.assertEqual(replay.json(), first.json())
        self.assertEqual(changed.status_code, 409)
        self.assertEqual(partial_tuple.status_code, 422)
        self.assertEqual(hidden.status_code, 404)
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(retry_ack.status_code, 404)

    def test_legacy_post_read_and_object_id_delete_remain_compatible(self):
        legacy_body = {
            key: value
            for key, value in route_body().items()
            if key
            not in {
                "client_route_id",
                "route_version",
                "geometry_source",
                "routing_profile",
            }
        }
        legacy_body["path"][0]["timestamp"] = "2026-08-17T09:00:00Z"

        created = self.client.post("/hike/user-planned", json=legacy_body)
        listed = self.client.get("/hike/user-planned")
        legacy_id = created.json()["id"]

        self.current_user = {"user_id": str(ObjectId()), "email": "other@example.com"}
        hidden_list = self.client.get("/hike/user-planned")
        hidden_delete = self.client.delete(f"/hike/user-planned/{legacy_id}")
        self.current_user = self.owner
        deleted = self.client.delete(f"/hike/user-planned/{legacy_id}")

        self.assertEqual(created.status_code, 200)
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(len(listed.json()), 1)
        self.assertIsNone(listed.json()[0]["client_route_id"])
        self.assertIsNone(listed.json()[0]["route_version"])
        self.assertEqual(listed.json()[0]["path"][0]["timestamp"], "2026-08-17T09:00:00Z")
        self.assertNotIn("user_id", listed.json()[0])
        self.assertEqual(hidden_list.json(), [])
        self.assertEqual(hidden_delete.status_code, 404)
        self.assertEqual(deleted.status_code, 200)


if __name__ == "__main__":
    unittest.main()
