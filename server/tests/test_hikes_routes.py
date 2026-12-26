import asyncio
import sys
import types
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import UUID

from bson import ObjectId
import pydantic.networks as pydantic_networks
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import ValidationError


def _install_email_validator_stub():
    module = types.ModuleType("email_validator")

    class EmailNotValidError(ValueError):
        pass

    class ValidatedEmail:
        def __init__(self, email: str):
            self.normalized = email
            self.local_part = email.split("@", 1)[0]

    def validate_email(email: str, check_deliverability: bool = False):
        if "@" not in email:
            raise EmailNotValidError("invalid email")
        return ValidatedEmail(email.strip())

    module.EmailNotValidError = EmailNotValidError
    module.validate_email = validate_email
    sys.modules["email_validator"] = module
    pydantic_networks.version = lambda _: "2.0.0"


_install_email_validator_stub()

from app import app  # noqa: E402
from routes.hikes import (  # noqa: E402
    cheer_live_session,
    create_hike,
    create_user_planned_hike,
    delete_user_planned_hike,
    finalize_hike,
    get_activity_feed,
    get_hike,
    get_live_session,
    start_live_session,
    stop_live_session,
    update_hike,
    update_live_session,
)
import routes.hikes as hikes_module  # noqa: E402
from schemas.hike import HikeCreate, HikeFinalize, HikeUpdate, LiveSessionStart, LiveSessionUpdate  # noqa: E402
from schemas.planned_route import UserPlannedRouteCreate  # noqa: E402
from utils.jwt_utils import get_current_user_record  # noqa: E402


class FakeCursor:
    def __init__(self, docs):
        self.docs = list(docs)

    def sort(self, key, direction):
        reverse = direction == -1
        self.docs = sorted(self.docs, key=lambda doc: doc.get(key), reverse=reverse)
        return self

    async def to_list(self, length=None):
        if length is None:
            return list(self.docs)
        return list(self.docs[:length])

    def __aiter__(self):
        self._index = 0
        return self

    async def __anext__(self):
        if self._index >= len(self.docs):
            raise StopAsyncIteration
        item = self.docs[self._index]
        self._index += 1
        return item


class FakeCollection:
    def __init__(self):
        self.docs = {}

    def _matches(self, doc, query):
        for key, value in query.items():
            if isinstance(value, dict):
                if "$in" in value:
                    if doc.get(key) not in value["$in"]:
                        return False
                    continue
                if "$exists" in value:
                    if (key in doc) != value["$exists"]:
                        return False
                    continue
            if doc.get(key) != value:
                return False
        return True

    async def find_one(self, query):
        for doc in self.docs.values():
            if self._matches(doc, query):
                return doc
        return None

    async def insert_one(self, doc):
        inserted_id = ObjectId()
        stored = {**doc, "_id": inserted_id}
        self.docs[str(inserted_id)] = stored
        return SimpleNamespace(inserted_id=inserted_id)

    async def update_one(self, query, update):
        doc = await self.find_one(query)
        if not doc:
            return SimpleNamespace(matched_count=0, modified_count=0)

        for key, value in update.get("$set", {}).items():
            doc[key] = value

        for key, value in update.get("$push", {}).items():
            existing = doc.setdefault(key, [])
            existing.extend(value.get("$each", []))

        return SimpleNamespace(matched_count=1, modified_count=1)

    async def find_one_and_update(self, query, update, return_document=None):
        self.last_find_one_and_update = (query, update, return_document)
        doc = await self.find_one(query)
        if not doc:
            return None
        for key, value in update.get("$set", {}).items():
            doc[key] = value
        for key, value in update.get("$inc", {}).items():
            doc[key] = doc.get(key, 0) + value
        return doc

    async def create_index(self, *args, **kwargs):
        return "ok"

    async def delete_one(self, query):
        for doc_id, doc in list(self.docs.items()):
            if self._matches(doc, query):
                del self.docs[doc_id]
                return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)

    def aggregate(self, pipeline):
        docs = self.find({**pipeline[0]["$match"], **pipeline[1]["$match"]}).docs
        return FakeCursor([{
            "hike_count": len(docs),
            "total_distance": sum(doc.get("distance_km", 0) for doc in docs),
            "total_elevation": sum(doc.get("elevation_gain_m", 0) for doc in docs),
        }])

    def find(self, query, projection=None):
        if "$or" in query:
            docs = [doc for doc in self.docs.values() if doc.get("user_id") == query["user_id"]
                    and not doc.get("deleted_at") and (not doc.get("client_hike_id") or doc.get("end_time") or doc.get("path"))]
            return FakeCursor(docs)
        docs = [doc for doc in self.docs.values() if self._matches(doc, query)]
        return FakeCursor(docs)


