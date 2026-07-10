import sys
import types
import unittest
from unittest.mock import patch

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

from services import startup_validation  # noqa: E402


class StartupValidationTests(unittest.TestCase):
    def test_accepts_safe_configuration(self):
        with (
            patch.object(startup_validation, "JWT_SECRET", "secret"),
            patch.object(startup_validation, "MONGODB_URI", "mongodb://example"),
            patch.object(startup_validation, "GOOGLE_CLIENT_IDS", ["google-client"]),
            patch.object(startup_validation, "IS_PRODUCTION", False),
            patch.object(startup_validation, "DEV_AUTH_ENABLED", True),
            patch.object(startup_validation, "CORS_ALLOWED_ORIGINS", []),
            patch.object(startup_validation, "API_DOCS_ENABLED", True),
            patch.object(startup_validation, "ALLOWED_HOSTS", ["*"]),
            patch.object(startup_validation, "PUBLIC_SHARE_BASE_URL", ""),
        ):
            startup_validation.validate_runtime_config()

    def test_rejects_production_with_dev_auth(self):
        with (
            patch.object(startup_validation, "JWT_SECRET", "secret"),
            patch.object(startup_validation, "MONGODB_URI", "mongodb://example"),
            patch.object(startup_validation, "GOOGLE_CLIENT_IDS", ["google-client"]),
            patch.object(startup_validation, "IS_PRODUCTION", True),
            patch.object(startup_validation, "DEV_AUTH_ENABLED", True),
            patch.object(startup_validation, "CORS_ALLOWED_ORIGINS", ["https://pathify.app"]),
            patch.object(startup_validation, "API_DOCS_ENABLED", False),
            patch.object(startup_validation, "ALLOWED_HOSTS", ["api.pathify.app"]),
            patch.object(startup_validation, "PUBLIC_SHARE_BASE_URL", "https://pathify.app"),
        ):
            with self.assertRaises(RuntimeError) as exc:
                startup_validation.validate_runtime_config()
        self.assertIn("DEV_AUTH_ENABLED", str(exc.exception))

    def test_rejects_production_without_cors_origins(self):
        with (
            patch.object(startup_validation, "JWT_SECRET", "secret"),
            patch.object(startup_validation, "MONGODB_URI", "mongodb://example"),
            patch.object(startup_validation, "GOOGLE_CLIENT_IDS", ["google-client"]),
            patch.object(startup_validation, "IS_PRODUCTION", True),
            patch.object(startup_validation, "DEV_AUTH_ENABLED", False),
            patch.object(startup_validation, "CORS_ALLOWED_ORIGINS", []),
            patch.object(startup_validation, "API_DOCS_ENABLED", False),
            patch.object(startup_validation, "ALLOWED_HOSTS", ["api.pathify.app"]),
            patch.object(startup_validation, "PUBLIC_SHARE_BASE_URL", "https://pathify.app"),
        ):
            with self.assertRaises(RuntimeError) as exc:
                startup_validation.validate_runtime_config()
        self.assertIn("CORS_ALLOWED_ORIGINS", str(exc.exception))

    def test_rejects_production_with_localhost_cors_origin(self):
        with (
            patch.object(startup_validation, "JWT_SECRET", "secret"),
            patch.object(startup_validation, "MONGODB_URI", "mongodb://example"),
            patch.object(startup_validation, "GOOGLE_CLIENT_IDS", ["google-client"]),
            patch.object(startup_validation, "IS_PRODUCTION", True),
            patch.object(startup_validation, "DEV_AUTH_ENABLED", False),
            patch.object(
                startup_validation,
                "CORS_ALLOWED_ORIGINS",
                ["https://pathify.app", "http://localhost:3000"],
            ),
            patch.object(startup_validation, "API_DOCS_ENABLED", False),
            patch.object(startup_validation, "ALLOWED_HOSTS", ["api.pathify.app"]),
            patch.object(startup_validation, "PUBLIC_SHARE_BASE_URL", "https://pathify.app"),
        ):
            with self.assertRaises(RuntimeError) as exc:
                startup_validation.validate_runtime_config()
        self.assertIn("localhost", str(exc.exception))

    def test_rejects_production_with_docs_enabled(self):
        with (
            patch.object(startup_validation, "JWT_SECRET", "secret"),
            patch.object(startup_validation, "MONGODB_URI", "mongodb://example"),
            patch.object(startup_validation, "GOOGLE_CLIENT_IDS", ["google-client"]),
            patch.object(startup_validation, "IS_PRODUCTION", True),
            patch.object(startup_validation, "DEV_AUTH_ENABLED", False),
            patch.object(startup_validation, "CORS_ALLOWED_ORIGINS", ["https://pathify.app"]),
            patch.object(startup_validation, "API_DOCS_ENABLED", True),
            patch.object(startup_validation, "ALLOWED_HOSTS", ["api.pathify.app"]),
            patch.object(startup_validation, "PUBLIC_SHARE_BASE_URL", "https://pathify.app"),
        ):
            with self.assertRaises(RuntimeError) as exc:
                startup_validation.validate_runtime_config()
        self.assertIn("API_DOCS_ENABLED", str(exc.exception))

    def test_rejects_production_without_allowed_hosts(self):
        with (
            patch.object(startup_validation, "JWT_SECRET", "secret"),
            patch.object(startup_validation, "MONGODB_URI", "mongodb://example"),
            patch.object(startup_validation, "GOOGLE_CLIENT_IDS", ["google-client"]),
            patch.object(startup_validation, "IS_PRODUCTION", True),
            patch.object(startup_validation, "DEV_AUTH_ENABLED", False),
            patch.object(startup_validation, "CORS_ALLOWED_ORIGINS", ["https://pathify.app"]),
            patch.object(startup_validation, "API_DOCS_ENABLED", False),
            patch.object(startup_validation, "ALLOWED_HOSTS", []),
            patch.object(startup_validation, "PUBLIC_SHARE_BASE_URL", "https://pathify.app"),
        ):
            with self.assertRaises(RuntimeError) as exc:
                startup_validation.validate_runtime_config()
        self.assertIn("ALLOWED_HOSTS", str(exc.exception))

    def test_rejects_production_with_wildcard_allowed_hosts(self):
        with (
            patch.object(startup_validation, "JWT_SECRET", "secret"),
            patch.object(startup_validation, "MONGODB_URI", "mongodb://example"),
            patch.object(startup_validation, "GOOGLE_CLIENT_IDS", ["google-client"]),
            patch.object(startup_validation, "IS_PRODUCTION", True),
            patch.object(startup_validation, "DEV_AUTH_ENABLED", False),
            patch.object(startup_validation, "CORS_ALLOWED_ORIGINS", ["https://pathify.app"]),
            patch.object(startup_validation, "API_DOCS_ENABLED", False),
            patch.object(startup_validation, "ALLOWED_HOSTS", ["*"]),
            patch.object(startup_validation, "PUBLIC_SHARE_BASE_URL", "https://pathify.app"),
        ):
            with self.assertRaises(RuntimeError) as exc:
                startup_validation.validate_runtime_config()
        self.assertIn("ALLOWED_HOSTS", str(exc.exception))

    def test_rejects_production_without_public_share_base_url(self):
        with (
            patch.object(startup_validation, "JWT_SECRET", "secret"),
            patch.object(startup_validation, "MONGODB_URI", "mongodb://example"),
            patch.object(startup_validation, "GOOGLE_CLIENT_IDS", ["google-client"]),
            patch.object(startup_validation, "IS_PRODUCTION", True),
            patch.object(startup_validation, "DEV_AUTH_ENABLED", False),
            patch.object(startup_validation, "CORS_ALLOWED_ORIGINS", ["https://pathify.app"]),
            patch.object(startup_validation, "API_DOCS_ENABLED", False),
            patch.object(startup_validation, "ALLOWED_HOSTS", ["api.pathify.app"]),
            patch.object(startup_validation, "PUBLIC_SHARE_BASE_URL", ""),
        ):
            with self.assertRaises(RuntimeError) as exc:
                startup_validation.validate_runtime_config()
        self.assertIn("PUBLIC_SHARE_BASE_URL", str(exc.exception))

    def test_rejects_missing_mongodb_uri(self):
        with (
            patch.object(startup_validation, "JWT_SECRET", "secret"),
            patch.object(startup_validation, "MONGODB_URI", ""),
            patch.object(startup_validation, "GOOGLE_CLIENT_IDS", ["google-client"]),
            patch.object(startup_validation, "IS_PRODUCTION", False),
        ):
            with self.assertRaises(RuntimeError) as exc:
                startup_validation.validate_runtime_config()
        self.assertIn("MONGODB_URI", str(exc.exception))


if __name__ == "__main__":
    unittest.main()
