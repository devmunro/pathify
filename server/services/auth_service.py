from datetime import datetime, timezone

from fastapi import HTTPException
from google.auth.transport import requests
from google.oauth2 import id_token

from core.config import DEV_AUTH_ENABLED, DEV_EDITOR_EMAILS, GOOGLE_CLIENT_IDS


def verify_google_id_token(token: str) -> dict:
    idinfo = id_token.verify_oauth2_token(token, requests.Request())
    audience = idinfo.get("aud")

    if audience not in GOOGLE_CLIENT_IDS:
        raise ValueError(f"Unexpected Google token audience: {audience}")
    if idinfo.get("email_verified") is not True:
        raise ValueError("Google account email is not verified")

    return idinfo


def resolve_role(email: str, provider: str, existing_role: str | None = None) -> str:
    if existing_role:
        return existing_role
    if provider == "dev" and email in DEV_EDITOR_EMAILS:
        return "editor"
    return "user"


def ensure_dev_auth_enabled() -> None:
    if not DEV_AUTH_ENABLED:
        raise HTTPException(status_code=403, detail="Developer login is disabled")


def build_user_response(user_doc: dict, *, last_login=None, fallback_provider: str = "user"):
    from schemas.user import UserOut, normalize_unit_system

    return UserOut(
        id=str(user_doc["_id"]),
        email=user_doc["email"],
        name=user_doc.get("name", "User"),
        profile_picture=user_doc.get("profile_picture"),
        bio=user_doc.get("bio"),
        location=user_doc.get("location"),
        units=normalize_unit_system(user_doc.get("units")),
        role=user_doc.get("role", "user"),
        created_at=user_doc["created_at"],
        last_login=last_login or user_doc.get("last_login") or datetime.now(timezone.utc),
        email_verified=user_doc.get("email_verified") is True,
        provider=user_doc.get("provider", fallback_provider),
    )
