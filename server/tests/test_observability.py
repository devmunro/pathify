import io
import logging
import unittest
from urllib.parse import urlparse

from services.observability import REDACTED, SensitiveDataRedactionFilter, configure_logging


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

    def test_redacts_coordinate_arrays_and_capability_paths(self):
        # 1. Coordinate array
        coords_array = [[51.5074, -0.1278], [51.5075, -0.1279]]
        record = logging.LogRecord(
            "pathify.test",
            logging.INFO,
            __file__,
            1,
            "coordinates log: %s",
            (coords_array,),
            None,
        )
        SensitiveDataRedactionFilter().filter(record)
        rendered = record.getMessage()
        self.assertNotIn("51.5074", rendered)
        self.assertIn(REDACTED, rendered)

        # 2. Capability path in relative URI path
        cap_path = "/hike/live/secret-share-id/cheer"
        record_path = logging.LogRecord(
            "pathify.test",
            logging.INFO,
            __file__,
            1,
            "request path: %s",
            (cap_path,),
            None,
        )
        SensitiveDataRedactionFilter().filter(record_path)
        rendered_path = record_path.getMessage()
        self.assertNotIn("secret-share-id", rendered_path)
        self.assertIn("/live/[REDACTED]/cheer", rendered_path)

    def test_redacts_compact_coordinate_and_share_identifier_shapes(self):
        record = logging.LogRecord(
            "pathify.test",
            logging.INFO,
            __file__,
            1,
            "metadata=%s",
            ({"lat": 51.5074, "lng": -0.1278, "shareId": "capability-secret", "endpoint": "/hike/live/capability-secret"},),
            None,
        )

        SensitiveDataRedactionFilter().filter(record)
        rendered = record.getMessage()

        for sensitive_value in ("51.5074", "-0.1278", "capability-secret"):
            self.assertNotIn(sensitive_value, rendered)

    def test_uvicorn_access_logger_is_filtered(self):
        access_logger = logging.getLogger("uvicorn.access")
        previous_handlers, previous_propagate = access_logger.handlers[:], access_logger.propagate
        stream = io.StringIO()
        handler = logging.StreamHandler(stream)
        access_logger.handlers = [handler]
        access_logger.propagate = False
        try:
            configure_logging()
            access_logger.info('%s - "%s %s HTTP/%s" %s', "127.0.0.1", "GET", "/hike/live/capability-secret", "1.1", 200)
        finally:
            access_logger.handlers = previous_handlers
            access_logger.propagate = previous_propagate

        self.assertNotIn("capability-secret", stream.getvalue())
        self.assertIn(REDACTED, stream.getvalue())
