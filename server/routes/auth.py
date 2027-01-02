from datetime import datetime, timezone
from hashlib import sha256
from hmac import compare_digest

from fastapi import APIRouter, HTTPException, Request
from pymongo.errors import DuplicateKeyError

from core.config import AUTH_RATE_LIMIT_ATTEMPTS, AUTH_RATE_LIMIT_WINDOW_SECONDS, GOOGLE_CLIENT_IDS, IS_PRODUCTION, LOCAL_EMAIL_AUTH_ENABLED
from db import db
from schemas.auth import GoogleLoginSchema, EmailLoginSchema, EmailRegistrationSchema
from services.auth_service import (
    build_user_response,
    ensure_dev_auth_enabled,
    resolve_role,
    verify_google_id_token,
)
from services.observability import get_logger, log_audit_event, log_route_exception
from services.rate_limit import rate_limiter, resolve_request_identity
from utils.jwt_utils import create_jwt
from services.password_auth import (
    ensure_local_email_enabled, find_email_owner, hash_password, normalize_email, verify_password,
)

router = APIRouter()
logger = get_logger(__name__)
logger.info("auth_router_loaded")


@router.get("/providers")
async def available_providers():
    """Public capabilities only, accurately labelled for private tests."""
    local = LOCAL_EMAIL_AUTH_ENABLED and not IS_PRODUCTION
    return {"email": local, "registration": local, "email_verification": False, "google": bool(GOOGLE_CLIENT_IDS)}


async def _enforce_email_limits(request, email, operation):
    requester = resolve_request_identity(request, fallback="email-auth")
    for key in (f"ip:{requester}", f"account:{email}"):
        await rate_limiter.enforce_async(
            operation, key, AUTH_RATE_LIMIT_ATTEMPTS, AUTH_RATE_LIMIT_WINDOW_SECONDS,
        )


@router.post("/register/email", status_code=201)
async def register_email(data: EmailRegistrationSchema, request: Request = None):
    """Private-test registration. Never assert that the email is verified."""
    ensure_local_email_enabled()
    email = normalize_email(str(data.email))
    try:
        await _enforce_email_limits(request, email, "auth.email_registration")
        # Hash even for an existing address to avoid revealing account existence.
        credential = await hash_password(data.password.get_secret_value())
        if not await find_email_owner(db.users, email):
            now = datetime.now(timezone.utc)
            try:
                await db.users.insert_one({
                    "email": email, "email_canonical": email,
                    "email_verified": False, "name": data.name, "password_hash": credential,
                    "provider": "local", "role": "user", "units": "metric",
                    "created_at": now, "last_login": now, "is_active": True,
                })
            except DuplicateKeyError:
                # The unique canonical-email index also guards concurrent requests.
                pass
        # Deliberately identical for new and pre-existing addresses. No auto-session.
        return {"status": "registration_complete", "email_verified": False}
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("auth.email_registration_error type=%s", type(exc).__name__)
        raise HTTPException(status_code=500, detail="Registration could not be completed")


