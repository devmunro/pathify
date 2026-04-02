from fastapi import APIRouter, HTTPException
from google.oauth2 import id_token
from google.auth.transport import requests
from schemas.auth import GoogleLoginSchema
from schemas.user import UserOut
from db import db
from utils.jwt_utils import create_jwt
from datetime import datetime, timezone
from core.config import GOOGLE_CLIENT_IDS
from bson import ObjectId

router = APIRouter()
print("Auth router loaded")


def _verify_google_id_token(token: str) -> dict:
    idinfo = id_token.verify_oauth2_token(token, requests.Request())
    audience = idinfo.get("aud")

    if audience not in GOOGLE_CLIENT_IDS:
        raise ValueError(f"Unexpected Google token audience: {audience}")

    return idinfo

@router.post("/login/dev", response_model=dict)
async def dev_login(data: dict):
    """
    Developer bypass login for testing.
    """
    try:
        email = data.get("email", "tester@pathify.com")
        print(f"[AUTH] Dev Login Attempt for: {email}")
        
        now_utc = datetime.now(timezone.utc)
        
        # Unified User Logic: Find or Create
        existing_user = await db.users.find_one({"email": email})
        
        if not existing_user:
            user_data = {
                "email": email,
                "name": "Dev User",
                "provider": "dev",
                "units": "metric",
                "bio": "Developer mode active.",
                "created_at": now_utc,
                "last_login": now_utc,
                "is_active": True
            }
            result = await db.users.insert_one(user_data)
            user_id = result.inserted_id
            user_doc = await db.users.find_one({"_id": user_id})
        else:
            await db.users.update_one(
                {"_id": existing_user["_id"]},
                {"$set": {"last_login": now_utc}}
            )
            user_doc = existing_user

        token, _ = create_jwt(str(user_doc["_id"]), email)
        return {
            "access_token": token,
            "user": UserOut(
                id=str(user_doc["_id"]),
                email=user_doc["email"],
                name=user_doc.get("name", "User"),
                profile_picture=user_doc.get("profile_picture"),
                bio=user_doc.get("bio"),
                location=user_doc.get("location"),
                units=user_doc.get("units", "metric"),
                created_at=user_doc["created_at"],
                last_login=now_utc,
                provider=user_doc.get("provider", "dev")
            )
        }
    except Exception as e:
        import traceback
        print(f"❌ ERROR in dev_login: {e}")
        traceback.print_exc()
        raise HTTPException(
            status_code=500, 
            detail=f"Internal Server Error: {str(e)}"
        )

@router.post("/login/google", response_model=dict)
async def google_login(data: GoogleLoginSchema):
    """
    Log in or register a user with Google OAuth.
    """
    try:
        try:
            idinfo = _verify_google_id_token(data.id_token)
            email = idinfo["email"]
            name = idinfo.get("name", "Google User")
            google_id = idinfo["sub"]
            profile_picture = idinfo.get("picture", None)
        except ValueError as exc:
            print(f"[AUTH] Invalid Google token: {exc}")
            raise HTTPException(status_code=400, detail="Invalid Google token")

        now_utc = datetime.now(timezone.utc)

        # Check for existing user by email (Unified Auth)
        existing_user = await db.users.find_one({"email": email})
        
        if not existing_user:
            user_data = {
                "google_id": google_id,
                "email": email,
                "name": name,
                "profile_picture": profile_picture,
                "provider": "google",
                "units": "metric",
                "created_at": now_utc,
                "last_login": now_utc,
                "is_active": True
            }
            result = await db.users.insert_one(user_data)
            user_id = result.inserted_id
        else:
            update_fields = {"last_login": now_utc}
            # Update google_id if wasn't set before (link account)
            if not existing_user.get("google_id"):
                update_fields["google_id"] = google_id
                update_fields["provider"] = "google"
                
            await db.users.update_one(
                {"_id": existing_user["_id"]},
                {"$set": update_fields}
            )
            user_id = existing_user["_id"]

        user_doc = await db.users.find_one({"_id": user_id})
        token, _ = create_jwt(str(user_doc["_id"]), email)

        return {
            "access_token": token,
            "user": UserOut(
                id=str(user_doc["_id"]),
                email=user_doc["email"],
                name=user_doc["name"],
                profile_picture=user_doc.get("profile_picture"),
                bio=user_doc.get("bio"),
                location=user_doc.get("location"),
                units=user_doc.get("units", "metric"),
                created_at=user_doc["created_at"],
                last_login=now_utc,
                provider=user_doc.get("provider", "google")
            )
        }
    except Exception as e:
        import traceback
        if not isinstance(e, HTTPException):
            print(f"❌ ERROR in google_login: {e}")
            traceback.print_exc()
            raise HTTPException(
                status_code=500, 
                detail=f"Internal Server Error: {str(e)}"
            )
        raise e
