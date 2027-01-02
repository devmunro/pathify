import os
from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()


def _parse_csv_env(name: str) -> list[str]:
    value = os.getenv(name, "")
    return [item.strip() for item in value.split(",") if item.strip()]


def _parse_bool_env(name: str, default: bool = False) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _parse_int_env(name: str, default: int) -> int:
    value = os.getenv(name)
    if value is None or not value.strip():
        return default
    return int(value.strip())


APP_ENV = os.getenv("APP_ENV", "development").strip().lower()
IS_PRODUCTION = APP_ENV == "production"
APP_VERSION = os.getenv("APP_VERSION", "v1.1")

# MongoDB
MONGODB_URI = os.getenv("MONGODB_URI")
if not MONGODB_URI:
    print("CRITICAL: MONGODB_URI is missing from environment variables!")

# Google OAuth
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID")
if not GOOGLE_CLIENT_ID:
    print("WARNING: GOOGLE_CLIENT_ID is missing from environment variables!")

GOOGLE_CLIENT_IDS = list(
    dict.fromkeys(
        [
            *([GOOGLE_CLIENT_ID] if GOOGLE_CLIENT_ID else []),
            os.getenv("GOOGLE_ANDROID_CLIENT_ID", "").strip(),
            *_parse_csv_env("GOOGLE_CLIENT_IDS"),
        ]
    )
)
if not GOOGLE_CLIENT_IDS:
    print("WARNING: No Google client IDs configured. Google auth will fail.")

DEV_EDITOR_EMAILS = _parse_csv_env("DEV_EDITOR_EMAILS") or ["tester@pathify.com"]
DEV_AUTH_ENABLED = _parse_bool_env("DEV_AUTH_ENABLED", default=not IS_PRODUCTION)
API_DOCS_ENABLED = _parse_bool_env("API_DOCS_ENABLED", default=not IS_PRODUCTION)
AUTH_RATE_LIMIT_ATTEMPTS = _parse_int_env("AUTH_RATE_LIMIT_ATTEMPTS", 10)
AUTH_RATE_LIMIT_WINDOW_SECONDS = _parse_int_env("AUTH_RATE_LIMIT_WINDOW_SECONDS", 60)
EDITOR_WRITE_RATE_LIMIT_ATTEMPTS = _parse_int_env("EDITOR_WRITE_RATE_LIMIT_ATTEMPTS", 20)
EDITOR_WRITE_RATE_LIMIT_WINDOW_SECONDS = _parse_int_env("EDITOR_WRITE_RATE_LIMIT_WINDOW_SECONDS", 300)
LIVE_CHEER_RATE_LIMIT_ATTEMPTS = _parse_int_env("LIVE_CHEER_RATE_LIMIT_ATTEMPTS", 12)
LIVE_CHEER_RATE_LIMIT_WINDOW_SECONDS = _parse_int_env("LIVE_CHEER_RATE_LIMIT_WINDOW_SECONDS", 60)
USER_PLANNED_ROUTES_LIMIT = _parse_int_env("USER_PLANNED_ROUTES_LIMIT", 10)
USER_FAVOURITES_LIMIT = _parse_int_env("USER_FAVOURITES_LIMIT", 10)
ACTIVITY_FEED_LIMIT = _parse_int_env("ACTIVITY_FEED_LIMIT", 5)
EDITOR_NEARBY_LIMIT = _parse_int_env("EDITOR_NEARBY_LIMIT", 5)
MAX_REQUEST_BODY_BYTES = _parse_int_env("MAX_REQUEST_BODY_BYTES", 1_048_576)
PUBLIC_SHARE_BASE_URL = os.getenv("PUBLIC_SHARE_BASE_URL", "").strip().rstrip("/")
TRUST_PROXY_HEADERS = _parse_bool_env("TRUST_PROXY_HEADERS", default=False)

# CORS
CORS_ALLOWED_ORIGINS = _parse_csv_env("CORS_ALLOWED_ORIGINS")
if not CORS_ALLOWED_ORIGINS and not IS_PRODUCTION:
    CORS_ALLOWED_ORIGINS = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8081",
        "http://127.0.0.1:8081",
        "http://localhost:19006",
        "http://127.0.0.1:19006",
    ]

ALLOWED_HOSTS = _parse_csv_env("ALLOWED_HOSTS")
if not ALLOWED_HOSTS:
    ALLOWED_HOSTS = ["*"] if not IS_PRODUCTION else []

# JWT
JWT_SECRET = os.getenv("JWT_SECRET")
if not JWT_SECRET:
    print("CRITICAL: JWT_SECRET is missing from environment variables! Auth will fail.")

JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")

# Email/password is intentionally limited to development and private preview
# until verified email ownership and recovery are implemented.
LOCAL_EMAIL_AUTH_ENABLED = _parse_bool_env(
    "LOCAL_EMAIL_AUTH_ENABLED", default=False
)
