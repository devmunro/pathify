import logging
import unittest
from urllib.parse import urlparse

from services.observability import REDACTED, SensitiveDataRedactionFilter


class SensitiveDataRedactionFilterTests(unittest.TestCase):
    def test_redacts_urls_emails_coordinates_tokens_and_sensitive_fields(self):
        email = "hiker@example.com"
        share_url = "https://pathify.example/live/capability-secret"
        coordinates = "51.5074, -0.1278"
        token = "Bearer access-token-secret"
        record = logging.LogRecord(
            "pathify.test",
            logging.INFO,
            __file__,
            1,
            "event email=%s share=%s location=%s auth=%s metadata=%s",
            (email, urlparse(share_url), coordinates, token, {"email": email, "coordinates": [51.5074, -0.1278]}),
            None,
        )

        SensitiveDataRedactionFilter().filter(record)
        rendered = record.getMessage()

        for sensitive_value in (email, share_url, coordinates, token, "capability-secret", "access-token-secret"):
            self.assertNotIn(sensitive_value, rendered)
        self.assertIn(REDACTED, rendered)

    def test_removes_exception_tracebacks_from_general_logs(self):
        record = logging.LogRecord(
            "pathify.test",
            logging.ERROR,
            __file__,
            1,
            "request failed: %s",
            (RuntimeError("hiker@example.com at 51.5074, -0.1278"),),
            None,
        )
        record.exc_info = (RuntimeError, RuntimeError("hiker@example.com"), None)

        SensitiveDataRedactionFilter().filter(record)

        self.assertIsNone(record.exc_info)
        self.assertNotIn("hiker@example.com", record.getMessage())
