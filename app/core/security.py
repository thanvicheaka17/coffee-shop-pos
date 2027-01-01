import uuid
from datetime import UTC, datetime, timedelta
from typing import Literal

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import HTTPException, status

from app.core.config import get_settings

_hasher = PasswordHasher()


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


# Verified when the username is unknown, so response time doesn't reveal which usernames exist.
DUMMY_PASSWORD_HASH = hash_password("not-a-real-password")


def create_access_token(
    user_id: uuid.UUID, session_id: uuid.UUID, expires_delta: timedelta | None = None
) -> str:
    if expires_delta is None:
        expires_delta = timedelta(minutes=get_settings().access_token_expire_minutes)
    claims = {"sub": str(user_id), "type": "access", "sid": str(session_id)}
    return _encode(claims, datetime.now(UTC) + expires_delta)


def create_refresh_token(
    user_id: uuid.UUID, session_id: uuid.UUID, jti: uuid.UUID, expires_at: datetime
) -> str:
    claims = {
        "sub": str(user_id),
        "type": "refresh",
        "sid": str(session_id),
        "jti": str(jti),
    }
    return _encode(claims, expires_at)


def verify_token(token: str, token_type: Literal["access", "refresh"]) -> dict:
    """Check signature, expiry and type, so a refresh token can't be used as an access token."""
    settings = get_settings()
    try:
        payload = jwt.decode(
            token,
            settings.secret_key.get_secret_value(),
            algorithms=[settings.algorithm],
            options={"require": ["exp", "sub", "type", "sid"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise unauthorized("Token has expired") from exc
    except jwt.InvalidTokenError as exc:
        raise unauthorized("Invalid token") from exc
    if payload["type"] != token_type:
        raise unauthorized("Invalid token")
    return payload


def unauthorized(detail: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def _encode(claims: dict, expires_at: datetime) -> str:
    settings = get_settings()
    return jwt.encode(
        {**claims, "exp": expires_at},
        settings.secret_key.get_secret_value(),
        algorithm=settings.algorithm,
    )
