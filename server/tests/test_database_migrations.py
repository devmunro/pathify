import asyncio
import unittest

from services.database_migrations import (
    COLLECTION_INDEXES,
    COLLECTION_VALIDATORS,
    MIGRATION_VERSION,
    apply_database_schema,
)


class FakeCollection:
    def __init__(self, existing_indexes=None):
        self.indexes = []
        self.updates = []
        self.existing_indexes = existing_indexes or {}

    async def index_information(self):
        return self.existing_indexes

    async def create_index(self, keys, **options):
        self.indexes.append((keys, options))

    async def update_one(self, query, update, upsert=False):
        self.updates.append((query, update, upsert))


class FakeDatabase:
    def __init__(self):
        self.commands = []
        self.collections = {}

    async def command(self, command):
        self.commands.append(command)

    def __getitem__(self, name):
        return self.collections.setdefault(name, FakeCollection())


class DatabaseMigrationsTests(unittest.TestCase):
    def test_dry_run_reports_complete_plan_without_writes(self):
        database = FakeDatabase()
        result = asyncio.run(apply_database_schema(database, dry_run=True))

        self.assertEqual(result["status"], "dry-run")
        self.assertEqual(result["validators"], len(COLLECTION_VALIDATORS))
        self.assertEqual(result["indexes"], sum(len(indexes) for indexes in COLLECTION_INDEXES.values()))
        self.assertEqual(result["indexes_to_create"], result["indexes"])
        self.assertEqual(result["compatible_existing_indexes"], 0)
        self.assertEqual(database.commands, [])

    def test_apply_creates_validators_indexes_and_migration_record(self):
        database = FakeDatabase()
        result = asyncio.run(apply_database_schema(database))

        self.assertEqual(result["status"], "applied")
        self.assertEqual(len(database.commands), len(COLLECTION_VALIDATORS))
        self.assertTrue(all(command["validationLevel"] == "moderate" for command in database.commands))
        self.assertEqual(len(database["live_sessions"].indexes), len(COLLECTION_INDEXES["live_sessions"]))
        migration_update = database["pathify_schema_migrations"].updates[0]
        self.assertEqual(migration_update[0]["version"], MIGRATION_VERSION)
        self.assertTrue(migration_update[2])

    def test_apply_reuses_compatible_default_named_indexes(self):
        database = FakeDatabase()
        database.collections["editor_routes"] = FakeCollection(
            {"start_location_2dsphere": {"key": [("start_location", "2dsphere")]}}
        )
        database.collections["live_sessions"] = FakeCollection(
            {"share_id_1": {"key": [("share_id", 1)], "unique": True}}
        )

        result = asyncio.run(apply_database_schema(database))

        self.assertEqual(result["compatible_existing_indexes"], 2)
        created_editor_keys = [keys for keys, _ in database["editor_routes"].indexes]
        created_live_keys = [keys for keys, _ in database["live_sessions"].indexes]
        self.assertNotIn([("start_location", "2dsphere")], created_editor_keys)
        self.assertNotIn([("share_id", 1)], created_live_keys)

    def test_conflicting_existing_index_fails_before_validator_writes(self):
        database = FakeDatabase()
        database.collections["live_sessions"] = FakeCollection(
            {"share_id_1": {"key": [("share_id", 1)], "unique": False}}
        )

        with self.assertRaisesRegex(RuntimeError, "conflicts with required options"):
            asyncio.run(apply_database_schema(database))

        self.assertEqual(database.commands, [])

    def test_2dsphere_indexes_are_configured_correctly(self):
        # Verify hikes contains start_location 2dsphere index
        hikes_indexes = COLLECTION_INDEXES["hikes"]
        hikes_geo_index = [idx for idx in hikes_indexes if idx[0] == [("start_location", "2dsphere")]]
        self.assertEqual(len(hikes_geo_index), 1)
        self.assertEqual(hikes_geo_index[0][1].get("name"), "hikes_start_location")

        # Verify user_routes contains start_location 2dsphere index
        user_routes_indexes = COLLECTION_INDEXES["user_routes"]
        user_routes_geo_index = [idx for idx in user_routes_indexes if idx[0] == [("start_location", "2dsphere")]]
        self.assertEqual(len(user_routes_geo_index), 1)
        self.assertEqual(user_routes_geo_index[0][1].get("name"), "user_routes_start_location")

        # Verify editor_routes contains start_location 2dsphere index
        editor_routes_indexes = COLLECTION_INDEXES["editor_routes"]
        editor_routes_geo_index = [idx for idx in editor_routes_indexes if idx[0] == [("start_location", "2dsphere")]]
        self.assertEqual(len(editor_routes_geo_index), 1)
        self.assertEqual(editor_routes_geo_index[0][1].get("name"), "editor_routes_start_location")

    def test_live_session_is_the_only_persisted_share_lifecycle(self):
        hike_properties = COLLECTION_VALIDATORS["hikes"]["$jsonSchema"]["properties"]
        live_session_properties = COLLECTION_VALIDATORS["live_sessions"]["$jsonSchema"]["properties"]

        self.assertNotIn("is_live", hike_properties)
        self.assertNotIn("share_id", hike_properties)
        self.assertIn("is_live", live_session_properties)
        self.assertIn("share_id", live_session_properties)
