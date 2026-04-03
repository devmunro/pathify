from fastapi import HTTPException


def ensure_editor_access(user_doc: dict) -> dict:
    if user_doc.get("role") not in {"editor", "admin"}:
        raise HTTPException(status_code=403, detail="Editor access required")
    return user_doc
