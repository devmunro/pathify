import sys
import types
import unittest
from unittest.mock import patch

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

from services import rate_limit  # noqa: E402
from services import startup_validation  # noqa: E402


class RateLimitTests(unittest.TestCase):
    def setUp(self):
        rate_limit.rate_limiter.clear()

    def test_blocks_after_limit_is_exceeded(self):
        rate_limit.rate_limiter.enforce("auth.google_login", "client-1", 2, 60, now=1.0)
        rate_limit.rate_limiter.enforce("auth.google_login", "client-1", 2, 60, now=2.0)

        with self.assertRaises(HTTPException) as exc:
            rate_limit.rate_limiter.enforce("auth.google_login", "client-1", 2, 60, now=3.0)

        self.assertEqual(exc.exception.status_code, 429)

    def test_allows_requests_after_window_expires(self):
        rate_limit.rate_limiter.enforce("editor.create_hike", "editor-1", 1, 10, now=1.0)
        rate_limit.rate_limiter.enforce("editor.create_hike", "editor-1", 1, 10, now=12.0)

    def test_rejects_invalid_runtime_rate_limit_config(self):
        with (
            patch.object(startup_validation, "JWT_SECRET", "secret"),
            patch.object(startup_validation, "GOOGLE_CLIENT_IDS", ["google-client"]),
            patch.object(startup_validation, "IS_PRODUCTION", False),
            patch.object(startup_validation, "DEV_AUTH_ENABLED", True),
            patch.object(startup_validation, "CORS_ALLOWED_ORIGINS", []),
            patch.object(startup_validation, "API_DOCS_ENABLED", True),
            patch.object(startup_validation, "ALLOWED_HOSTS", ["*"]),
            patch.object(startup_validation, "AUTH_RATE_LIMIT_ATTEMPTS", 0),
            patch.object(startup_validation, "AUTH_RATE_LIMIT_WINDOW_SECONDS", 60),
            patch.object(startup_validation, "EDITOR_WRITE_RATE_LIMIT_ATTEMPTS", 1),
            patch.object(startup_validation, "EDITOR_WRITE_RATE_LIMIT_WINDOW_SECONDS", 60),
        ):
            with self.assertRaises(RuntimeError) as exc:
                startup_validation.validate_runtime_config()

        self.assertIn("rate limit", str(exc.exception).lower())
