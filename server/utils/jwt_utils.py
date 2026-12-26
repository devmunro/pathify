from datetime import datetime, timedelta, timezone

import jwt
from bson import ObjectId
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from core.config import JWT_ALGORITHM, JWT_SECRET
from db import db
from services.permissions import ensure_editor_access

# Security scheme for Swagger UI
bearer_scheme = HTTPBearer(auto_error=False)


def create_jwt(user_id: str, email: str, hours_valid: int = 18):
    """
    Create a JWT token valid for `hours_valid` hours.
    """
    expiration = datetime.now(timezone.utc) + timedelta(hours=hours_valid)
    token = jwt.encode(
        {
            "user_id": user_id,
            "email": email,
            "exp": int(expiration.timestamp()),
        },
        JWT_SECRET,
        algorithm=JWT_ALGORITHM,
    )
    return token, expiration


def decode_jwt(token: str):
    """
    Decode a JWT token and return the payload.
    Raises exception if invalid/expired.
    """
    return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])


async def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme)):
    """
    Dependency to get current user from JWT token.
    Works with Swagger UI Authorization lock.
    """
    if credentials is None:
        raise HTTPException(status_code=401, detail="Missing authorization header")

    token = credentials.credentials
    try:
        payload = decode_jwt(token)
        if not ObjectId.is_valid(payload.get("user_id")):
            raise HTTPException(status_code=401, detail="Invalid authenticated user")
        return {"user_id": payload["user_id"], "email": payload.get("email")}
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")


async def get_current_user_record(current_user=Depends(get_current_user)):
    """
    Resolve the authenticated user's full database record.
    """
    try:
        user_doc = await db.users.find_one({"_id": ObjectId(current_user["user_id"])})
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Invalid authenticated user") from exc

    if not user_doc:
        raise HTTPException(status_code=401, detail="Authenticated user not found")

    if user_doc.get("is_active") is False or user_doc.get("deletion_pending"):
        raise HTTPException(status_code=403, detail="Account unavailable")
    user_doc["id"] = str(user_doc["_id"])
    return user_doc


async def require_editor_user(current_user=Depends(get_current_user_record)):
    """
    Require an authenticated user with editor/admin privileges.
    """
    return ensure_editor_access(current_user)
