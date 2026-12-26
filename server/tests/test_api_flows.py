import asyncio
import sys
import types
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch

from bson import ObjectId
import pydantic.networks as pydantic_networks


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

from routes.auth import dev_login  # noqa: E402
from routes.editor import create_editor_hike  # noqa: E402
from routes.hikes import create_hike, get_activity_feed  # noqa: E402
from routes.user import get_faved_hikes, get_me, toggle_fave_hike  # noqa: E402
from schemas.editor_hike import EditorHikeCreate  # noqa: E402
from schemas.hike import HikeCreate  # noqa: E402
import routes.auth as auth_module  # noqa: E402
import routes.editor as editor_module  # noqa: E402
import routes.hikes as hikes_module  # noqa: E402
import routes.user as user_module  # noqa: E402
import utils.jwt_utils as jwt_utils_module  # noqa: E402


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
            doc.setdefault(key, []).extend(value.get("$each", []))
        return SimpleNamespace(matched_count=1, modified_count=1)

    async def delete_one(self, query):
        for doc_id, doc in list(self.docs.items()):
            if self._matches(doc, query):
                del self.docs[doc_id]
                return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)

    def find(self, query=None, projection=None):
        query = query or {}
        if "$or" in query:
            docs = [doc for doc in self.docs.values() if doc.get("user_id") == query["user_id"]
                    and not doc.get("deleted_at") and (not doc.get("client_hike_id") or doc.get("end_time") or doc.get("path"))]
            return FakeCursor(docs)
        docs = [doc for doc in self.docs.values() if self._matches(doc, query)]
        return FakeCursor(docs)

    def aggregate(self, pipeline):
        docs = list(self.docs.values())
        match_stage = pipeline[0].get("$match", {})
        docs = [doc for doc in docs if self._matches(doc, match_stage)]
        if not docs:
            return FakeCursor([])
        summary = {
            "_id": None,
            "total_distance": sum(doc.get("distance_km", 0.0) for doc in docs),
            "total_elevation": sum(doc.get("elevation_gain_m", 0.0) for doc in docs),
            "hike_count": len(docs),
        }
        return FakeCursor([summary])


class FakeDB:
    def __init__(self):
        self.users = FakeCollection()
        self.hikes = FakeCollection()
        self.user_routes = FakeCollection()
        self.editor_routes = FakeCollection()


class ApiFlowTests(unittest.TestCase):
    def setUp(self):
        self.fake_db = FakeDB()
        auth_module.db = self.fake_db
        editor_module.db = self.fake_db
        hikes_module.db = self.fake_db
        user_module.db = self.fake_db
        jwt_utils_module.db = self.fake_db

    def run_async(self, coro):
        return asyncio.run(coro)

    def test_dev_editor_flow(self):
        with patch.object(auth_module, "ensure_dev_auth_enabled", return_value=None):
            login = self.run_async(dev_login({"email": "tester@pathify.com"}))

        user = login["user"]
        current_user = {"user_id": user.id, "email": user.email}

        profile = self.run_async(get_me(current_user))
        self.assertEqual(profile.role, "editor")

        editor_hike = self.run_async(
            create_editor_hike(
                EditorHikeCreate(
                    title="Editor Launch Route",
                    description="A curated route for testing.",
                    difficulty=3,
                    terrain_tags=["ridge"],
                    estimated_duration_minutes=120,
                    distance_km=8.4,
                    elevation_gain_m=310.0,
                    path=[
                        {
                            "lat": 51.5,
                            "lng": -0.12,
                            "altitude": 50.0,
                            "timestamp": "2026-04-02T09:00:00Z",
                        }
                    ],
                ),
                {
                    "id": user.id,
                    "_id": ObjectId(user.id),
                    "email": user.email,
                    "role": "editor",
                },
            )
        )

        self.run_async(toggle_fave_hike(editor_hike.id, current_user))
        faves = self.run_async(get_faved_hikes(current_user))
        self.assertEqual(len(faves), 1)
        self.assertEqual(faves[0].title, "Editor Launch Route")

    def test_google_user_hike_flow(self):
        user_id = ObjectId()
        self.fake_db.users.docs[str(user_id)] = {
            "_id": user_id,
            "email": "walker@example.com",
            "name": "Walker",
            "role": "user",
            "provider": "google",
            "units": "metric",
            "faved_hike_ids": [],
            "created_at": datetime(2026, 4, 2, 8, 0, tzinfo=timezone.utc),
            "last_login": datetime(2026, 4, 2, 9, 0, tzinfo=timezone.utc),
        }
        current_user = {"user_id": str(user_id), "email": "walker@example.com"}

        created = self.run_async(
            create_hike(
                HikeCreate(
                    client_hike_id="4a494439-47c2-43c9-82ce-61dba5999b36",
                    title="Morning Circuit",
                    start_time=datetime(2026, 4, 2, 9, 0, tzinfo=timezone.utc),
                    path=[
                        {
                            "lat": 51.5,
                            "lng": -0.12,
                            "altitude": 20.0,
                            "timestamp": "2026-04-02T09:00:00Z",
                        },
                        {
                            "lat": 51.501,
                            "lng": -0.121,
                            "altitude": 40.0,
                            "timestamp": "2026-04-02T09:08:00Z",
                        },
                    ],
                    terrain_tags=["forest"],
                ),
                current_user,
            )
        )
        activity = self.run_async(get_activity_feed(current_user))
        self.assertEqual(activity.total_hikes, 1)
        self.assertEqual(activity.items[0].title, "Morning Circuit")


if __name__ == "__main__":
    unittest.main()
