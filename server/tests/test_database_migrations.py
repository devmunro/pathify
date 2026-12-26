import asyncio
import unittest
from types import SimpleNamespace

from services.database_migrations import (
    COLLECTION_INDEXES,
    COLLECTION_VALIDATORS,
    MIGRATION_VERSION,
    apply_database_schema,
)


class FakeCollection:
    def __init__(self, existing_indexes=None, documents=None):
        self.indexes = []
        self.updates = []
        self.existing_indexes = existing_indexes or {}
        self.documents = list(documents or [])

    async def index_information(self):
        return self.existing_indexes

    async def create_index(self, keys, **options):
        self.indexes.append((keys, options))

    async def update_one(self, query, update, upsert=False):
        self.updates.append((query, update, upsert))

    async def update_many(self, query, update):
        modified_count = 0
        for document in self.documents:
            path = document.get("path")
            if isinstance(path, list) and len(path) > 2:
                document["path"] = path[-2:]
                modified_count += 1
        self.updates.append((query, update, False))
        return SimpleNamespace(modified_count=modified_count)


class FakeDatabase:
    def __init__(self):
        self.commands = []
        self.collections = {}
        self.live_path_lengths_at_validation = None

    async def command(self, command):
        if command.get("collMod") == "live_sessions":
            live_sessions = self.collections.get("live_sessions")
            self.live_path_lengths_at_validation = [
                len(document.get("path", [])) for document in live_sessions.documents
            ] if live_sessions is not None else []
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

    def test_hikes_require_stable_command_identity_and_unique_owner_client_id(self):
        hike_schema = COLLECTION_VALIDATORS["hikes"]["$jsonSchema"]
        self.assertIn("client_hike_id", hike_schema["required"])
        self.assertIn("hike_version", hike_schema["required"])
        self.assertIn("create_fingerprint", hike_schema["required"])
        for counter_name in ("batch_count", "point_count", "accepted_count", "rejected_count"):
            self.assertIn(counter_name, hike_schema["required"])
            self.assertEqual(hike_schema["properties"][counter_name]["minimum"], 0)
        self.assertEqual(
            hike_schema["properties"]["client_hike_id"]["pattern"],
            "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
        )
        self.assertEqual(hike_schema["properties"]["finalization_version"]["enum"], [1, 2])
        self.assertIn("publishing", hike_schema["properties"]["lifecycle"]["enum"])
        self.assertIn("metrics", hike_schema["properties"])
        self.assertIn("current_metric_revision_id", hike_schema["properties"])
        self.assertIn("null", hike_schema["properties"]["final_sequence"]["bsonType"])
        self.assertEqual(hike_schema["properties"]["final_sequence"]["minimum"], 0)
        self.assertEqual(hike_schema["properties"]["path"]["maxItems"], 2_000)

        identity_indexes = [
            options
            for keys, options in COLLECTION_INDEXES["hikes"]
            if keys == [("user_id", 1), ("client_hike_id", 1)]
        ]
        self.assertEqual(len(identity_indexes), 1)
        self.assertTrue(identity_indexes[0]["unique"])
        self.assertEqual(
            identity_indexes[0]["partialFilterExpression"],
            {"client_hike_id": {"$type": "string"}},
        )

    def test_owner_client_index_option_mismatch_fails_before_writes(self):
        database = FakeDatabase()
        database.collections["hikes"] = FakeCollection(
            {
                "legacy_owner_client": {
                    "key": [("user_id", 1), ("client_hike_id", 1)],
                    "unique": True,
                }
            }
        )

        with self.assertRaisesRegex(RuntimeError, "conflicts with required options"):
            asyncio.run(apply_database_schema(database))

        self.assertEqual(database.commands, [])

    def test_point_batches_are_bounded_and_have_identity_and_sequence_indexes(self):
        batch_schema = COLLECTION_VALIDATORS["hike_point_batches"]["$jsonSchema"]
        point_schema = batch_schema["properties"]["points"]

        self.assertEqual(point_schema["minItems"], 1)
        self.assertEqual(point_schema["maxItems"], 200)
        self.assertFalse(batch_schema["additionalProperties"])
        self.assertFalse(point_schema["items"]["additionalProperties"])
        self.assertFalse(batch_schema["properties"]["acknowledgement"]["additionalProperties"])
        self.assertIn("reservation_active", batch_schema["required"])
        self.assertIn("aborted", batch_schema["properties"]["status"]["enum"])
        self.assertEqual(batch_schema["properties"]["batch_id"]["pattern"], batch_schema["properties"]["client_hike_id"]["pattern"])
        self.assertEqual(point_schema["items"]["properties"]["segment_id"]["bsonType"], "string")
        self.assertEqual(point_schema["items"]["properties"]["lat"]["maximum"], 1_000_000_000)
        self.assertIn("next_sequence", batch_schema["properties"]["acknowledgement"]["required"])

        configured = {
            options["name"]: (keys, options)
            for keys, options in COLLECTION_INDEXES["hike_point_batches"]
        }
        identity_keys, identity_options = configured["hike_point_batches_identity"]
        sequence_keys, sequence_options = configured["hike_point_batches_hike_first_sequence"]
        self.assertEqual(identity_keys, [("hike_id", 1), ("device_session_id", 1), ("batch_id", 1)])
        self.assertTrue(identity_options["unique"])
        self.assertEqual(sequence_keys, [("hike_id", 1), ("first_sequence", 1)])
        self.assertTrue(sequence_options["unique"])
        self.assertEqual(
            sequence_options["partialFilterExpression"],
            {"reservation_active": True},
        )

    def test_planned_routes_keep_legacy_rows_and_add_idempotent_identity_and_quota_indexes(self):
        route_schema = COLLECTION_VALIDATORS["user_routes"]["$jsonSchema"]
        properties = route_schema["properties"]
        point_schema = properties["path"]["items"]

        self.assertNotIn("client_route_id", route_schema["required"])
        self.assertNotIn("timestamp", point_schema["required"])
        self.assertEqual(
            properties["client_route_id"]["pattern"],
            "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
        )
        self.assertEqual(properties["create_fingerprint"]["pattern"], "^[0-9a-f]{64}$")
        self.assertEqual(properties["route_version"]["enum"], [1])
        self.assertEqual(properties["geometry_source"]["enum"], ["mapbox_directions"])
        self.assertEqual(properties["routing_profile"]["enum"], ["walking"])
        self.assertEqual(properties["quota_slot"]["minimum"], 0)
        self.assertEqual(properties["quota_slot"]["maximum"], 9)

        configured = {
            options["name"]: (keys, options)
            for keys, options in COLLECTION_INDEXES["user_routes"]
        }
        identity_keys, identity_options = configured["user_routes_owner_client_route_id"]
        quota_keys, quota_options = configured["user_routes_owner_quota_slot"]
        self.assertEqual(identity_keys, [("user_id", 1), ("client_route_id", 1)])
        self.assertTrue(identity_options["unique"])
        self.assertEqual(
            identity_options["partialFilterExpression"],
            {"client_route_id": {"$type": "string"}},
        )
        self.assertEqual(quota_keys, [("user_id", 1), ("quota_slot", 1)])
        self.assertTrue(quota_options["unique"])
        self.assertEqual(
            quota_options["partialFilterExpression"],
            {"quota_slot": {"$exists": True}},
        )

    def test_completion_publication_collections_are_strict_bounded_and_unique(self):
        event_schema = COLLECTION_VALIDATORS["hike_segment_events"]["$jsonSchema"]
        finalization_schema = COLLECTION_VALIDATORS["hike_finalizations"]["$jsonSchema"]
        revision_schema = COLLECTION_VALIDATORS["hike_metric_revisions"]["$jsonSchema"]

        self.assertFalse(event_schema["additionalProperties"])
        self.assertFalse(finalization_schema["additionalProperties"])
        self.assertFalse(revision_schema["additionalProperties"])
        publication = finalization_schema["properties"]["publication"]
        self.assertFalse(publication["additionalProperties"])
        self.assertEqual(publication["properties"]["events"]["maxItems"], 512)
        self.assertFalse(publication["properties"]["events"]["items"]["additionalProperties"])
        self.assertEqual(publication["properties"]["finalization_version"]["enum"], [2])
        self.assertNotIn("path", publication["properties"])
        self.assertNotIn("points", publication["properties"])
        self.assertIn("input_high_water_sequence", revision_schema["required"])
        self.assertIn("input_fingerprint", revision_schema["required"])
        self.assertIn("revision_fingerprint", revision_schema["required"])
        self.assertEqual(
            revision_schema["properties"]["metrics"]["properties"]["state"]["enum"],
            ["canonical"],
        )

        event_indexes = {
            options["name"]: (keys, options)
            for keys, options in COLLECTION_INDEXES["hike_segment_events"]
        }
        finalization_indexes = {
            options["name"]: (keys, options)
            for keys, options in COLLECTION_INDEXES["hike_finalizations"]
        }
        revision_indexes = {
            options["name"]: (keys, options)
            for keys, options in COLLECTION_INDEXES["hike_metric_revisions"]
        }
        self.assertEqual(
            event_indexes["hike_segment_events_owner_hike_event"][0],
            [("user_id", 1), ("hike_id", 1), ("event_id", 1)],
        )
        self.assertTrue(event_indexes["hike_segment_events_owner_hike_event"][1]["unique"])
        self.assertEqual(
            finalization_indexes["hike_finalizations_owner_hike_pending"][1]["partialFilterExpression"],
            {"status": "pending"},
        )
        self.assertTrue(finalization_indexes["hike_finalizations_owner_hike_pending"][1]["unique"])
        self.assertTrue(revision_indexes["hike_metric_revisions_owner_hike_revision"][1]["unique"])

    def test_live_session_is_the_only_persisted_share_lifecycle(self):
        hike_properties = COLLECTION_VALIDATORS["hikes"]["$jsonSchema"]["properties"]
        live_session_properties = COLLECTION_VALIDATORS["live_sessions"]["$jsonSchema"]["properties"]

        self.assertNotIn("is_live", hike_properties)
        self.assertNotIn("share_id", hike_properties)
        self.assertIn("is_live", live_session_properties)
        self.assertIn("share_id", live_session_properties)
        self.assertEqual(live_session_properties["path"]["maxItems"], 2)
        self.assertEqual(live_session_properties["planned_route"]["maxItems"], 2_000)

    def test_oversized_live_paths_are_trimmed_before_the_validator_is_enforced(self):
        legacy_path = [{"sequence": sequence} for sequence in range(5)]
        database = FakeDatabase()
        database.collections["live_sessions"] = FakeCollection(
            documents=[{"share_id": "legacy", "path": legacy_path}]
        )

        result = asyncio.run(apply_database_schema(database))

        stored_path = database["live_sessions"].documents[0]["path"]
        self.assertEqual(stored_path, legacy_path[-2:])
        self.assertEqual(database.live_path_lengths_at_validation, [2])
        self.assertEqual(result["live_session_paths_trimmed"], 1)
