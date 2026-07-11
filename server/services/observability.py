import logging
from json import dumps
import re


REDACTED = "[REDACTED]"
SENSITIVE_KEY_PATTERN = re.compile(
    r"(?:authorization|capability|email|location|coordinate|latitude|longitude|(?:^|[_-])(?:lat|lng)(?:$|[_-])|token|url|uri|path|route|share[_-]?id|endpoint)",
    re.IGNORECASE,
)
URL_PATTERN = re.compile(r"https?://\S+", re.IGNORECASE)
EMAIL_PATTERN = re.compile(r"\b[^\s@]+@[^\s@]+\.[^\s@]+\b")
COORDINATE_PATTERN = re.compile(r"\b-?\d{1,3}\.\d+\s*,\s*-?\d{1,3}\.\d+\b")
BEARER_TOKEN_PATTERN = re.compile(r"\bBearer\s+\S+", re.IGNORECASE)
CAPABILITY_PATH_PATTERN = re.compile(r"(/live/)[^/\s\?&]+", re.IGNORECASE)


def is_coordinate_array(value) -> bool:
    if isinstance(value, (list, tuple)):
        if len(value) in (2, 3) and all(isinstance(x, (int, float)) for x in value):
            return True
        if len(value) > 0 and all(is_coordinate_array(x) for x in value):
            return True
    return False


def redact_log_value(value):
    if isinstance(value, BaseException):
        return REDACTED
    if is_coordinate_array(value):
        return REDACTED
    if isinstance(value, dict):
        return {
            key: REDACTED if SENSITIVE_KEY_PATTERN.search(str(key)) else redact_log_value(item)
            for key, item in value.items()
        }
    if type(value) is list:
        return [redact_log_value(item) for item in value]
    if type(value) is tuple:
        return tuple(redact_log_value(item) for item in value)
    if type(value) is set:
        return {redact_log_value(item) for item in value}
    if isinstance(value, str):
        value = URL_PATTERN.sub(REDACTED, value)
        value = EMAIL_PATTERN.sub(REDACTED, value)
        value = COORDINATE_PATTERN.sub(REDACTED, value)
        value = CAPABILITY_PATH_PATTERN.sub(r"\1" + REDACTED, value)
        return BEARER_TOKEN_PATTERN.sub(REDACTED, value)
    if isinstance(value, (int, float, bool)) or value is None:
        return value
    return REDACTED


class SensitiveDataRedactionFilter(logging.Filter):
    """Remove private data from every backend log record before it is rendered."""

    def filter(self, record: logging.LogRecord) -> bool:
        record.msg = redact_log_value(record.msg)
        if isinstance(record.args, dict):
            record.args = redact_log_value(record.args)
        elif record.args:
            record.args = tuple(redact_log_value(value) for value in record.args)
        # Tracebacks can contain request payloads and exception messages, so omit them from general logs.
        record.exc_info = None
        record.exc_text = None
        return True


def configure_logging() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    for logger_name in ("", "uvicorn", "uvicorn.access", "uvicorn.error"):
        target_logger = logging.getLogger(logger_name)
        if not any(isinstance(log_filter, SensitiveDataRedactionFilter) for log_filter in target_logger.filters):
            target_logger.addFilter(SensitiveDataRedactionFilter())
        for handler in target_logger.handlers:
            if not any(isinstance(log_filter, SensitiveDataRedactionFilter) for log_filter in handler.filters):
                handler.addFilter(SensitiveDataRedactionFilter())


def get_logger(name: str) -> logging.Logger:
    return logging.getLogger(name)


def log_route_exception(logger: logging.Logger, route_name: str, exc: Exception) -> None:
    logger.error("route_error route=%s error=%s", route_name, exc)


def log_audit_event(
    logger: logging.Logger,
    event_name: str,
    *,
    outcome: str,
    actor_id: str | None = None,
    actor_email: str | None = None,
    target: str | None = None,
    metadata: dict | None = None,
) -> None:
    logger.info(
        "audit_event event=%s outcome=%s actor_id=%s actor_email=%s target=%s metadata=%s",
        event_name,
        outcome,
        actor_id or "n/a",
        actor_email or "n/a",
        target or "n/a",
        dumps(metadata or {}, sort_keys=True),
    )
