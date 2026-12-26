import asyncio
import sys
import types
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace

from bson import ObjectId
import pydantic.networks as pydantic_networks
from fastapi import HTTPException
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

from routes.user import get_faved_hikes, get_me, get_user_stats, toggle_fave_hike, update_me  # noqa: E402
import routes.user as user_module  # noqa: E402
from schemas.user import UserUpdate  # noqa: E402
from services.user_service import serialize_user_doc  # noqa: E402


class FakeCursor:
    def __init__(self, docs):
        self.docs = list(docs)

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

        return SimpleNamespace(matched_count=1, modified_count=1)

    def find(self, query):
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
        self.editor_routes = FakeCollection()


class UserRoutesTests(unittest.TestCase):
    def setUp(self):
        self.fake_db = FakeDB()
        user_module.db = self.fake_db
        self.user_id = ObjectId()
        self.current_user = {"user_id": str(self.user_id), "email": "owner@example.com"}
        self.user_doc = {
            "_id": self.user_id,
            "email": "owner@example.com",
            "name": "Owner",
            "profile_picture": None,
            "bio": "Trail lover",
            "location": "Peak District",
            "units": "metric",
            "role": "user",
            "provider": "google",
            "faved_hike_ids": [],
            "created_at": datetime(2026, 4, 2, 8, 0, tzinfo=timezone.utc),
            "last_login": datetime(2026, 4, 2, 9, 0, tzinfo=timezone.utc),
        }
        self.fake_db.users.docs[str(self.user_id)] = self.user_doc

    def run_async(self, coro):
        return asyncio.run(coro)

    def test_get_me_returns_profile(self):
        user = self.run_async(get_me(self.current_user))
        self.assertEqual(user.email, "owner@example.com")
        self.assertEqual(user.role, "user")

    def test_update_me_persists_changes(self):
        updated = self.run_async(update_me(UserUpdate(name="Summit Owner", units="imperial"), self.current_user))
        self.assertEqual(updated.name, "Summit Owner")
        self.assertEqual(updated.units, "imperial")

    def test_unit_preference_is_owner_scoped(self):
        other_id = ObjectId()
        self.fake_db.users.docs[str(other_id)] = {
            **self.user_doc,
            "_id": other_id,
            "email": "other@example.com",
            "units": "metric",
        }

        updated = self.run_async(update_me(UserUpdate(units="imperial"), self.current_user))

        self.assertEqual(updated.units, "imperial")
        self.assertEqual(self.fake_db.users.docs[str(other_id)]["units"], "metric")

    def test_legacy_or_invalid_stored_units_fall_back_to_metric(self):
        legacy_doc = {**self.user_doc, "units": "nautical"}

        self.assertEqual(serialize_user_doc(legacy_doc).units, "metric")

    def test_unit_preference_rejects_unknown_and_null_values(self):
        with self.assertRaises(ValidationError):
            UserUpdate(units="nautical")
        with self.assertRaises(ValidationError):
            UserUpdate(units=None)

    def test_toggle_and_get_faves(self):
        hike_id = ObjectId()
        self.fake_db.editor_routes.docs[str(hike_id)] = {
            "_id": hike_id,
            "title": "Editor Pick",
            "description": "Curated favourite.",
            "difficulty": 3,
            "terrain_tags": ["ridge"],
            "estimated_duration_minutes": 90,
            "distance_km": 4.2,
            "elevation_gain_m": 180.0,
            "path": [
                {
                    "lat": 51.5,
                    "lng": -0.12,
                    "altitude": 30.0,
                    "timestamp": "2026-04-02T08:00:00Z",
                }
            ],
            "created_at": datetime(2026, 4, 2, 8, 0, tzinfo=timezone.utc),
        }

        added = self.run_async(toggle_fave_hike(str(hike_id), self.current_user))
        self.assertEqual(added["action"], "added")

        favourites = self.run_async(get_faved_hikes(self.current_user))
        self.assertEqual(len(favourites), 1)
        self.assertEqual(favourites[0].title, "Editor Pick")

        removed = self.run_async(toggle_fave_hike(str(hike_id), self.current_user))
        self.assertEqual(removed["action"], "removed")

    def test_toggle_fave_requires_existing_user_and_hike(self):
        missing_user = {"user_id": str(ObjectId()), "email": "missing@example.com"}

        with self.assertRaises(HTTPException) as user_exc:
            self.run_async(toggle_fave_hike(str(ObjectId()), missing_user))
        self.assertEqual(user_exc.exception.status_code, 404)
        self.assertEqual(user_exc.exception.detail, "User not found")

        with self.assertRaises(HTTPException) as hike_exc:
            self.run_async(toggle_fave_hike(str(ObjectId()), self.current_user))
        self.assertEqual(hike_exc.exception.status_code, 404)
        self.assertEqual(hike_exc.exception.detail, "Editor hike not found")

    def test_toggle_fave_rejects_invalid_editor_hike_id(self):
        with self.assertRaises(HTTPException) as exc:
            self.run_async(toggle_fave_hike("not-a-valid-id", self.current_user))

        self.assertEqual(exc.exception.status_code, 400)
        self.assertEqual(exc.exception.detail, "Invalid editor hike id")

    def test_user_stats_only_count_owner_hikes(self):
        self.fake_db.hikes.docs[str(ObjectId())] = {
            "_id": ObjectId(),
            "user_id": self.user_id,
            "distance_km": 5.5,
            "elevation_gain_m": 120.0,
        }
        self.fake_db.hikes.docs[str(ObjectId())] = {
            "_id": ObjectId(),
            "user_id": self.user_id,
            "distance_km": 7.0,
            "elevation_gain_m": 200.0,
        }
        self.fake_db.hikes.docs[str(ObjectId())] = {
            "_id": ObjectId(),
            "user_id": ObjectId(),
            "distance_km": 99.0,
            "elevation_gain_m": 999.0,
        }

        stats = self.run_async(get_user_stats(self.current_user))
        self.assertEqual(stats["hike_count"], 2)
        self.assertEqual(stats["total_distance"], 12.5)
        self.assertEqual(stats["total_elevation"], 320.0)


if __name__ == "__main__":
    unittest.main()
