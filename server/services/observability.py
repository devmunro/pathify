import logging
from json import dumps


def configure_logging() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )


def get_logger(name: str) -> logging.Logger:
    return logging.getLogger(name)


def log_route_exception(logger: logging.Logger, route_name: str, exc: Exception) -> None:
    logger.exception("route_error route=%s error=%s", route_name, exc)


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
