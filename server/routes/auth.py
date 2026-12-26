from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Request

from core.config import AUTH_RATE_LIMIT_ATTEMPTS, AUTH_RATE_LIMIT_WINDOW_SECONDS
from db import db
from schemas.auth import GoogleLoginSchema
from services.auth_service import (
    build_user_response,
    ensure_dev_auth_enabled,
    resolve_role,
    verify_google_id_token,
)
from services.observability import get_logger, log_audit_event, log_route_exception
from services.rate_limit import rate_limiter, resolve_request_identity
from utils.jwt_utils import create_jwt

router = APIRouter()
logger = get_logger(__name__)
logger.info("auth_router_loaded")


@router.post("/login/dev", response_model=dict)
async def dev_login(data: dict, request: Request = None):
    """
    Developer bypass login for testing.
    """
    try:
        ensure_dev_auth_enabled()
        email = data.get("email", "tester@pathify.com")
        requester = resolve_request_identity(request, fallback=email)
        await rate_limiter.enforce_async(
            "auth.dev_login",
            f"{requester}:{email.lower()}",
            AUTH_RATE_LIMIT_ATTEMPTS,
            AUTH_RATE_LIMIT_WINDOW_SECONDS,
        )
        logger.info("auth.dev_login_attempt email=%s", email)

        now_utc = datetime.now(timezone.utc)
        existing_user = await db.users.find_one({"email": email})
        if existing_user and (existing_user.get("is_active") is False or existing_user.get("deletion_pending")):
            raise HTTPException(status_code=403, detail="Account unavailable")

        if not existing_user:
            user_data = {
                "email": email,
                "name": "Dev User",
                "provider": "dev",
                "role": resolve_role(email, "dev"),
                "units": "metric",
                "bio": "Developer mode active.",
                "created_at": now_utc,
                "last_login": now_utc,
                "is_active": True,
            }
            result = await db.users.insert_one(user_data)
            user_doc = await db.users.find_one({"_id": result.inserted_id})
        else:
            resolved_role = resolve_role(email, "dev", existing_user.get("role"))
            await db.users.update_one(
                {"_id": existing_user["_id"]},
                {"$set": {"last_login": now_utc, "role": resolved_role}},
            )
            existing_user["role"] = resolved_role
            existing_user["last_login"] = now_utc
            user_doc = existing_user

        token, _ = create_jwt(str(user_doc["_id"]), email)
        log_audit_event(
            logger,
            "auth.dev_login",
            outcome="success",
            actor_id=str(user_doc["_id"]),
            actor_email=email,
            metadata={"provider": "dev"},
        )
        return {
            "access_token": token,
            "user": build_user_response(user_doc, last_login=now_utc, fallback_provider="dev"),
        }
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "auth.dev_login", exc)
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/login/google", response_model=dict)
async def google_login(data: GoogleLoginSchema, request: Request = None):
    """
    Log in or register a user with Google OAuth.
    """
    try:
        requester = resolve_request_identity(request, fallback="google-login")
        await rate_limiter.enforce_async(
            "auth.google_login",
            requester,
            AUTH_RATE_LIMIT_ATTEMPTS,
            AUTH_RATE_LIMIT_WINDOW_SECONDS,
        )
        try:
            idinfo = verify_google_id_token(data.id_token)
            email = idinfo["email"]
            name = idinfo.get("name", "Google User")
            google_id = idinfo["sub"]
            profile_picture = idinfo.get("picture")
        except ValueError as exc:
            logger.warning("auth.invalid_google_token error=%s", exc)
            log_audit_event(
                logger,
                "auth.google_login",
                outcome="failed_invalid_token",
                actor_email="unknown",
                metadata={"requester": requester},
            )
            raise HTTPException(status_code=400, detail="Invalid Google token")

        now_utc = datetime.now(timezone.utc)
        existing_user = await db.users.find_one({"email": email})
        if existing_user and (existing_user.get("is_active") is False or existing_user.get("deletion_pending")):
            raise HTTPException(status_code=403, detail="Account unavailable")

        if not existing_user:
            user_data = {
                "google_id": google_id,
                "email": email,
                "name": name,
                "profile_picture": profile_picture,
                "provider": "google",
                "role": "user",
                "units": "metric",
                "created_at": now_utc,
                "last_login": now_utc,
                "is_active": True,
            }
            result = await db.users.insert_one(user_data)
            user_id = result.inserted_id
        else:
            if existing_user.get("google_id") and existing_user["google_id"] != google_id:
                raise HTTPException(status_code=403, detail="Google account mismatch")
            update_fields = {"last_login": now_utc}
            if not existing_user.get("google_id"):
                update_fields["google_id"] = google_id
                update_fields["provider"] = "google"

            await db.users.update_one({"_id": existing_user["_id"]}, {"$set": update_fields})
            user_id = existing_user["_id"]

        user_doc = await db.users.find_one({"_id": user_id})
        token, _ = create_jwt(str(user_doc["_id"]), email)
        log_audit_event(
            logger,
            "auth.google_login",
            outcome="success",
            actor_id=str(user_doc["_id"]),
            actor_email=email,
            metadata={"provider": "google"},
        )
        return {
            "access_token": token,
            "user": build_user_response(user_doc, last_login=now_utc, fallback_provider="google"),
        }
    except HTTPException:
        raise
    except Exception as exc:
        log_route_exception(logger, "auth.google_login", exc)
        raise HTTPException(status_code=500, detail="Internal server error")
