from fastapi import APIRouter, HTTPException

from core.config import APP_ENV, APP_VERSION
from db import db
from services.observability import get_logger, log_route_exception
from services.startup_validation import validate_runtime_config

router = APIRouter()
logger = get_logger(__name__)


@router.get("/healthz", tags=["System"])
def healthz():
    """Simple liveness endpoint."""
    return {"status": "ok", "version": APP_VERSION, "environment": APP_ENV}


@router.get("/readyz", tags=["System"])
async def readyz():
    """Readiness endpoint with config and database checks."""
    try:
        validate_runtime_config()
        await db.command("ping")
        return {"status": "ready", "version": APP_VERSION, "environment": APP_ENV}
    except Exception as exc:
        log_route_exception(logger, "system.readyz", exc)
        raise HTTPException(status_code=503, detail=f"Service not ready: {exc}")


@router.get("/test-path", tags=["System"])
def test_path():
    """Backward-compatible simple system check endpoint."""
    return {"status": "ok", "version": APP_VERSION}
