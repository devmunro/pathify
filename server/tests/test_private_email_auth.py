"""Local HTTP auth contract using an isolated database double; no live credentials."""
import asyncio
import re
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch

from bson import ObjectId
from fastapi.testclient import TestClient
from pymongo.errors import DuplicateKeyError

from app import app
from routes import auth as auth_routes, user as user_routes
from services import password_auth, startup_validation
from services.rate_limit import rate_limiter
from utils import jwt_utils


class Users:
    def __init__(self):
        self.rows = []

    def _matches(self, row, query):
        for key, val in query.items():
            current = row.get(key)
            if isinstance(val, dict):
                if "$ne" in val and current == val["$ne"]:
                    return False
                if "$regex" in val and not re.match(val["$regex"], current or "", flags=re.I):
                    return False
            elif current != val:
                return False
        return True

    async def find_one(self, query):
        row = next((row for row in self.rows if self._matches(row, query)), None)
        return dict(row) if row else None

    async def insert_one(self, row):
        for key in ("email_canonical", "google_id"):
            if key in row and any(existing.get(key) == row[key] for existing in self.rows):
                raise DuplicateKeyError("duplicate")
        inserted_id = ObjectId()
        self.rows.append({**row, "_id": inserted_id})
        return SimpleNamespace(inserted_id=inserted_id)

    async def update_one(self, query, update):
        row = next((row for row in self.rows if self._matches(row, query)), None)
        if row:
            row.update(update["$set"])
        return SimpleNamespace(matched_count=1 if row else 0)


