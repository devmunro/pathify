import os
from pathlib import Path
from uuid import UUID, uuid4

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler
import asyncio
from contextlib import suppress
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse, JSONResponse

from core.config import ALLOWED_HOSTS, API_DOCS_ENABLED, CORS_ALLOWED_ORIGINS, MAX_REQUEST_BODY_BYTES
from db import db
from routes.auth import router as auth_router
from routes.editor import router as editor_router
from routes.health import router as health_router
from routes.hikes import router as hike_router
from routes.user import router as user_router
from services.account_data import router as account_router, deletion_worker
from services.observability import configure_logging, get_logger
from services.startup_validation import validate_runtime_config

configure_logging()
logger = get_logger(__name__)

app = FastAPI(
    title="Pathify Backend",
    description="API for tracking hikes, recording GPS paths, and managing user authentication.",
    docs_url="/docs" if API_DOCS_ENABLED else None,
    redoc_url="/redoc" if API_DOCS_ENABLED else None,
    openapi_url="/openapi.json" if API_DOCS_ENABLED else None,
)

if ALLOWED_HOSTS and ALLOWED_HOSTS != ["*"]:
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=ALLOWED_HOSTS)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def request_logging_middleware(request: Request, call_next):
    request_id = request.headers.get("x-request-id", str(uuid4()))
    request.state.request_id = request_id

    # 1. Enforce body size limits on raw stream (to catch chunked bypass)
    body_bytes = bytearray()
    try:
        async for chunk in request.stream():
            body_bytes.extend(chunk)
            if len(body_bytes) > MAX_REQUEST_BODY_BYTES:
                return JSONResponse(status_code=413, content={"detail": "Request body too large"})
    except Exception as exc:
        logger.error("Error reading request stream request_id=%s error=%s", request_id, exc)
        return JSONResponse(status_code=400, content={"detail": "Bad request"})

    # BaseHTTPMiddleware binds a cached receive wrapper before dispatch. Once
    # request.stream() is consumed it will otherwise send an empty body to the
    # downstream router, making every JSON command fail as a spurious 422.
    request._body = bytes(body_bytes)

    # 2. Enforce query parameter validation
    if request.query_params:
        from starlette.routing import Match

        def find_route(routes, scope):
            for r in routes:
                match, child_scope = r.matches(scope)
                if match == Match.FULL:
                    return r
                elif match == Match.PARTIAL and hasattr(r, "routes"):
                    sub_r = find_route(r.routes, child_scope)
                    if sub_r:
                        return sub_r
            return None

        route = find_route(request.app.routes, request.scope)
        if route and hasattr(route, "dependant") and route.dependant:
            allowed_params = {q.name for q in route.dependant.query_params}
            extra_params = set(request.query_params.keys()) - allowed_params
            if extra_params:
                return JSONResponse(
                    status_code=422,
                    content={"detail": f"Unknown query parameter(s): {', '.join(extra_params)}"}
                )

    logger.info(
        "request.started request_id=%s method=%s path=%s",
        request_id,
        request.method,
        _log_path(request),
    )
    response = await call_next(request)
    response.headers["x-request-id"] = request_id
    logger.info(
        "request.completed request_id=%s method=%s path=%s status=%s",
        request_id,
        request.method,
        _log_path(request),
        response.status_code,
    )
    return response


def _log_path(request: Request) -> str:
    return "/hike/live/[REDACTED]" if "/live/" in request.url.path else request.url.path


_LIVE_HEADERS = {
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
}


@app.middleware("http")
async def live_privacy_headers(request: Request, call_next):
    response = await call_next(request)
    if "/live/" in request.url.path:
        response.headers.update(_LIVE_HEADERS)
    if request.url.path.startswith("/auth/"):
        response.headers["Cache-Control"] = "no-store"
        response.headers["Referrer-Policy"] = "no-referrer"
    return response


@app.get("/live/{share_id}", include_in_schema=False)
async def live_page(share_id: UUID):
    return FileResponse(Path(__file__).with_name("live.html"), headers={
        "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
    })


@app.get("/viewer.js", include_in_schema=False)
async def viewer_script():
    return FileResponse(Path(__file__).with_name("viewer.js"), media_type="text/javascript")


@app.exception_handler(RequestValidationError)
async def redact_auth_validation_error(request: Request, exc: RequestValidationError):
    # Default Pydantic validation output may include raw rejected passwords or tokens.
    if request.url.path.startswith("/auth/"):
        return JSONResponse(status_code=422, content={"detail": "Check the authentication fields and try again."})
    return await request_validation_exception_handler(request, exc)


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    request_id = getattr(request.state, "request_id", "n/a")
    logger.warning(
        "request.http_error request_id=%s method=%s path=%s status=%s detail=%s",
        request_id,
        request.method,
        _log_path(request),
        exc.status_code,
        exc.detail,
    )
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail, "request_id": request_id},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    request_id = getattr(request.state, "request_id", "n/a")
    logger.error(
        "request.unhandled_error request_id=%s method=%s path=%s error=%s",
        request_id,
        request.method,
        _log_path(request),
        exc,
    )
    return JSONResponse(
        status_code=500,
        headers=_LIVE_HEADERS if "/live/" in request.url.path else None,
        content={"detail": "Internal server error", "request_id": request_id},
    )


@app.get("/", summary="Welcome message", tags=["General"])
def hello():
    """Simple welcome message for the API."""
    return {"message": "Welcome to the Pathify API"}


app.include_router(account_router, prefix="/users", tags=["Account data"])
app.include_router(auth_router, prefix="/auth", tags=["Authentication"])
app.include_router(hike_router, prefix="/hike", tags=["Hikes"])
app.include_router(user_router, prefix="/users", tags=["Users"])
app.include_router(editor_router, prefix="/editor", tags=["Featured Hikes"])
app.include_router(health_router, tags=["System"])


@app.on_event("startup")
async def startup_db_client():
    validate_runtime_config()
    from services.database_migrations import apply_database_schema
    await apply_database_schema(db)
    logger.info("startup.indices_verified")
    app.state.deletion_worker = asyncio.create_task(deletion_worker())


@app.on_event("shutdown")
async def stop_cleanup():
    worker = getattr(app.state, "deletion_worker", None)
    if worker:
        worker.cancel()
        with suppress(asyncio.CancelledError):
            await worker


if __name__ == "__main__":
    port = int(os.getenv("PORT", 8000))
    uvicorn.run(app, host="0.0.0.0", port=port)
