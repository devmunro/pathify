import asyncio
from collections import defaultdict, deque
from datetime import datetime, timezone
from time import time

from fastapi import HTTPException, Request
from pymongo import ReturnDocument

from core.config import IS_PRODUCTION, TRUST_PROXY_HEADERS
from db import db


class InMemoryRateLimiter:
    def __init__(self):
        self._buckets = defaultdict(deque)

    def clear(self) -> None:
        self._buckets.clear()

    def enforce(self, action: str, key: str, limit: int, window_seconds: int, now: float | None = None) -> None:
        if limit <= 0 or window_seconds <= 0:
            raise ValueError("Rate limit configuration must be positive")

        current_time = now if now is not None else time()
        bucket = self._buckets[(action, key)]

        while bucket and current_time - bucket[0] >= window_seconds:
            bucket.popleft()

        if len(bucket) >= limit:
            raise HTTPException(status_code=429, detail="Rate limit exceeded")

        bucket.append(current_time)


class MongoRateLimiter:
    def __init__(self):
        self._fallback = InMemoryRateLimiter()
        self._index_ready = False
        self._index_lock = asyncio.Lock()

    async def _ensure_indexes(self) -> None:
        if self._index_ready:
            return

        async with self._index_lock:
            if self._index_ready:
                return
            await db.rate_limits.create_index("expires_at", expireAfterSeconds=0)
            self._index_ready = True

    def clear(self) -> None:
        self._fallback.clear()

    def enforce(self, action: str, key: str, limit: int, window_seconds: int, now: float | None = None) -> None:
        self._fallback.enforce(action, key, limit, window_seconds, now=now)

    async def enforce_async(
        self,
        action: str,
        key: str,
        limit: int,
        window_seconds: int,
        now: float | None = None,
    ) -> None:
        if limit <= 0 or window_seconds <= 0:
            raise ValueError("Rate limit configuration must be positive")

        if not IS_PRODUCTION:
            self._fallback.enforce(action, key, limit, window_seconds, now=now)
            return

        await self._ensure_indexes()
        current_time = now if now is not None else time()
        bucket_id = f"{action}:{key}"
        cutoff = current_time - window_seconds
        expires_at = datetime.fromtimestamp(current_time + window_seconds, tz=timezone.utc)

        updated = await db.rate_limits.find_one_and_update(
            {"_id": bucket_id},
            [
                {
                    "$set": {
                        "action": action,
                        "key": key,
                        "hits": {
                            "$filter": {
                                "input": {"$ifNull": ["$hits", []]},
                                "as": "hit",
                                "cond": {"$gt": ["$$hit", cutoff]},
                            }
                        },
                    }
                },
                {
                    "$set": {
                        "hits": {"$concatArrays": ["$hits", [current_time]]},
                        "expires_at": expires_at,
                    }
                },
            ],
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )

        hits = updated.get("hits", []) if updated else []
        if len(hits) > limit:
            raise HTTPException(status_code=429, detail="Rate limit exceeded")


def resolve_request_identity(request: Request | None, fallback: str) -> str:
    if request is None:
        return fallback

    forwarded_for = request.headers.get("x-forwarded-for")
    if TRUST_PROXY_HEADERS and forwarded_for:
        return forwarded_for.split(",")[0].strip()

    if request.client and request.client.host:
        return request.client.host

    return fallback


rate_limiter = MongoRateLimiter()
