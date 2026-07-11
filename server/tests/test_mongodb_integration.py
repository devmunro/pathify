import asyncio
import os
import unittest
from datetime import datetime, timedelta, timezone

from motor.motor_asyncio import AsyncIOMotorClient
from bson import ObjectId
from pymongo import ReturnDocument

from services.database_migrations import apply_database_schema


@unittest.skipUnless(os.getenv("RUN_MONGO_INTEGRATION") == "1", "Mongo integration environment is not enabled")
class MongoIntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = AsyncIOMotorClient(os.environ["MONGODB_URI"])
        self.database = self.client.pathify_integration
        await self.client.drop_database(self.database.name)

    async def asyncTearDown(self):
        await self.client.drop_database(self.database.name)
        self.client.close()

    async def test_schema_validators_indexes_ttl_and_atomic_increment(self):
        await self.database.editor_routes.create_index([("start_location", "2dsphere")])
        await self.database.live_sessions.create_index("share_id", unique=True)
        await apply_database_schema(self.database)

        indexes = await self.database.rate_limits.index_information()
        self.assertEqual(indexes["rate_limits_expires_at"]["expireAfterSeconds"], 0)

        await self.database.rate_limits.insert_one({"expires_at": datetime.now(timezone.utc) + timedelta(minutes=1)})

        with self.assertRaises(Exception):
            await self.database.hikes.insert_one({"title": "Missing owner and path"})
        with self.assertRaises(Exception):
            await self.database.rate_limits.insert_one({"expires_at": 60.0})

        await self.database.live_sessions.insert_one(
            {
                "user_id": ObjectId(),
                "title": "Integration share",
                "start_time": datetime.now(timezone.utc),
                "share_id": "integration-share",
                "is_live": True,
                "cheer_count": 0,
            }
        )
        updates = await asyncio.gather(
            *[
                self.database.live_sessions.find_one_and_update(
                    {"share_id": "integration-share"},
                    {"$inc": {"cheer_count": 1}},
                    return_document=ReturnDocument.AFTER,
                )
                for _ in range(10)
            ]
        )
        self.assertEqual(len(updates), 10)
        session = await self.database.live_sessions.find_one({"share_id": "integration-share"})
        self.assertEqual(session["cheer_count"], 10)
