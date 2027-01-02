"""Password credentials for Pathify's private preview only.

PBKDF2-HMAC-SHA-256 with per-account 128-bit random salt and 600,000 iterations
(the OWASP baseline when PBKDF2 is selected). Hashing is performed off the event
loop. Credentials are never stored or logged in plaintext.
"""
import asyncio
import base64
import hashlib
import hmac
import re
import secrets

from fastapi import HTTPException

from core.config import IS_PRODUCTION, LOCAL_EMAIL_AUTH_ENABLED

ITERATIONS = 600_000
# Missing/non-password accounts incur the same KDF cost as a wrong password.
DUMMY_SALT = bytes.fromhex("be4e42b4291368ab45decc0a97b65be1")
DUMMY_DIGEST = b"\x00" * 32
MAX_PASSWORD_BYTES = 4096


def normalize_email(email: str) -> str:
    return email.strip().casefold()


def ensure_local_email_enabled() -> None:
    if IS_PRODUCTION or not LOCAL_EMAIL_AUTH_ENABLED:
        raise HTTPException(status_code=503, detail="Email sign-in is available only in the private preview.")


async def find_email_owner(users, email: str):
    """Check both new canonical identities and existing unmodified legacy rows."""
    return (
        await users.find_one({"email_canonical": email})
        or await users.find_one({"email": email})
        or await users.find_one({"email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}})
    )


def _derive(password: str, salt: bytes) -> bytes:
    encoded = password.encode("utf-8")
    if len(encoded) > MAX_PASSWORD_BYTES:
        raise ValueError("Invalid password length")
    return hashlib.pbkdf2_hmac("sha256", encoded, salt, ITERATIONS, dklen=32)


def _hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = _derive(password, salt)
    return "pbkdf2-sha256$%s$%s$%s" % (
        ITERATIONS, base64.b64encode(salt).decode("ascii"), base64.b64encode(digest).decode("ascii"),
    )


def _verify_password(password: str, stored: str | None) -> bool:
    valid = False
    salt = DUMMY_SALT
    expected = DUMMY_DIGEST
    try:
        scheme, iterations, raw_salt, raw_digest = (stored or "").split("$")
        if scheme == "pbkdf2-sha256" and int(iterations) == ITERATIONS:
            candidate_salt = base64.b64decode(raw_salt, validate=True)
            candidate_digest = base64.b64decode(raw_digest, validate=True)
            if len(candidate_salt) == 16 and len(candidate_digest) == 32:
                salt, expected = candidate_salt, candidate_digest
                valid = True
    except (ValueError, TypeError, AttributeError):
        pass
    try:
        actual = _derive(password, salt)
    except (ValueError, UnicodeError):
        actual = _derive("", DUMMY_SALT)
        valid = False
    matches = hmac.compare_digest(actual, expected)
    return valid and matches


async def hash_password(password: str) -> str:
    return await asyncio.to_thread(_hash_password, password)


async def verify_password(password: str, stored: str | None) -> bool:
    return await asyncio.to_thread(_verify_password, password, stored)
