from fastapi import HTTPException

from core.config import (
    ALLOWED_HOSTS,
    API_DOCS_ENABLED,
    AUTH_RATE_LIMIT_ATTEMPTS,
    AUTH_RATE_LIMIT_WINDOW_SECONDS,
    CORS_ALLOWED_ORIGINS,
    DEV_AUTH_ENABLED,
    EDITOR_WRITE_RATE_LIMIT_ATTEMPTS,
    EDITOR_WRITE_RATE_LIMIT_WINDOW_SECONDS,
    GOOGLE_CLIENT_IDS,
    IS_PRODUCTION,
    JWT_SECRET,
    LOCAL_EMAIL_AUTH_ENABLED,
    LIVE_CHEER_RATE_LIMIT_ATTEMPTS,
    LIVE_CHEER_RATE_LIMIT_WINDOW_SECONDS,
    MONGODB_URI,
    PUBLIC_SHARE_BASE_URL,
)


def validate_runtime_config() -> None:
    """
    Fail fast on unsafe or incomplete production configuration.
    """
    if not JWT_SECRET:
        raise RuntimeError("JWT_SECRET must be configured")

    if not MONGODB_URI:
        raise RuntimeError("MONGODB_URI must be configured")

    if not GOOGLE_CLIENT_IDS and not (LOCAL_EMAIL_AUTH_ENABLED and not IS_PRODUCTION):
        raise RuntimeError("At least one Google client ID or explicit private-preview email auth must be configured")

    if AUTH_RATE_LIMIT_ATTEMPTS <= 0 or AUTH_RATE_LIMIT_WINDOW_SECONDS <= 0:
        raise RuntimeError("Auth rate limit configuration must be positive")

    if EDITOR_WRITE_RATE_LIMIT_ATTEMPTS <= 0 or EDITOR_WRITE_RATE_LIMIT_WINDOW_SECONDS <= 0:
        raise RuntimeError("Editor write rate limit configuration must be positive")
    if LIVE_CHEER_RATE_LIMIT_ATTEMPTS <= 0 or LIVE_CHEER_RATE_LIMIT_WINDOW_SECONDS <= 0:
        raise RuntimeError("Live cheer rate limit configuration must be positive")

    if IS_PRODUCTION:
        if LOCAL_EMAIL_AUTH_ENABLED:
            raise RuntimeError("Local email/password is a private-preview feature until email ownership is verified")
        if DEV_AUTH_ENABLED:
            raise RuntimeError("DEV_AUTH_ENABLED must be false in production")
        if not CORS_ALLOWED_ORIGINS:
            raise RuntimeError("CORS_ALLOWED_ORIGINS must be set in production")
        if any("localhost" in origin or "127.0.0.1" in origin for origin in CORS_ALLOWED_ORIGINS):
            raise RuntimeError("CORS_ALLOWED_ORIGINS must not include localhost in production")
        if API_DOCS_ENABLED:
            raise RuntimeError("API_DOCS_ENABLED must be false in production")
        if not ALLOWED_HOSTS:
            raise RuntimeError("ALLOWED_HOSTS must be set in production")
        if "*" in ALLOWED_HOSTS:
            raise RuntimeError("ALLOWED_HOSTS must not contain wildcard in production")
        if not PUBLIC_SHARE_BASE_URL:
            raise RuntimeError("PUBLIC_SHARE_BASE_URL must be set in production")
