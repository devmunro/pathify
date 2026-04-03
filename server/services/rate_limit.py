from collections import defaultdict, deque
from time import time

from fastapi import HTTPException, Request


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


def resolve_request_identity(request: Request | None, fallback: str) -> str:
    if request is None:
        return fallback

    forwarded_for = request.headers.get("x-forwarded-for")
    if forwarded_for:
        return forwarded_for.split(",")[0].strip()

    if request.client and request.client.host:
        return request.client.host

    return fallback


rate_limiter = InMemoryRateLimiter()
