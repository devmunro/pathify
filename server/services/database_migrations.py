from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from pymongo import ASCENDING, DESCENDING
from pymongo.errors import OperationFailure


MIGRATION_VERSION = "20260711_01_schema_indexes"
MIGRATIONS_COLLECTION = "pathify_schema_migrations"

COLLECTION_VALIDATORS: dict[str, dict[str, Any]] = {
    "users": {"$jsonSchema": {"bsonType": "object", "properties": {"email": {"bsonType": "string"}}}},
    "hikes": {"$jsonSchema": {"bsonType": "object", "properties": {"user_id": {"bsonType": "objectId"}, "start_time": {"bsonType": "date"}}}},
    "user_routes": {"$jsonSchema": {"bsonType": "object", "properties": {"user_id": {"bsonType": "objectId"}, "created_at": {"bsonType": "date"}}}},
    "editor_routes": {"$jsonSchema": {"bsonType": "object", "properties": {"start_location": {"bsonType": "object"}}}},
    "live_sessions": {"$jsonSchema": {"bsonType": "object", "properties": {"share_id": {"bsonType": "string"}, "user_id": {"bsonType": "objectId"}}}},
    "rate_limits": {"$jsonSchema": {"bsonType": "object", "properties": {"expires_at": {"bsonType": "date"}}}},
}

COLLECTION_INDEXES: dict[str, list[tuple[list[tuple[str, int]], dict[str, Any]]]] = {
    "users": [([("email", ASCENDING)], {"name": "users_email"})],
    "hikes": [
        ([("user_id", ASCENDING), ("start_time", DESCENDING)], {"name": "hikes_owner_start_time"}),
        ([("start_location", "2dsphere")], {"name": "hikes_start_location"}),
    ],
    "user_routes": [
        ([("user_id", ASCENDING), ("created_at", DESCENDING)], {"name": "user_routes_owner_created_at"}),
        ([("start_location", "2dsphere")], {"name": "user_routes_start_location"}),
    ],
    "editor_routes": [([("start_location", "2dsphere")], {"name": "editor_routes_start_location"})],
    "live_sessions": [
        ([("share_id", ASCENDING)], {"name": "live_sessions_share_id", "unique": True}),
        ([("user_id", ASCENDING), ("is_live", ASCENDING), ("created_at", DESCENDING)], {"name": "live_sessions_owner_status_created_at"}),
    ],
    "rate_limits": [([("expires_at", ASCENDING)], {"name": "rate_limits_expires_at", "expireAfterSeconds": 0})],
}


async def _apply_validator(database, collection_name: str, validator: dict[str, Any]) -> None:
    command = {
        "collMod": collection_name,
        "validator": validator,
        "validationLevel": "moderate",
        "validationAction": "error",
    }
    try:
        await database.command(command)
    except OperationFailure as exc:
        if exc.code != 26:  # NamespaceNotFound
            raise
        await database.create_collection(
            collection_name,
            validator=validator,
            validationLevel="moderate",
            validationAction="error",
        )


async def apply_database_schema(database, *, dry_run: bool = False) -> dict[str, int | str]:
    """Apply the bounded M0 database baseline without rewriting existing documents."""
    if dry_run:
        return {
            "version": MIGRATION_VERSION,
            "validators": len(COLLECTION_VALIDATORS),
            "indexes": sum(len(indexes) for indexes in COLLECTION_INDEXES.values()),
            "status": "dry-run",
        }

    for collection_name, validator in COLLECTION_VALIDATORS.items():
        await _apply_validator(database, collection_name, validator)

    for collection_name, indexes in COLLECTION_INDEXES.items():
        collection = database[collection_name]
        for keys, options in indexes:
            await collection.create_index(keys, **options)

    await database[MIGRATIONS_COLLECTION].update_one(
        {"version": MIGRATION_VERSION},
        {"$set": {"applied_at": datetime.now(timezone.utc), "status": "applied"}},
        upsert=True,
    )
    return {
        "version": MIGRATION_VERSION,
        "validators": len(COLLECTION_VALIDATORS),
        "indexes": sum(len(indexes) for indexes in COLLECTION_INDEXES.values()),
        "status": "applied",
    }