@router.post("/login/email", response_model=dict)
async def email_login(data: EmailLoginSchema, request: Request = None):
    ensure_local_email_enabled()
    email = normalize_email(str(data.email))
    try:
        await _enforce_email_limits(request, email, "auth.email_login")
        user_doc = await find_email_owner(db.users, email)
        eligible = bool(user_doc and user_doc.get("provider") == "local"
            and user_doc.get("is_active") is not False and not user_doc.get("deletion_pending"))
        stored_hash = user_doc.get("password_hash") if eligible else None
        matches = await verify_password(data.password.get_secret_value(), stored_hash)
        if not eligible or not matches:
            raise HTTPException(status_code=401, detail="Sign-in failed. Check your credentials.")
        now = datetime.now(timezone.utc)
        result = await db.users.update_one(
            {"_id": user_doc["_id"], "provider": "local", "is_active": {"$ne": False},
             "deletion_pending": {"$ne": True}, "password_hash": stored_hash},
            {"$set": {"last_login": now}},
        )
        if result.matched_count != 1:
            raise HTTPException(status_code=401, detail="Sign-in failed. Check your credentials.")
        token, _ = create_jwt(str(user_doc["_id"]), user_doc["email"])
        return {
            "access_token": token,
            "user": build_user_response({**user_doc, "email_verified": False}, last_login=now, fallback_provider="local"),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("auth.email_login_error type=%s", type(exc).__name__)
        raise HTTPException(status_code=500, detail="Sign-in could not be completed")


@router.post("/login/dev", response_model=dict)
async def dev_login(data: dict, request: Request = None):
    """
    Developer bypass login for testing.
    """
    try:
        ensure_dev_auth_enabled()
        email = normalize_email(data.get("email", "tester@pathify.com"))
        requester = resolve_request_identity(request, fallback=email)
        await rate_limiter.enforce_async(
            "auth.dev_login",
            f"{requester}:{email.lower()}",
            AUTH_RATE_LIMIT_ATTEMPTS,
            AUTH_RATE_LIMIT_WINDOW_SECONDS,
        )
        logger.info("auth.dev_login_attempt email=%s", email)

        now_utc = datetime.now(timezone.utc)
        existing_user = await find_email_owner(db.users, email)
        if existing_user and (
            existing_user.get("provider") != "dev" or existing_user.get("is_active") is False
            or existing_user.get("deletion_pending")
        ):
            raise HTTPException(status_code=403, detail="Account unavailable")

        if not existing_user:
            user_data = {
                "email": email,
                "email_canonical": email,
                "email_verified": False,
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
            email = normalize_email(idinfo["email"])
            name = idinfo.get("name", "Google User")
            google_id = idinfo["sub"]
            profile_picture = idinfo.get("picture")
            if data.nonce:
                expected_nonce = sha256(data.nonce.encode("utf-8")).hexdigest()
                actual_nonce = idinfo.get("nonce")
                if not isinstance(actual_nonce, str) or not compare_digest(actual_nonce, expected_nonce):
                    raise ValueError("Google token nonce did not match the sign-in attempt")
        except ValueError as exc:
            logger.warning("auth.invalid_google_token type=%s", type(exc).__name__)
            log_audit_event(
                logger,
                "auth.google_login",
                outcome="failed_invalid_token",
                actor_email="unknown",
                metadata={"requester": requester},
            )
            raise HTTPException(status_code=400, detail="Invalid Google token")

        now_utc = datetime.now(timezone.utc)
        existing_user = await db.users.find_one({"google_id": google_id})
        # A verified Google address alone must never claim an existing account,
        # especially an unverified preview email/password account.
        email_owner = await find_email_owner(db.users, email)
        if existing_user:
            if (
                existing_user.get("provider") != "google"
                or normalize_email(existing_user["email"]) != email
                or existing_user.get("is_active") is False
                or existing_user.get("deletion_pending")
                or (email_owner and email_owner["_id"] != existing_user["_id"])
            ):
                raise HTTPException(status_code=403, detail="Account identity requires verification.")
            update_fields = {"last_login": now_utc, "email_verified": True}
            result = await db.users.update_one(
                {"_id": existing_user["_id"], "google_id": google_id,
                 "is_active": {"$ne": False}, "deletion_pending": {"$ne": True}}, {"$set": update_fields},
            )
            if result.matched_count != 1:
                raise HTTPException(status_code=403, detail="Account unavailable")
            user_id = existing_user["_id"]
        elif email_owner:
            raise HTTPException(status_code=403, detail="Use your original sign-in method to verify this account.")
        else:
            user_data = {
                "google_id": google_id,
                "email": email,
                "email_canonical": email,
                "email_verified": True,
                "name": name,
                "profile_picture": profile_picture,
                "provider": "google",
                "role": "user",
                "units": "metric",
                "created_at": now_utc,
                "last_login": now_utc,
                "is_active": True,
            }
            try:
                result = await db.users.insert_one(user_data)
                user_id = result.inserted_id
            except DuplicateKeyError:
                raise HTTPException(status_code=409, detail="Account identity changed. Sign in again.") from None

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
