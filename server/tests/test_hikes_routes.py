import asyncio
import sys
import types
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

from bson import ObjectId
import pydantic.networks as pydantic_networks
from fastapi import HTTPException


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

from routes.hikes import (  # noqa: E402
    cheer_live_session,
    create_hike,
    create_user_planned_hike,
    delete_user_planned_hike,
    get_activity_feed,
    get_hike,
    get_live_session,
    start_live_session,
    stop_live_session,
    update_hike,
    update_live_session,
)
import routes.hikes as hikes_module  # noqa: E402
from schemas.editor_hike import EditorHikeCreate  # noqa: E402
from schemas.hike import HikeCreate, HikeUpdate, LiveSessionStart, LiveSessionUpdate  # noqa: E402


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
            if isinstance(value, dict) and "$in" in value:
                if doc.get(key) not in value["$in"]:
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

    def find(self, query):
        docs = [doc for doc in self.docs.values() if self._matches(doc, query)]
        return FakeCursor(docs)


class FakeDB:
    def __init__(self):
        self.hikes = FakeCollection()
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
        return EditorHikeCreate(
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

    def test_create_completed_hike_preserves_finish_fields(self):
        hike = HikeCreate(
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
            distance_km=4.2,
            duration_minutes=72,
            elevation_gain_m=280,
            difficulty=3,
            is_completed=True,
        )

        created = self.run_async(create_hike(hike, self.user))

        self.assertEqual(created.description, "Windy at the summit")
        self.assertEqual(created.distance_km, 4.2)
        self.assertEqual(created.duration_minutes, 72)
        self.assertEqual(created.elevation_gain_m, 280)
        self.assertEqual(created.difficulty, 3)
        self.assertTrue(created.is_completed)
        self.assertEqual(created.end_time, datetime(2026, 4, 2, 9, 12, tzinfo=timezone.utc))

    def test_get_hike_blocks_non_owner(self):
        created = self.run_async(create_hike(self._sample_hike(), self.user))

        with self.assertRaises(HTTPException) as exc:
            self.run_async(get_hike(created.id, self.other_user))

        self.assertEqual(exc.exception.status_code, 404)

    def test_update_hike_recalculates_metrics(self):
        created = self.run_async(create_hike(self._sample_hike(), self.user))
        update = HikeUpdate(
            path=[
                {
                    "lat": 51.501,
                    "lng": -0.122,
                    "altitude": 55.0,
                    "timestamp": "2026-04-02T08:10:00Z",
                }
            ]
        )

        result = self.run_async(update_hike(created.id, update, self.user))
        fetched = self.run_async(get_hike(created.id, self.user))

        self.assertEqual(result["status"], "updated")
        self.assertGreater(fetched.distance_km, 0.0)
        self.assertGreater(fetched.elevation_gain_m, 0.0)
        self.assertEqual(len(fetched.path), 3)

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
        self.run_async(
            update_live_session(
                share_id,
                LiveSessionUpdate(distance_km=1.5),
                self.user,
            )
        )
        ended_live = self.run_async(get_live_session(share_id))

        self.assertEqual(public_live.title, "Live Trail")
        self.assertEqual(public_live.distance_km, 1.4)
        self.assertEqual(cheer["cheer_count"], 1)
        self.assertEqual(self.fake_db.live_sessions.last_find_one_and_update[1], {"$inc": {"cheer_count": 1}})
        self.assertEqual(stopped["status"], "stopped")
        self.assertFalse(ended_live.is_live)
        self.assertEqual(ended_live.distance_km, 1.5)

    def test_user_planned_delete_requires_owner(self):
        created = self.run_async(create_user_planned_hike(self._sample_planned_hike(), self.user))
        planned_id = created.id

        with self.assertRaises(HTTPException) as exc:
            self.run_async(delete_user_planned_hike(planned_id, self.other_user))

        self.assertEqual(exc.exception.status_code, 404)

        deleted = self.run_async(delete_user_planned_hike(planned_id, self.user))
        self.assertEqual(deleted["status"], "success")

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
