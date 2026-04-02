from fastapi import APIRouter

router = APIRouter()

@router.get("/test-path", tags=["System"])
def test_path():
    """Simple health check endpoint."""
    return {"status": "ok", "version": "v1.1"}
