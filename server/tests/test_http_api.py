import importlib.util
import sys
import types
import unittest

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

HTTPX_AVAILABLE = importlib.util.find_spec("httpx") is not None

if HTTPX_AVAILABLE:
    from fastapi.testclient import TestClient

    from app import app


@unittest.skipUnless(HTTPX_AVAILABLE, "httpx is not installed in the local server environment")
class HttpApiTests(unittest.TestCase):
    def test_public_viewer_serves_private_shell_and_script(self):
        client = TestClient(app)
        response = client.get("/live/ba7b1f66-72eb-4104-8ff7-377509c58c1f")
        self.assertEqual(response.status_code, 200)
        self.assertIn("no-store", response.headers["cache-control"])
        self.assertEqual(response.headers["referrer-policy"], "no-referrer")
        self.assertIn("noindex", response.headers["x-robots-tag"])
        self.assertIn('src="/viewer.js"', response.text)
        self.assertEqual(client.get("/viewer.js").status_code, 200)

    def test_healthz_returns_ok(self):
        client = TestClient(app)
        response = client.get("/healthz")
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["status"], "ok")
        self.assertIn("version", payload)

    def test_personal_nearby_route_is_deleted_but_curated_route_remains(self):
        client = TestClient(app)
        response = client.get("/hike/nearby", params={"lat": 0, "lng": 0})
        self.assertEqual(response.status_code, 404)

        response = client.get("/editor/nearby", params={"lat": 91, "lng": 0})
        self.assertEqual(response.status_code, 422)

    def test_legacy_hike_share_routes_are_deleted(self):
        client = TestClient(app)

        enable_response = client.post("/hike/hikes/68da8ca9de8c84d77af2e156/share")
        lookup_response = client.get("/hike/share/legacy-share")

        paths = app.openapi()["paths"]

        self.assertEqual(enable_response.status_code, 404)
        self.assertEqual(lookup_response.status_code, 404)
        self.assertNotIn("/hike/hikes/{hike_id}/share", paths)
        self.assertNotIn("/hike/share/{share_id}", paths)
