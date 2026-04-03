from bson import ObjectId
from fastapi import HTTPException


def parse_object_id(value: str, detail: str) -> ObjectId:
    if not ObjectId.is_valid(value):
        raise HTTPException(status_code=400, detail=detail)
    return ObjectId(value)


def resolve_current_user_id(current_user: dict) -> ObjectId:
    if "_id" in current_user and isinstance(current_user["_id"], ObjectId):
        return current_user["_id"]

    raw_id = current_user.get("user_id") or current_user.get("id")
    if not raw_id:
        raise HTTPException(status_code=401, detail="Invalid authenticated user")

    return parse_object_id(str(raw_id), "Invalid authenticated user")
