import asyncio
import sys
import types
import unittest
from types import SimpleNamespace
from unittest.mock import patch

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

from routes.auth import google_login  # noqa: E402
import routes.auth as auth_module  # noqa: E402
from routes.editor import create_editor_hike  # noqa: E402
import routes.editor as editor_module  # noqa: E402
from schemas.auth import GoogleLoginSchema  # noqa: E402
from schemas.editor_hike import EditorHikeCreate  # noqa: E402
from utils.jwt_utils import get_current_user, require_editor_user  # noqa: E402
import utils.jwt_utils as jwt_utils_module  # noqa: E402
from services.rate_limit import resolve_request_identity  # noqa: E402
import services.rate_limit as rate_limit_module  # noqa: E402


class FakeUsersCollection:
    def __init__(self):
        self.docs = {}

    async def find_one(self, query):
        if "_id" in query:
            return self.docs.get(str(query["_id"]))

        for doc in self.docs.values():
            if all(doc.get(key) == value for key, value in query.items()):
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


class FakeEditorRoutesCollection:
    def __init__(self):
        self.docs = {}

    async def insert_one(self, doc):
        inserted_id = ObjectId()
        stored = {**doc, "_id": inserted_id}
        self.docs[str(inserted_id)] = stored
        return SimpleNamespace(inserted_id=inserted_id)


class FakeDB:
    def __init__(self):
        self.users = FakeUsersCollection()
        self.editor_routes = FakeEditorRoutesCollection()


class AuthAndAuthorizationTests(unittest.TestCase):
    def setUp(self):
        self.fake_db = FakeDB()
        auth_module.db = self.fake_db
        editor_module.db = self.fake_db
        jwt_utils_module.db = self.fake_db

    def run_async(self, coro):
        return asyncio.run(coro)

    def test_auth_success(self):
        verified_payload = {
            "email": "walker@example.com",
            "name": "Trail Walker",
            "sub": "google-user-1",
            "picture": "https://example.com/avatar.png",
            "aud": "android-client-id",
            "email_verified": True,
        }

        with patch.object(auth_module, "verify_google_id_token", return_value=verified_payload):
            result = self.run_async(google_login(GoogleLoginSchema(id_token="valid-google-token")))

        self.assertIn("access_token", result)
        self.assertEqual(result["user"].email, "walker@example.com")
        self.assertEqual(result["user"].role, "user")
        with patch.object(auth_module, "verify_google_id_token", return_value={
            **verified_payload, "sub": "different-google-account"
        }):
            with self.assertRaises(HTTPException) as mismatch:
                self.run_async(google_login(GoogleLoginSchema(id_token="different-token")))
            self.assertEqual(mismatch.exception.status_code, 403)

    def test_auth_failure(self):
        with patch.object(auth_module, "verify_google_id_token", side_effect=ValueError("bad token")):
            with self.assertRaises(HTTPException) as exc:
                self.run_async(google_login(GoogleLoginSchema(id_token="bad-google-token")))

        self.assertEqual(exc.exception.status_code, 400)
        self.assertEqual(exc.exception.detail, "Invalid Google token")

    def test_auth_failure_for_unverified_google_email(self):
        with patch.object(auth_module, "verify_google_id_token", side_effect=ValueError("email not verified")):
            with self.assertRaises(HTTPException) as exc:
                self.run_async(google_login(GoogleLoginSchema(id_token="unverified-google-token")))

        self.assertEqual(exc.exception.status_code, 400)
        self.assertEqual(exc.exception.detail, "Invalid Google token")

    def test_auth_errors_do_not_leak_internal_details(self):
        verified_payload = {
            "email": "walker@example.com",
            "name": "Trail Walker",
            "sub": "google-user-1",
            "picture": "https://example.com/avatar.png",
            "aud": "android-client-id",
            "email_verified": True,
        }

        with (
            patch.object(auth_module, "verify_google_id_token", return_value=verified_payload),
            patch.object(auth_module, "build_user_response", side_effect=RuntimeError("db blew up")),
        ):
            with self.assertRaises(HTTPException) as exc:
                self.run_async(google_login(GoogleLoginSchema(id_token="valid-google-token")))

        self.assertEqual(exc.exception.status_code, 500)
        self.assertEqual(exc.exception.detail, "Internal server error")

    def test_protected_route_requires_auth(self):
        with self.assertRaises(HTTPException) as exc:
            self.run_async(get_current_user(None))

        self.assertEqual(exc.exception.status_code, 401)
        self.assertEqual(exc.exception.detail, "Missing authorization header")

    def test_editor_route_authorization(self):
        with self.assertRaises(HTTPException) as unauth_exc:
            self.run_async(get_current_user(None))
        self.assertEqual(unauth_exc.exception.status_code, 401)

        with self.assertRaises(HTTPException) as role_exc:
            self.run_async(
                require_editor_user(
                    {
                        "_id": ObjectId(),
                        "id": str(ObjectId()),
                        "email": "hiker@example.com",
                        "role": "user",
                    }
                )
            )
        self.assertEqual(role_exc.exception.status_code, 403)

        hike = EditorHikeCreate(
            title="Curated Ridge Trail",
            description="A scenic editor-only route.",
            difficulty=3,
            terrain_tags=["ridge"],
            estimated_duration_minutes=90,
            distance_km=6.2,
            elevation_gain_m=320.0,
            path=[
                {
                    "lat": 51.5,
                    "lng": -0.12,
                    "altitude": 100.0,
                    "timestamp": "2026-04-02T10:00:00Z",
                }
            ],
        )
        editor_user = self.run_async(
            require_editor_user(
                {
                    "_id": ObjectId(),
                    "id": str(ObjectId()),
                    "email": "tester@pathify.com",
                    "role": "editor",
                }
            )
        )
        created = self.run_async(create_editor_hike(hike, editor_user))

        self.assertEqual(created.title, "Curated Ridge Trail")
        self.assertEqual(len(self.fake_db.editor_routes.docs), 1)

    def test_request_identity_ignores_forwarded_header_by_default(self):
        request = SimpleNamespace(
            headers={"x-forwarded-for": "198.51.100.1"},
            client=SimpleNamespace(host="10.0.0.5"),
        )
        with patch.object(rate_limit_module, "TRUST_PROXY_HEADERS", False):
            self.assertEqual(resolve_request_identity(request, "fallback"), "10.0.0.5")

    def test_request_identity_uses_forwarded_header_when_enabled(self):
        request = SimpleNamespace(
            headers={"x-forwarded-for": "198.51.100.1, 10.0.0.5"},
            client=SimpleNamespace(host="10.0.0.5"),
        )
        with patch.object(rate_limit_module, "TRUST_PROXY_HEADERS", True):
            self.assertEqual(resolve_request_identity(request, "fallback"), "198.51.100.1")


if __name__ == "__main__":
    unittest.main()
