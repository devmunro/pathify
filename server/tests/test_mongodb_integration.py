import asyncio
import os
import unittest
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

from motor.motor_asyncio import AsyncIOMotorClient
from bson import ObjectId
from fastapi import HTTPException
from pymongo import ReturnDocument

from schemas.completion import HikeFinalizeV2
from schemas.hike import HikeCreate, HikeFinalize
from schemas.point_batch import PointBatchCreate
from schemas.planned_route import UserPlannedRouteCreate
from services.database_migrations import apply_database_schema
from services.completion_publication import publish_completed_hike_v2
from services.hike_idempotency import create_hike_idempotently, finalize_hike_idempotently
from services.hikes_service import serialize_hike_doc, serialize_user_planned_route
from services.planned_route_idempotency import create_user_planned_route_idempotently
from services.point_batch_ingest import (
    _build_ack,
    _request_fingerprint,
    _serialize_point,
    calculate_point_batch_checksum,
    ingest_point_batch_idempotently,
    reconcile_hike_sync_state,
)


INTEGRATION_DEVICE_SESSION_ID = "3ab763ef-9e4b-4e39-899f-63dd813a1037"
INTEGRATION_SEGMENT_ID = "3a56a109-fca7-4e92-9066-86ad91209e31"


def _point(client_hike_id: UUID, sequence: int, **overrides) -> dict:
    point = {
        "schema_version": 1,
        "id": f"{client_hike_id}:{INTEGRATION_DEVICE_SESSION_ID}:{sequence}",
        "hike_id": client_hike_id,
        "device_session_id": INTEGRATION_DEVICE_SESSION_ID,
        "sequence": sequence,
        "segment_id": INTEGRATION_SEGMENT_ID,
        "lat": 51.5074 + sequence * 0.0001,
        "lng": -0.1278,
        "altitude": 45.2,
        "observed_at": datetime(2026, 4, 2, 8, 0, sequence, tzinfo=timezone.utc),
        "received_at": datetime(2026, 4, 2, 8, 0, sequence, tzinfo=timezone.utc),
        "horizontal_accuracy_m": 8.0,
        "vertical_accuracy_m": 12.0,
        "speed_m_s": 1.2,
        "heading_degrees": 90.0,
        "accepted": True,
        "rejection_reason": None,
        "processing_version": "point-validation-v2",
        "provider_timestamp_raw": "1775116800000",
        "normalization_error": None,
    }
    point.update(overrides)
    return point


def _batch(
    client_hike_id: UUID,
    *,
    batch_id: str,
    first_sequence: int,
    points: list[dict],
) -> PointBatchCreate:
    draft = PointBatchCreate(
        batch_id=batch_id,
        device_session_id=INTEGRATION_DEVICE_SESSION_ID,
        first_sequence=first_sequence,
        last_sequence=first_sequence + len(points) - 1,
        checksum="0" * 64,
        points=points,
    )
    return PointBatchCreate.model_validate(
        {
            **draft.model_dump(mode="python"),
            "checksum": calculate_point_batch_checksum(client_hike_id, draft),
        }
    )


def _pending_reservation(hike: dict, owner: dict, batch: PointBatchCreate) -> dict:
    now_utc = datetime.now(timezone.utc)
    return {
        "hike_id": hike["_id"],
        "device_session_id": batch.device_session_id,
        "batch_id": str(batch.batch_id),
        "user_id": ObjectId(owner["user_id"]),
        "client_hike_id": str(batch.points[0].hike_id),
        "first_sequence": batch.first_sequence,
        "last_sequence": batch.last_sequence,
        "point_count": len(batch.points),
        "accepted_count": sum(1 for point in batch.points if point.accepted),
        "checksum": batch.checksum,
        "request_fingerprint": _request_fingerprint(batch.points[0].hike_id, batch),
        "points": [_serialize_point(point) for point in batch.points],
        "acknowledgement": _build_ack(batch),
        "status": "pending",
        "reservation_active": True,
        "received_at": now_utc,
        "created_at": now_utc,
    }


