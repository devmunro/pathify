from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from pymongo import ASCENDING, DESCENDING
from pymongo.errors import OperationFailure


MIGRATION_VERSION = "20260711_02_schema_indexes"
MIGRATIONS_COLLECTION = "pathify_schema_migrations"


def _validator(required: list[str], properties: dict[str, Any]) -> dict[str, Any]:
    return {"$jsonSchema": {"bsonType": "object", "required": required, "properties": properties}}


COLLECTION_VALIDATORS: dict[str, dict[str, Any]] = {
    "users": _validator(["email"], {"email": {"bsonType": "string"}}),
    "hikes": _validator(
        ["user_id", "title", "start_time", "path"],
        {
            "user_id": {"bsonType": "objectId"},
            "title": {"bsonType": "string"},
            "start_time": {"bsonType": "date"},
            "path": {"bsonType": "array"},
        },
    ),
    "user_routes": _validator(
        ["user_id", "title", "description", "path", "created_at"],
        {
            "user_id": {"bsonType": "objectId"},
            "title": {"bsonType": "string"},
            "description": {"bsonType": "string"},
            "path": {"bsonType": "array"},
            "created_at": {"bsonType": "date"},
        },
    ),
    "editor_routes": _validator(
        ["title", "description", "path"],
        {
            "title": {"bsonType": "string"},
            "description": {"bsonType": "string"},
            "path": {"bsonType": "array"},
            "start_location": {"bsonType": "object"},
        },
    ),
    "live_sessions": _validator(
        ["user_id", "title", "start_time", "share_id", "is_live"],
        {
            "user_id": {"bsonType": "objectId"},
            "title": {"bsonType": "string"},
            "start_time": {"bsonType": "date"},
            "share_id": {"bsonType": "string"},
            "is_live": {"bsonType": "bool"},
        },
    ),
    "rate_limits": _validator(["expires_at"], {"expires_at": {"bsonType": "date"}}),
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


def _same_index_keys(existing: dict[str, Any], keys: list[tuple[str, Any]]) -> bool:
    return list(existing.get("key", [])) == list(keys)


def _compatible_index_options(existing: dict[str, Any], options: dict[str, Any]) -> bool:
    return (
        bool(existing.get("unique", False)) == bool(options.get("unique", False))
        and existing.get("expireAfterSeconds") == options.get("expireAfterSeconds")
    )


async def _index_plan(database) -> tuple[list[tuple[Any, list[tuple[str, Any]], dict[str, Any]]], int]:
    """Return indexes to create and count compatible legacy/current indexes."""
    indexes_to_create = []
    compatible_existing = 0

    for collection_name, indexes in COLLECTION_INDEXES.items():
        collection = database[collection_name]
        try:
            existing_indexes = await collection.index_information()
        except OperationFailure as exc:
            if exc.code != 26:  # NamespaceNotFound
                raise
            existing_indexes = {}

        for keys, options in indexes:
            same_key_indexes = [index for index in existing_indexes.values() if _same_index_keys(index, keys)]
            if not same_key_indexes:
                indexes_to_create.append((collection, keys, options))
                continue
            if any(_compatible_index_options(index, options) for index in same_key_indexes):
                compatible_existing += 1
                continue
            raise RuntimeError(
                f"Existing {collection_name} index for {keys!r} conflicts with required options; resolve it before migration"
            )

    return indexes_to_create, compatible_existing


async def apply_database_schema(database, *, dry_run: bool = False) -> dict[str, int | str]:
    """Apply the bounded M0 database baseline without rewriting existing documents."""
    indexes_to_create, compatible_existing = await _index_plan(database)
    total_indexes = sum(len(indexes) for indexes in COLLECTION_INDEXES.values())

    if dry_run:
        return {
            "version": MIGRATION_VERSION,
            "validators": len(COLLECTION_VALIDATORS),
            "indexes": total_indexes,
            "indexes_to_create": len(indexes_to_create),
            "compatible_existing_indexes": compatible_existing,
            "status": "dry-run",
        }

    for collection_name, validator in COLLECTION_VALIDATORS.items():
        await _apply_validator(database, collection_name, validator)

    for collection, keys, options in indexes_to_create:
        await collection.create_index(keys, **options)

    await database[MIGRATIONS_COLLECTION].update_one(
        {"version": MIGRATION_VERSION},
        {"$set": {"applied_at": datetime.now(timezone.utc), "status": "applied"}},
        upsert=True,
    )
    return {
        "version": MIGRATION_VERSION,
        "validators": len(COLLECTION_VALIDATORS),
        "indexes": total_indexes,
        "indexes_created": len(indexes_to_create),
        "compatible_existing_indexes": compatible_existing,
        "status": "applied",
    }