class FakeDB:
    def __init__(self):
        self.hikes = FakeCollection()
        self.hike_point_batches = FakeCollection()
        self.user_routes = FakeCollection()
        self.live_sessions = FakeCollection()


class HikeRoutesTests(unittest.TestCase):
    def setUp(self):
        self.fake_db = FakeDB()
        hikes_module.db = self.fake_db
        hikes_module.rate_limiter = SimpleNamespace(enforce_async=AsyncMock(return_value=None))
        self.user = {"user_id": str(ObjectId()), "email": "owner@example.com"}
        self.other_user = {"user_id": str(ObjectId()), "email": "other@example.com"}

    def run_async(self, coro):
        return asyncio.run(coro)

    def _sample_hike(self):
        return HikeCreate(
            client_hike_id="b39ca3a8-29b8-4fcf-836a-eba8e4b213e0",
            title="Morning Loop",
            start_time=datetime(2026, 4, 2, 8, 0, tzinfo=timezone.utc),
            path=[
                {
                    "lat": 51.5,
                    "lng": -0.12,
                    "altitude": 25.0,
                    "timestamp": "2026-04-02T08:00:00Z",
                },
                {
                    "lat": 51.5005,
                    "lng": -0.121,
                    "altitude": 40.0,
                    "timestamp": "2026-04-02T08:05:00Z",
                },
            ],
            terrain_tags=["forest"],
        )

    def _sample_planned_hike(self):
        return UserPlannedRouteCreate(
            title="Planned Route",
            description="A planned route.",
            difficulty=2,
            terrain_tags=["forest"],
            estimated_duration_minutes=45,
            distance_km=3.4,
            elevation_gain_m=110.0,
            path=[
                {
                    "lat": 51.5,
                    "lng": -0.12,
                    "altitude": 25.0,
                    "timestamp": "2026-04-02T08:00:00Z",
                }
            ],
        )

    def _sample_live_session(self):
        return LiveSessionStart(
            title="Live Trail",
            start_time=datetime(2026, 4, 2, 8, 0, tzinfo=timezone.utc),
            planned_route=[
                {
                    "lat": 51.5,
                    "lng": -0.12,
                    "altitude": 25.0,
                    "timestamp": "2026-04-02T08:00:00Z",
                },
                {
                    "lat": 51.5005,
                    "lng": -0.121,
                    "altitude": 40.0,
                    "timestamp": "2026-04-02T08:05:00Z",
                },
            ],
            terrain_tags=["forest"],
        )

    def test_create_and_get_hike_for_owner(self):
        created = self.run_async(create_hike(self._sample_hike(), self.user))
        hike_id = created.id

        fetched = self.run_async(get_hike(hike_id, self.user))
        stored = self.fake_db.hikes.docs[hike_id]

        self.assertEqual(fetched.title, "Morning Loop")
        self.assertEqual(fetched.terrain_tags, ["forest"])
        self.assertNotIn("is_live", stored)
        self.assertNotIn("share_id", stored)
        self.assertNotIn("is_live", fetched.model_dump())
        self.assertNotIn("share_id", fetched.model_dump())

        # Existing BSON can retain legacy keys until PATH-057 migration, but it
        # must not become an application contract or source of truth.
        stored["is_live"] = True
        stored["share_id"] = "legacy-share"
        fetched_legacy = self.run_async(get_hike(hike_id, self.user))
        self.assertNotIn("is_live", fetched_legacy.model_dump())
        self.assertNotIn("share_id", fetched_legacy.model_dump())

    def test_finalise_hike_preserves_finish_fields_and_is_idempotent(self):
        hike = HikeCreate(
            client_hike_id="2c4c0e35-da49-4612-bb38-223c95ef94aa",
            title="Completed loop",
            description="Windy at the summit",
            start_time=datetime(2026, 4, 2, 8, 0, tzinfo=timezone.utc),
            path=[
                {
                    "lat": 51.5,
                    "lng": -0.12,
                    "altitude": 25.0,
                    "timestamp": "2026-04-02T08:00:00Z",
                }
            ],
            difficulty=3,
        )

        created = self.run_async(create_hike(hike, self.user))
        command = HikeFinalize(
            finalization_id="86bf938d-399d-4ea0-a574-c5a8077b5595",
            finalization_version=1,
            expected_hike_version=1,
            end_time=datetime(2026, 4, 2, 9, 12, tzinfo=timezone.utc),
            final_sequence=None,
            distance_km=4.2,
            duration_minutes=72,
            elevation_gain_m=280,
        )
        finalized = self.run_async(finalize_hike(UUID(created.client_hike_id), command, self.user))
        retried = self.run_async(finalize_hike(UUID(created.client_hike_id), command, self.user))

        self.assertEqual(finalized.description, "Windy at the summit")
        self.assertEqual(finalized.distance_km, 4.2)
        self.assertEqual(finalized.duration_minutes, 72)
        self.assertEqual(finalized.elevation_gain_m, 280)
        self.assertEqual(finalized.difficulty, 3)
        self.assertTrue(finalized.is_completed)
        self.assertEqual(finalized.lifecycle, "synced")
        self.assertEqual(finalized.hike_version, 2)
        self.assertEqual(finalized.end_time, datetime(2026, 4, 2, 9, 12, tzinfo=timezone.utc))
        self.assertEqual(retried.model_dump(), finalized.model_dump())

    def test_get_hike_blocks_non_owner(self):
        created = self.run_async(create_hike(self._sample_hike(), self.user))

        with self.assertRaises(HTTPException) as exc:
            self.run_async(get_hike(created.id, self.other_user))

        self.assertEqual(exc.exception.status_code, 404)

    def test_update_hike_cannot_append_recording_points(self):
        created = self.run_async(create_hike(self._sample_hike(), self.user))
        update = HikeUpdate(terrain_tags=["ridge"])

        result = self.run_async(update_hike(created.id, update, self.user))
        fetched = self.run_async(get_hike(created.id, self.user))

        self.assertEqual(result["status"], "updated")
        self.assertEqual(fetched.terrain_tags, ["ridge"])
        self.assertEqual(len(fetched.path), 2)
        with self.assertRaises(ValidationError):
            HikeUpdate.model_validate({"path": [self._sample_hike().path[0].model_dump()]})

    def test_live_session_flow_and_cheers(self):
        live = self.run_async(start_live_session(self._sample_live_session(), self.user))
        share_id = live["share_id"]

        self.run_async(
            update_live_session(
                share_id,
                LiveSessionUpdate(
                    path=[
                        {
                            "lat": 51.5,
                            "lng": -0.12,
                            "altitude": 25.0,
                            "timestamp": "2026-04-02T08:00:00Z",
                        }
                    ],
                    distance_km=1.4,
                    elevation_gain_m=90.0,
                ),
                self.user,
            )
        )
        public_live = self.run_async(get_live_session(share_id))
        cheer = self.run_async(cheer_live_session(share_id, SimpleNamespace(headers={}, client=SimpleNamespace(host="127.0.0.1"))))
        stopped = self.run_async(stop_live_session(share_id, self.user))
        with self.assertRaises(HTTPException) as late:
            self.run_async(update_live_session(share_id, LiveSessionUpdate(distance_km=1.5), self.user))
        self.assertEqual(late.exception.status_code, 404)
        with self.assertRaises(HTTPException) as cheer_after_stop:
            self.run_async(cheer_live_session(share_id, SimpleNamespace(headers={}, client=SimpleNamespace(host="127.0.0.1"))))
        self.assertEqual(cheer_after_stop.exception.status_code, 410)
        summary = self.run_async(get_live_session(share_id))
        self.assertFalse(summary.is_live)
        self.assertEqual(summary.path, [])
        self.assertEqual(summary.planned_route, [])
        self.assertEqual(summary.cheer_count, 1)
        with self.assertRaises(HTTPException) as foreign:
            self.run_async(hikes_module.revoke_live_session(share_id, self.other_user))
        self.assertEqual(foreign.exception.status_code, 404)
        self.run_async(hikes_module.revoke_live_session(share_id, self.user))
        self.run_async(stop_live_session(share_id, self.user))
        with self.assertRaises(HTTPException) as ended:
            self.run_async(get_live_session(share_id))

        self.assertEqual(public_live.title, "Live Trail")
        self.assertEqual(public_live.distance_km, 1.4)
        self.assertEqual(cheer["cheer_count"], 1)
        self.assertEqual(self.fake_db.live_sessions.last_find_one_and_update[1], {"$inc": {"cheer_count": 1}})
        self.assertEqual(stopped["status"], "stopped")
        self.assertEqual(ended.exception.status_code, 410)

    def test_live_view_and_missing_token_responses_forbid_storage_and_indexing(self):
        live = self.run_async(start_live_session(self._sample_live_session(), self.user))
        client = TestClient(app)
        self.addCleanup(client.close)
        for token, expected in [(live["share_id"], 200), ("missing", 404)]:
            with self.assertLogs("app", level="INFO") as logs:
                response = client.get("/hike/live/" + token)
            self.assertEqual(response.status_code, expected)
            self.assertIn("no-store", response.headers["cache-control"])
            self.assertIn("noindex", response.headers["x-robots-tag"])
            self.assertEqual(response.headers["referrer-policy"], "no-referrer")
            self.assertNotIn("/live/" + token, str(logs.output))

    def test_live_updates_replace_the_snapshot_without_mutating_the_planned_route(self):
        live = self.run_async(start_live_session(self._sample_live_session(), self.user))
        share_id = live["share_id"]
        original_plan = list(self.fake_db.live_sessions.docs[next(iter(self.fake_db.live_sessions.docs))]["planned_route"])

        for offset in range(4):
            points = [
                {
                    "lat": 51.5 + (offset + index) / 1_000,
                    "lng": -0.12,
                    "altitude": 25.0,
                    "timestamp": f"2026-04-02T08:00:{offset + index:02d}Z",
                }
                for index in range(2)
            ]
            self.run_async(
                update_live_session(
                    share_id,
                    LiveSessionUpdate(path=points, latest_point=points[-1]),
                    self.user,
                )
            )

        stored = self.fake_db.live_sessions.docs[next(iter(self.fake_db.live_sessions.docs))]
        self.assertEqual(len(stored["path"]), 2)
        self.assertAlmostEqual(stored["path"][0]["lat"], 51.503)
        self.assertEqual(stored["planned_route"], original_plan)

        with self.assertRaises(HTTPException) as exc:
            self.run_async(update_live_session(share_id, LiveSessionUpdate(distance_km=2), self.other_user))
        self.assertEqual(exc.exception.status_code, 404)

    def test_live_patch_route_returns_422_for_oversized_or_planned_route_payloads(self):
        async def override_user():
            return self.user

        app.dependency_overrides[get_current_user_record] = override_user
        client = TestClient(app)
        point = {
            "lat": 51.5,
            "lng": -0.12,
            "altitude": 25.0,
            "timestamp": "2026-04-02T08:00:00Z",
        }
        try:
            oversized = client.patch("/hike/live/legacy-share", json={"path": [point, point, point]})
            planned_route_mutation = client.patch(
                "/hike/live/legacy-share",
                json={"planned_route": [point]},
            )
        finally:
            app.dependency_overrides.pop(get_current_user_record, None)

        self.assertEqual(oversized.status_code, 422)
        self.assertEqual(planned_route_mutation.status_code, 422)

    def test_user_planned_delete_requires_owner(self):
        created = self.run_async(create_user_planned_hike(self._sample_planned_hike(), self.user))
        planned_id = created.id

        with self.assertRaises(HTTPException) as exc:
            self.run_async(delete_user_planned_hike(planned_id, self.other_user))

        self.assertEqual(exc.exception.status_code, 404)

        deleted = self.run_async(delete_user_planned_hike(planned_id, self.user))
        self.assertEqual(deleted["status"], "success")

    def test_lifetime_totals_ignore_feed_limit_and_unfinished_recordings(self):
        from unittest.mock import patch
        from uuid import uuid4
        for _ in range(3):
            hike = self._sample_hike().model_copy(update={"client_hike_id": uuid4()})
            self.run_async(create_hike(hike, self.user))
        docs = list(hikes_module.db.hikes.docs.values())
        docs[0].update(client_hike_id="unfinished", end_time=None, path=[])
        with patch.object(hikes_module, "ACTIVITY_FEED_LIMIT", 1):
            feed = self.run_async(get_activity_feed(self.user))
        self.assertEqual(len(feed.items), 1)
        self.assertEqual(feed.total_hikes, 2)
        self.assertAlmostEqual(feed.total_miles, sum(h["distance_km"] for h in docs[1:]) / 1.609344)

    def test_activity_feed_returns_owner_hikes_only(self):
        self.run_async(create_hike(self._sample_hike(), self.user))
        self.run_async(create_hike(self._sample_hike(), self.other_user))

        activity = self.run_async(get_activity_feed(self.user))

        self.assertEqual(activity.total_hikes, 1)
        self.assertEqual(len(activity.items), 1)
        self.assertEqual(activity.items[0].title, "Morning Loop")
        self.assertIsNone(activity.items[0].difficulty)

    def test_invalid_hike_id_returns_400(self):
        with self.assertRaises(HTTPException) as exc:
            self.run_async(get_hike("not-an-object-id", self.user))

        self.assertEqual(exc.exception.status_code, 400)
        self.assertEqual(exc.exception.detail, "Invalid hike id")

    def test_invalid_planned_hike_id_returns_400(self):
        with self.assertRaises(HTTPException) as exc:
            self.run_async(delete_user_planned_hike("bad-planned-id", self.user))

        self.assertEqual(exc.exception.status_code, 400)
        self.assertEqual(exc.exception.detail, "Invalid planned hike id")


if __name__ == "__main__":
    unittest.main()
