import asyncio
import unittest
from datetime import datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException

from routes import health
from services import rate_limit


class _RateLimitCollection:
    def __init__(self):
        self.update = None

    async def create_index(self, *args, **kwargs):
        return "rate_limits_expires_at"

    async def find_one_and_update(self, query, pipeline, **kwargs):
        self.update = pipeline
        return {"hits": [100.0]}


class Path009RegressionTests(unittest.TestCase):
    def test_mongo_rate_limit_uses_bson_datetime_expiry(self):
        collection = _RateLimitCollection()
        limiter = rate_limit.MongoRateLimiter()
        fake_db = SimpleNamespace(rate_limits=collection)

        with patch.object(rate_limit, "IS_PRODUCTION", True), patch.object(rate_limit, "db", fake_db):
            asyncio.run(limiter.enforce_async("test", "key", 2, 60, now=100.0))

        expiry = collection.update[1]["$set"]["expires_at"]
        self.assertIsInstance(expiry, datetime)
        self.assertTrue(expiry.tzinfo)

    def test_readyz_does_not_expose_internal_errors(self):
        with (
            patch.object(health, "validate_runtime_config", side_effect=RuntimeError("mongodb://secret-host")),
            patch.object(health, "log_route_exception"),
        ):
            with self.assertRaises(HTTPException) as exc:
                asyncio.run(health.readyz())

        self.assertEqual(exc.exception.status_code, 503)
        self.assertEqual(exc.exception.detail, "Service not ready")