@unittest.skipUnless(os.getenv("RUN_MONGO_INTEGRATION") == "1", "Mongo integration environment is not enabled")
class MongoIntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = AsyncIOMotorClient(os.environ["MONGODB_URI"])
        # Concurrent runs must never clear an existing database or each other's data.
        self.database = self.client[f"pathify_integration_{uuid4().hex}"]

    async def asyncTearDown(self):
        try:
            await self.client.drop_database(self.database.name)
        finally:
            self.client.close()

    async def test_account_export_and_erasure_preserve_other_users(self):
        from unittest.mock import patch
        from xml.etree import ElementTree

        import httpx
        from fastapi import FastAPI
        from services import account_data
        from utils import jwt_utils

        database = self.database
        owner, other, hike = ObjectId(), ObjectId(), ObjectId()
        email = "export@example.invalid"
        await database.users.insert_many([
            {"_id": owner, "email": email, "token": "private", "faved_hike_ids": ["fav"]},
            {"_id": other, "email": "other@example.invalid"},
        ])
        for name in account_data.COLLECTIONS:
            await database[name].insert_one({"user_id": other, "title": "Other account"})
        await database.hikes.insert_one({"user_id": owner, "_id": hike, "title": "A & B"})
        await database.live_sessions.insert_one({"user_id": owner, "share_id": "private"})
        await database.hike_point_batches.insert_one({
            "hike_id": hike, "user_id": owner, "status": "committed",
            "points": [{"accepted": False}, {"accepted": True, "lat": 51, "lng": -1,
                        "segment_id": "one", "observed_at": datetime.now(timezone.utc)}],
        })
        app = FastAPI()
        app.include_router(account_data.router, prefix="/users")
        token, _ = jwt_utils.create_jwt(str(owner), email)
        with patch.object(account_data, "db", database), patch.object(jwt_utils, "db", database):
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                                         base_url="http://test/users/me/") as client:
                self.assertEqual((await client.get("export/json")).status_code, 401)
                self.assertEqual((await client.post("deletion", json={"confirmation": "DELETE"})).status_code, 401)
                client.headers["Authorization"] = f"Bearer {token}"
                data = await client.get("export/json")
                self.assertEqual(data.status_code, 200)
                self.assertIn("no-store", data.headers["cache-control"])
                self.assertEqual(data.json()["profile"]["faved_hike_ids"], ["fav"])
                self.assertNotIn("private", data.text)
                self.assertNotIn("Other account", data.text)
                gpx = await client.get("export/gpx")
                self.assertEqual(gpx.status_code, 200)
                root = ElementTree.fromstring(gpx.content)
                self.assertEqual([n.text for n in root.findall(".//{*}name")], ["A & B"])
                self.assertEqual(len(root.findall(".//{*}trkpt")), 1)
                self.assertEqual((await client.post("deletion", json={"confirmation": "no"})).status_code, 422)
                self.assertEqual((await client.post("deletion", json={"confirmation": "DELETE"})).status_code, 202)
                self.assertEqual((await client.get("export/json")).status_code, 403)
                self.assertIsNone(await database.live_sessions.find_one({"user_id": owner}))
                await account_data.erase_account(database, owner)
                await account_data.erase_account(database, owner)
                self.assertEqual((await client.get("export/json")).status_code, 401)
        self.assertEqual(await database.users.count_documents({"_id": other}), 1)
        for name in account_data.COLLECTIONS:
            self.assertEqual(await database[name].distinct("user_id"), [other], name)

    async def test_schema_validators_indexes_ttl_and_atomic_increment(self):
        await self.database.editor_routes.create_index([("start_location", "2dsphere")])
        await self.database.live_sessions.create_index("share_id", unique=True)
        live_start = datetime.now(timezone.utc)
        legacy_points = [
            {
                "lat": 51.5 + sequence / 1_000,
                "lng": -0.12,
                "altitude": 25.0,
                "timestamp": live_start + timedelta(seconds=sequence),
            }
            for sequence in range(4)
        ]
        await self.database.live_sessions.insert_one(
            {
                "user_id": ObjectId(),
                "title": "Legacy oversized share",
                "start_time": live_start,
                "share_id": "legacy-oversized-share",
                "is_live": True,
                "path": legacy_points,
            }
        )
        migration = await apply_database_schema(self.database)

        migrated = await self.database.live_sessions.find_one({"share_id": "legacy-oversized-share"})
        self.assertEqual(len(migrated["path"]), 2)
        self.assertEqual(
            [point["lat"] for point in migrated["path"]],
            [point["lat"] for point in legacy_points[-2:]],
        )
        self.assertEqual(migration["live_session_paths_trimmed"], 1)
        with self.assertRaises(Exception):
            await self.database.live_sessions.insert_one(
                {
                    "user_id": ObjectId(),
                    "title": "Rejected oversized share",
                    "start_time": live_start,
                    "share_id": "rejected-oversized-share",
                    "is_live": True,
                    "path": legacy_points[:3],
                }
            )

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

    async def test_hike_create_and_finalise_are_owner_scoped_and_idempotent(self):
        await apply_database_schema(self.database)
        owner = {"user_id": str(ObjectId()), "email": "owner@example.com"}
        other_owner = {"user_id": str(ObjectId()), "email": "other@example.com"}
        stranger = {"user_id": str(ObjectId()), "email": "stranger@example.com"}
        client_hike_id = UUID("b39ca3a8-29b8-4fcf-836a-eba8e4b213e0")
        create = HikeCreate(
            client_hike_id=client_hike_id,
            title="Recorded hike",
            description="",
            start_time=datetime(2026, 4, 2, 8, 0, tzinfo=timezone.utc),
            route_id=None,
            route_version=None,
        )

        first, concurrent_retry = await asyncio.gather(
            create_hike_idempotently(self.database.hikes, create, owner),
            create_hike_idempotently(self.database.hikes, create, owner),
        )
        semantic_retry = await create_hike_idempotently(
            self.database.hikes,
            create.model_copy(update={"start_time": datetime.fromisoformat("2026-04-02T09:00:00+01:00")}),
            owner,
        )

        self.assertEqual(first["_id"], concurrent_retry["_id"])
        self.assertEqual(first["_id"], semantic_retry["_id"])
        self.assertEqual(await self.database.hikes.count_documents({"user_id": first["user_id"]}), 1)
        # Motor defaults to tz_aware=False; route serialization must still
        # produce the same canonical JSON after an insert response is lost.
        self.assertIsNone(semantic_retry["start_time"].tzinfo)
        first_response = serialize_hike_doc(dict(first)).model_dump(mode="json")
        retry_response = serialize_hike_doc(dict(semantic_retry)).model_dump(mode="json")
        self.assertEqual(retry_response, first_response)

        with self.assertRaises(HTTPException) as conflict:
            await create_hike_idempotently(
                self.database.hikes,
                create.model_copy(update={"description": "Conflicting notes"}),
                owner,
            )
        self.assertEqual(conflict.exception.status_code, 409)

        other = await create_hike_idempotently(self.database.hikes, create, other_owner)
        self.assertNotEqual(other["_id"], first["_id"])

        finalization = HikeFinalize(
            finalization_id="86bf938d-399d-4ea0-a574-c5a8077b5595",
            finalization_version=1,
            expected_hike_version=1,
            end_time=datetime(2026, 4, 2, 9, 0, tzinfo=timezone.utc),
            final_sequence=None,
        )
        finalized, lost_response_retry = await asyncio.gather(
            finalize_hike_idempotently(
                self.database.hikes,
                self.database.hike_point_batches,
                client_hike_id,
                finalization,
                owner,
            ),
            finalize_hike_idempotently(
                self.database.hikes,
                self.database.hike_point_batches,
                client_hike_id,
                finalization,
                owner,
            ),
        )
        self.assertEqual(finalized["_id"], lost_response_retry["_id"])
        self.assertEqual(finalized["hike_version"], 2)
        self.assertEqual(finalized["lifecycle"], "synced")
        self.assertIsNone(lost_response_retry["end_time"].tzinfo)
        finalized_response = serialize_hike_doc(dict(finalized)).model_dump(mode="json")
        final_retry_response = serialize_hike_doc(dict(lost_response_retry)).model_dump(mode="json")
        self.assertEqual(final_retry_response, finalized_response)

        with self.assertRaises(HTTPException) as final_conflict:
            await finalize_hike_idempotently(
                self.database.hikes,
                self.database.hike_point_batches,
                client_hike_id,
                finalization.model_copy(
                    update={"end_time": datetime(2026, 4, 2, 9, 1, tzinfo=timezone.utc)}
                ),
                owner,
            )
        self.assertEqual(final_conflict.exception.status_code, 409)

        with self.assertRaises(HTTPException) as hidden:
            await finalize_hike_idempotently(
                self.database.hikes,
                self.database.hike_point_batches,
                client_hike_id,
                finalization,
                stranger,
            )
        self.assertEqual(hidden.exception.status_code, 404)

        indexes = await self.database.hikes.index_information()
        identity_index = indexes["hikes_owner_client_hike_id"]
        self.assertTrue(identity_index["unique"])
        self.assertEqual(
            identity_index["partialFilterExpression"],
            {"client_hike_id": {"$type": "string"}},
        )

    async def test_completion_publication_is_canonical_concurrent_and_retry_safe(self):
        await apply_database_schema(self.database)
        owner = {"user_id": str(ObjectId()), "email": "publisher@example.com"}
        other_owner = {"user_id": str(ObjectId()), "email": "stranger@example.com"}
        client_hike_id = UUID("3482a9e6-d472-4635-bf42-6916415d62b7")
        # Sub-millisecond input proves the immutable command is normalized to
        # BSON precision before concurrent workers fingerprint it.
        start_time = datetime(2026, 4, 2, 8, 0, 0, 123_456, tzinfo=timezone.utc)
        await create_hike_idempotently(
            self.database.hikes,
            HikeCreate(
                client_hike_id=client_hike_id,
                title="Recorded hike",
                description="",
                start_time=start_time,
                route_id=None,
                route_version=None,
            ),
            owner,
        )
        point_batch = _batch(
            client_hike_id,
            batch_id="7ad32625-1a63-4b0a-af4b-1484c06a0dd0",
            first_sequence=0,
            points=[
                _point(client_hike_id, 0, altitude=100.0),
                _point(client_hike_id, 1, altitude=104.0),
                _point(
                    client_hike_id,
                    2,
                    lat=91.0,
                    altitude=-999.0,
                    accepted=False,
                    rejection_reason="invalid_coordinate",
                ),
            ],
        )
        await ingest_point_batch_idempotently(
            self.database.hikes,
            self.database.hike_point_batches,
            client_hike_id,
            point_batch,
            owner,
        )

        end_time = datetime(2026, 4, 2, 9, 0, 0, 987_654, tzinfo=timezone.utc)
        publication = HikeFinalizeV2.model_validate(
            {
                "finalization_id": "eac648c0-b03d-4698-8d2f-79337f865e4b",
                "finalization_version": 2,
                "expected_hike_version": 1,
                "title": "Canonical morning hike",
                "notes": "Immutable publication notes",
                "end_time": end_time,
                "final_sequence": 2,
                "route_id": None,
                "route_version": None,
                "events": [
                    {
                        "event_id": "event-start",
                        "event_order": 0,
                        "segment_id": INTEGRATION_SEGMENT_ID,
                        "event_type": "recording_started",
                        "lifecycle_from": "preparing",
                        "lifecycle_to": "recording",
                        "occurred_at": start_time,
                        "recorded_at": start_time,
                    },
                    {
                        "event_id": "event-complete",
                        "event_order": 1,
                        "segment_id": INTEGRATION_SEGMENT_ID,
                        "event_type": "completed",
                        "lifecycle_from": "recording",
                        "lifecycle_to": "completed_local",
                        "occurred_at": end_time,
                        "recorded_at": end_time,
                    },
                ],
                # This evidence is intentionally false; canonical publication
                # must derive truth from acknowledged accepted observations.
                "provisional_metrics": {
                    "schema_version": 1,
                    "state": "provisional",
                    "distance_m": 999_999.0,
                    "elapsed_time_s": 3_600,
                    "moving_time_s": 3_600,
                    "paused_time_s": 0,
                    "elevation_gain_m": 9_999.0,
                    "elevation_loss_m": 0.0,
                    "highest_altitude_m": 9_999.0,
                    "lowest_altitude_m": -499.0,
                    "point_count": 3,
                    "version": {
                        "distance_algorithm": "device-preview-v1",
                        "elevation_algorithm": "device-preview-v1",
                        "elevation_source": "device",
                        "moving_time_algorithm": "device-preview-v1",
                        "simplification_algorithm": "none-v1",
                        "calculated_at": end_time,
                        "point_sequence": 2,
                    },
                },
            }
        )

        async def publish():
            return await publish_completed_hike_v2(
                self.database.hikes,
                self.database.hike_point_batches,
                self.database.hike_finalizations,
                self.database.hike_segment_events,
                self.database.hike_metric_revisions,
                client_hike_id,
                publication,
                owner,
            )

        first, concurrent_retry = await asyncio.gather(publish(), publish())
        # A fresh read exercises Motor's naive-datetime response path as well
        # as a normal lost-response replay.
        replay = await publish()
        self.assertEqual(first.model_dump(mode="json"), concurrent_retry.model_dump(mode="json"))
        self.assertEqual(first.model_dump(mode="json"), replay.model_dump(mode="json"))
        self.assertEqual(first.metrics.point_count, 2)
        self.assertLess(first.metrics.distance_m, 100.0)
        self.assertEqual(first.metrics.elevation_gain_m, 4.0)
        self.assertNotEqual(first.metrics.distance_m, publication.provisional_metrics.distance_m)
        self.assertNotEqual(
            first.metrics.elevation_gain_m,
            publication.provisional_metrics.elevation_gain_m,
        )

        stored_hike = await self.database.hikes.find_one(
            {"user_id": ObjectId(owner["user_id"]), "client_hike_id": str(client_hike_id)}
        )
        self.assertEqual(stored_hike["path"], [])
        self.assertEqual(stored_hike["lifecycle"], "synced")
        self.assertEqual(stored_hike["hike_version"], 2)
        self.assertEqual(
            stored_hike["current_metric_revision_id"],
            first.current_metric_revision_id,
        )
        self.assertEqual(await self.database.hike_finalizations.count_documents({}), 1)
        self.assertEqual(await self.database.hike_segment_events.count_documents({}), 2)
        self.assertEqual(await self.database.hike_metric_revisions.count_documents({}), 1)

        with self.assertRaises(HTTPException) as changed:
            await publish_completed_hike_v2(
                self.database.hikes,
                self.database.hike_point_batches,
                self.database.hike_finalizations,
                self.database.hike_segment_events,
                self.database.hike_metric_revisions,
                client_hike_id,
                publication.model_copy(update={"notes": "Changed immutable notes"}),
                owner,
            )
        self.assertEqual(changed.exception.status_code, 409)

        with self.assertRaises(HTTPException) as hidden:
            await publish_completed_hike_v2(
                self.database.hikes,
                self.database.hike_point_batches,
                self.database.hike_finalizations,
                self.database.hike_segment_events,
                self.database.hike_metric_revisions,
                client_hike_id,
                publication,
                other_owner,
            )
        self.assertEqual(hidden.exception.status_code, 404)

        finalization_indexes = await self.database.hike_finalizations.index_information()
        self.assertTrue(finalization_indexes["hike_finalizations_owner_hike_identity"]["unique"])
        self.assertTrue(finalization_indexes["hike_finalizations_owner_hike_pending"]["unique"])
        self.assertEqual(
            finalization_indexes["hike_finalizations_owner_hike_pending"]["partialFilterExpression"],
            {"status": "pending"},
        )

    async def test_planned_route_identity_quota_and_naive_datetime_replay(self):
        await apply_database_schema(self.database)
        owner = {"user_id": str(ObjectId()), "email": "planner@example.com"}

        def planned_route(client_route_id=None, *, title="Walking route"):
            identity = {} if client_route_id is None else {
                "client_route_id": client_route_id,
                "route_version": 1,
                "geometry_source": "mapbox_directions",
                "routing_profile": "walking",
            }
            return UserPlannedRouteCreate(
                **identity,
                title=title,
                description="Provider route geometry.",
                difficulty=2,
                estimated_duration_minutes=45,
                distance_km=3.4,
                elevation_gain_m=110,
                path=[{"lat": 51.5, "lng": -0.12, "altitude": 25}],
            )

        stable_id = "f706cbb8-c8f4-4f4b-9170-2a837584fb5b"
        stable = planned_route(stable_id)
        first, concurrent_retry = await asyncio.gather(
            create_user_planned_route_idempotently(self.database.user_routes, stable, owner),
            create_user_planned_route_idempotently(self.database.user_routes, stable, owner),
        )
        self.assertEqual(first["_id"], concurrent_retry["_id"])

        with self.assertRaises(HTTPException) as changed:
            await create_user_planned_route_idempotently(
                self.database.user_routes,
                stable.model_copy(update={"distance_km": 3.5}),
                owner,
            )
        self.assertEqual(changed.exception.status_code, 409)

        # A second owner has two legacy rows, leaving eight atomic slots for
        # concurrent durable commands.
        capacity_owner = {"user_id": str(ObjectId()), "email": "capacity@example.com"}
        await create_user_planned_route_idempotently(
            self.database.user_routes,
            planned_route(title="Legacy one"),
            capacity_owner,
        )
        await create_user_planned_route_idempotently(
            self.database.user_routes,
            planned_route(title="Legacy two"),
            capacity_owner,
        )
        results = await asyncio.gather(
            *[
                create_user_planned_route_idempotently(
                    self.database.user_routes,
                    planned_route(str(UUID(int=index + 1)), title=f"Concurrent {index}"),
                    capacity_owner,
                )
                for index in range(12)
            ],
            return_exceptions=True,
        )
        successes = [result for result in results if isinstance(result, dict)]
        capacity_errors = [
            result for result in results if isinstance(result, HTTPException) and result.status_code == 400
        ]
        self.assertEqual(len(successes), 8)
        self.assertEqual(len(capacity_errors), 4)
        self.assertEqual(
            await self.database.user_routes.count_documents(
                {"user_id": ObjectId(capacity_owner["user_id"])}
            ),
            10,
        )

        stored = await self.database.user_routes.find_one(
            {"user_id": ObjectId(owner["user_id"]), "client_route_id": stable_id}
        )
        output = serialize_user_planned_route(stored)
        self.assertIsNotNone(output.created_at.tzinfo)
        self.assertIsNone(output.path[0].timestamp)

        indexes = await self.database.user_routes.index_information()
        self.assertTrue(indexes["user_routes_owner_client_route_id"]["unique"])
        self.assertTrue(indexes["user_routes_owner_quota_slot"]["unique"])

    async def test_point_batch_ingest_is_bounded_owner_scoped_and_retry_safe(self):
        await apply_database_schema(self.database)
        owner = {"user_id": str(ObjectId()), "email": "owner@example.com"}
        other_owner = {"user_id": str(ObjectId()), "email": "other@example.com"}
        client_hike_id = UUID("b39ca3a8-29b8-4fcf-836a-eba8e4b213e0")
        create = HikeCreate(
            client_hike_id=client_hike_id,
            title="Recorded hike",
            description="",
            start_time=datetime(2026, 4, 2, 8, 0, tzinfo=timezone.utc),
            route_id=None,
            route_version=None,
        )
        await create_hike_idempotently(self.database.hikes, create, owner)

        mixed = _batch(
            client_hike_id,
            batch_id="ed6e8b7d-ea98-4fe9-9480-fbc73ea5904f",
            first_sequence=0,
            points=[
                _point(client_hike_id, 0),
                _point(
                    client_hike_id,
                    1,
                    segment_id=f"{INTEGRATION_DEVICE_SESSION_ID}:gap:1",
                    lat=91,
                    accepted=False,
                    rejection_reason="invalid_coordinate",
                ),
                _point(
                    client_hike_id,
                    2,
                    altitude=-999,
                    horizontal_accuracy_m=-1,
                    vertical_accuracy_m=-1,
                    speed_m_s=-1,
                    heading_degrees=361,
                    accepted=False,
                    rejection_reason="invalid_sensor_metadata",
                ),
            ],
        )
        first, concurrent_lost_response_retry = await asyncio.gather(
            ingest_point_batch_idempotently(
                self.database.hikes,
                self.database.hike_point_batches,
                client_hike_id,
                mixed,
                owner,
            ),
            ingest_point_batch_idempotently(
                self.database.hikes,
                self.database.hike_point_batches,
                client_hike_id,
                mixed,
                owner,
            ),
        )

        self.assertEqual(first.model_dump(), concurrent_lost_response_retry.model_dump())
        self.assertEqual(first.accepted_count, 1)
        self.assertEqual(first.rejected_count, 2)
        self.assertEqual(await self.database.hike_point_batches.count_documents({}), 1)
        hike = await self.database.hikes.find_one(
            {"user_id": ObjectId(owner["user_id"]), "client_hike_id": str(client_hike_id)}
        )
        self.assertEqual(hike["latest_sequence"], 2)
        self.assertEqual(hike["path"], [])
        stored_batch = await self.database.hike_point_batches.find_one({})
        self.assertEqual(stored_batch["points"][1]["segment_id"], f"{INTEGRATION_DEVICE_SESSION_ID}:gap:1")
        self.assertEqual(stored_batch["points"][1]["lat"], 91.0)
        self.assertEqual(stored_batch["points"][2]["speed_m_s"], -1.0)

        changed_same_identity = _batch(
            client_hike_id,
            batch_id=str(mixed.batch_id),
            first_sequence=0,
            points=[_point(client_hike_id, 0, lat=51.6)],
        )
        with self.assertRaises(HTTPException) as identity_conflict:
            await ingest_point_batch_idempotently(
                self.database.hikes,
                self.database.hike_point_batches,
                client_hike_id,
                changed_same_identity,
                owner,
            )
        self.assertEqual(identity_conflict.exception.status_code, 409)

        gap = _batch(
            client_hike_id,
            batch_id="65ce5ddb-370e-44f2-a217-3c3b4cc235f1",
            first_sequence=4,
            points=[_point(client_hike_id, 4)],
        )
        with self.assertRaises(HTTPException) as gap_conflict:
            await ingest_point_batch_idempotently(
                self.database.hikes,
                self.database.hike_point_batches,
                client_hike_id,
                gap,
                owner,
            )
        self.assertEqual(gap_conflict.exception.status_code, 409)

        next_batch = _batch(
            client_hike_id,
            batch_id="51302301-1f8e-4b07-90da-c332e8c644a1",
            first_sequence=3,
            points=[_point(client_hike_id, 3)],
        )
        next_ack = await ingest_point_batch_idempotently(
            self.database.hikes,
            self.database.hike_point_batches,
            client_hike_id,
            next_batch,
            owner,
        )
        self.assertEqual(next_ack.latest_sequence, 3)

        first_page = await reconcile_hike_sync_state(
            self.database.hikes,
            self.database.hike_point_batches,
            client_hike_id,
            owner,
            after_sequence=None,
            limit=1,
        )
        second_page = await reconcile_hike_sync_state(
            self.database.hikes,
            self.database.hike_point_batches,
            client_hike_id,
            owner,
            after_sequence=2,
            limit=1,
        )
        self.assertEqual(first_page.batch_count, 2)
        self.assertEqual(first_page.point_count, 4)
        self.assertEqual(first_page.continuation_after_sequence, 2)
        self.assertFalse(second_page.has_more)
        self.assertIsNone(second_page.continuation_after_sequence)

        with self.assertRaises(HTTPException) as hidden:
            await ingest_point_batch_idempotently(
                self.database.hikes,
                self.database.hike_point_batches,
                client_hike_id,
                gap,
                other_owner,
            )
        self.assertEqual(hidden.exception.status_code, 404)

        pending = _batch(
            client_hike_id,
            batch_id="866db950-a7b5-488e-aa5f-e76787316ee7",
            first_sequence=4,
            points=[_point(client_hike_id, 4)],
        )
        await self.database.hike_point_batches.insert_one(_pending_reservation(hike, owner, pending))
        repaired = await reconcile_hike_sync_state(
            self.database.hikes,
            self.database.hike_point_batches,
            client_hike_id,
            owner,
            after_sequence=None,
            limit=10,
        )
        self.assertEqual(repaired.latest_sequence, 4)
        self.assertEqual(repaired.batch_count, 3)
        self.assertEqual(repaired.point_count, 5)
        self.assertEqual(repaired.accepted_count, 3)
        self.assertEqual(repaired.rejected_count, 2)

        behind_finalization = HikeFinalize(
            finalization_id="a63ca78e-2648-473b-88fd-a300db48cf82",
            finalization_version=1,
            expected_hike_version=1,
            end_time=datetime(2026, 4, 2, 9, 0, tzinfo=timezone.utc),
            final_sequence=3,
        )
        with self.assertRaises(HTTPException) as behind:
            await finalize_hike_idempotently(
                self.database.hikes,
                self.database.hike_point_batches,
                client_hike_id,
                behind_finalization,
                owner,
            )
        self.assertEqual(behind.exception.status_code, 409)

        finalization = HikeFinalize(
            finalization_id="86bf938d-399d-4ea0-a574-c5a8077b5595",
            finalization_version=1,
            expected_hike_version=1,
            end_time=datetime(2026, 4, 2, 9, 0, tzinfo=timezone.utc),
            final_sequence=4,
        )
        await finalize_hike_idempotently(
            self.database.hikes,
            self.database.hike_point_batches,
            client_hike_id,
            finalization,
            owner,
        )
        terminal = _batch(
            client_hike_id,
            batch_id="8eb01cec-cfe6-43d4-98fe-f48372f4bdda",
            first_sequence=5,
            points=[_point(client_hike_id, 5)],
        )
        with self.assertRaises(HTTPException) as terminal_conflict:
            await ingest_point_batch_idempotently(
                self.database.hikes,
                self.database.hike_point_batches,
                client_hike_id,
                terminal,
                owner,
            )
        self.assertEqual(terminal_conflict.exception.status_code, 409)

        indexes = await self.database.hike_point_batches.index_information()
        self.assertTrue(indexes["hike_point_batches_identity"]["unique"])
        self.assertTrue(indexes["hike_point_batches_hike_first_sequence"]["unique"])
        self.assertEqual(
            indexes["hike_point_batches_hike_first_sequence"]["partialFilterExpression"],
            {"reservation_active": True},
        )