class PrivateAuthTests(unittest.TestCase):
    def setUp(self):
        self.users = Users()
        db = SimpleNamespace(users=self.users)
        self.stack = [
            patch.object(auth_routes, "db", db),
            patch.object(user_routes, "db", db),
            patch.object(jwt_utils, "db", db),
            patch.object(jwt_utils, "JWT_SECRET", "local-tests-are-not-production-key-739231"),
            patch.object(auth_routes, "LOCAL_EMAIL_AUTH_ENABLED", True),
            patch.object(auth_routes, "IS_PRODUCTION", False),
            patch.object(password_auth, "LOCAL_EMAIL_AUTH_ENABLED", True),
            patch.object(password_auth, "IS_PRODUCTION", False),
        ]
        for item in self.stack:
            item.start()
        rate_limiter.clear()
        self.client = TestClient(app)

    def tearDown(self):
        for item in reversed(self.stack):
            item.stop()
        rate_limiter.clear()

    def register(self, email="walker@example.com", password="private-test-password"):
        return self.client.post("/auth/register/email", json={
            "email": email, "password": password, "name": "Trail Walker",
        })

    def login(self, email="walker@example.com", password="private-test-password"):
        return self.client.post("/auth/login/email", json={"email": email, "password": password})

    def google(self, email="walker@example.com", subject="verified-google-sub"):
        with patch.object(auth_routes, "verify_google_id_token", return_value={
            "email": email, "sub": subject, "name": "Walker", "email_verified": True,
        }):
            return self.client.post("/auth/login/google", json={"id_token": "mocked-google-id-token"})

    def test_private_registration_login_profile_roundtrip(self):
        response = self.register("Walker@Example.com")
        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(response.json(), {"status": "registration_complete", "email_verified": False})
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertEqual(len(self.users.rows), 1)
        row = self.users.rows[0]
        self.assertEqual(row["email_canonical"], "walker@example.com")
        self.assertFalse(row["email_verified"])
        self.assertTrue(row["password_hash"].startswith("pbkdf2-sha256$600000$"))
        self.assertNotIn("private-test-password", str(row))
        response = self.login()
        self.assertEqual(response.status_code, 200, response.text)
        payload = response.json()
        self.assertEqual(payload["user"]["role"], "user")
        self.assertFalse(payload["user"]["email_verified"])
        self.assertNotIn("password_hash", payload["user"])
        profile = self.client.get("/users/me", headers={"Authorization": f"Bearer {payload['access_token']}"})
        self.assertEqual(profile.status_code, 200, profile.text)
        self.assertEqual(profile.json()["id"], payload["user"]["id"])
        self.assertFalse(profile.json()["email_verified"])

    def test_duplicate_canonical_address_does_not_replace_credentials(self):
        self.register("Walker@Example.com")
        original = self.users.rows[0]["password_hash"]
        duplicate = self.register("walker@example.com", "another-password")
        self.assertEqual(duplicate.json(), {"status": "registration_complete", "email_verified": False})
        self.assertEqual(len(self.users.rows), 1)
        self.assertEqual(original, self.users.rows[0]["password_hash"])
        self.assertEqual(self.login(password="another-password").status_code, 401)
        self.assertEqual(self.login().status_code, 200)

    def test_unknown_and_wrong_credentials_are_indistinguishable(self):
        self.register()
        wrong = self.login(password="wrong")
        unknown = self.login(email="someone@example.com", password="wrong")
        self.assertEqual(wrong.status_code, 401)
        self.assertEqual(wrong.json()["detail"], unknown.json()["detail"])

    def test_google_cannot_claim_a_local_account_by_email(self):
        self.register()
        response = self.google()
        self.assertEqual(response.status_code, 403, response.text)
        self.assertNotIn("google_id", self.users.rows[0])
        self.assertEqual(self.login().status_code, 200)

    def test_local_registration_does_not_take_over_existing_google(self):
        signed_in = self.google("Walker@Example.com")
        self.assertEqual(signed_in.status_code, 200, signed_in.text)
        self.assertTrue(signed_in.json()["user"]["email_verified"])
        self.assertEqual(self.register().status_code, 201)
        self.assertEqual(self.login().status_code, 401)
        self.assertEqual(len(self.users.rows), 1)
        self.assertNotIn("password_hash", self.users.rows[0])
        self.assertEqual(self.google(subject="other-google-sub").status_code, 403)
        self.assertEqual(self.google().status_code, 200)

    def test_google_nonce_must_match_the_signed_provider_claim(self):
        from hashlib import sha256
        identity = {
            "email": "walker@example.com", "sub": "google-sub", "name": "Walker",
            "email_verified": True, "nonce": sha256(b"valid-nonce").hexdigest(),
        }
        with patch.object(auth_routes, "verify_google_id_token", return_value=identity):
            rejected = self.client.post("/auth/login/google", json={"id_token": "mocked", "nonce": "wrong-nonce"})
            accepted = self.client.post("/auth/login/google", json={"id_token": "mocked", "nonce": "valid-nonce"})
        self.assertEqual(rejected.status_code, 400)
        self.assertEqual(accepted.status_code, 200, accepted.text)

    def test_pending_deletion_not_allowed_for_password_signin(self):
        self.register()
        self.users.rows[0]["deletion_pending"] = True
        response = self.login()
        self.assertEqual(response.status_code, 401)
        self.assertNotIn("access_token", response.json())

    def test_production_and_disabled_preview_fail_closed(self):
        with patch.object(password_auth, "IS_PRODUCTION", True):
            self.assertEqual(self.register().status_code, 503)
            self.assertEqual(self.login().status_code, 503)
        with patch.object(auth_routes, "IS_PRODUCTION", True):
            providers = self.client.get("/auth/providers").json()
            self.assertFalse(providers["email"])
            self.assertFalse(providers["email_verification"])

    def test_rejected_password_is_not_echoed_in_validation_response(self):
        value = "too-short"
        response = self.register(password=value)
        self.assertEqual(response.status_code, 422)
        self.assertNotIn(value, response.text)

    def test_dev_login_cannot_bypass_password_account(self):
        self.register()
        with patch.object(auth_routes, "ensure_dev_auth_enabled", return_value=None):
            response = self.client.post("/auth/login/dev", json={"email": "walker@example.com"})
        self.assertEqual(response.status_code, 403)


class PasswordHelperTests(unittest.TestCase):
    def test_salted_hashes_and_constant_comparison_contract(self):
        first = asyncio.run(password_auth.hash_password("long-test-password"))
        second = asyncio.run(password_auth.hash_password("long-test-password"))
        self.assertNotEqual(first, second)
        self.assertTrue(asyncio.run(password_auth.verify_password("long-test-password", first)))
        self.assertFalse(asyncio.run(password_auth.verify_password("wrong", first)))
        self.assertFalse(asyncio.run(password_auth.verify_password("wrong", None)))
        self.assertFalse(asyncio.run(password_auth.verify_password("wrong", "invalid-hash")))

    def test_production_startup_rejects_unverified_local_email(self):
        with (
            patch.object(startup_validation, "IS_PRODUCTION", True),
            patch.object(startup_validation, "JWT_SECRET", "local-test-secret"),
            patch.object(startup_validation, "MONGODB_URI", "mongodb://example"),
            patch.object(startup_validation, "GOOGLE_CLIENT_IDS", ["test-client"]),
            patch.object(startup_validation, "LOCAL_EMAIL_AUTH_ENABLED", True),
        ):
            with self.assertRaisesRegex(RuntimeError, "private-preview"):
                startup_validation.validate_runtime_config()


if __name__ == "__main__":
    unittest.main()
