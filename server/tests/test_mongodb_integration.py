import asyncio
import os
import unittest
from datetime import datetime, timedelta, timezone

from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ReturnDocument

from services.database_migrations import apply_database_schema


@unittest.skipUnless(os.getenv("RUN_MONGO_INTEGRATION") == "1", "Mongo integration environment is not enabled")
class MongoIntegrationTests(unittest.TestCase):
    def setUp(self):
        self.client = AsyncIOMotorClient(os.environ["MONGODB_URI"])
        self.database = self.client.pathify_integration
        asyncio.run(self.database.client.drop_database(self.database.name))

    def tearDown(self):
        asyncio.run(self.database.client.drop_database(self.database.name))
        self.client.close()

    def test_schema_validators_indexes_ttl_and_atomic_increment(self):
        asyncio.run(apply_database_schema(self.database))

        async def verify():
            indexes = await self.database.rate_limits.index_information()
            self.assertEqual(indexes["rate_limits_expires_at"]["expireAfterSeconds"], 0)

            await self.database.rate_limits.insert_one({"expires_at": datetime.now(timezone.utc) + timedelta(minutes=1)})
            with self.assertRaises(Exception):
                await self.database.rate_limits.insert_one({"expires_at": 60.0})

            await self.database.live_sessions.insert_one({"share_id": "integration-share", "cheer_count": 0})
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

        asyncio.run(verify())
