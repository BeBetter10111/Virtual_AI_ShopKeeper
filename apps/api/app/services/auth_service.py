import asyncio
import base64
import hashlib
import hmac
import re
import time
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import lru_cache
from typing import Any

import bcrypt
import jwt
from redis.asyncio import Redis
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.models.domain import ChatSession, User
from app.schemas import contracts as c
from app.services import code_service

JWT_ALGORITHM = "HS256"
BCRYPT_ROUNDS = 12
EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class AuthError(Exception):
    """Missing, invalid or expired credentials (HTTP 401)."""

    code: c.ApiErrorCode = "UNAUTHORIZED"
    status_code: int = 401

    def __init__(self, message: str = "Authentication required.") -> None:
        super().__init__(message)
        self.message = message
        self.details: dict[str, Any] | None = None


class RegistrationError(Exception):
    """Invalid registration or account data (HTTP 422)."""

    code: c.ApiErrorCode = "VALIDATION_ERROR"
    status_code: int = 422

    def __init__(self, message: str, field: str) -> None:
        super().__init__(message)
        self.message = message
        self.details: dict[str, Any] | None = {"field": field}


@dataclass(frozen=True)
class TokenClaims:
    user_id: uuid.UUID
    session_id: str
    password_tag: str | None = None


def normalize_email(email: str) -> str:
    return email.strip().lower()


# Passwords


def _prehash(password: str) -> bytes:
    # SHA-256 first: bcrypt silently ignores bytes beyond 72 and rejects NULs.
    return base64.b64encode(hashlib.sha256(password.encode("utf-8")).digest())


def _hash_sync(password: str) -> str:
    salt = bcrypt.gensalt(rounds=BCRYPT_ROUNDS)
    return bcrypt.hashpw(_prehash(password), salt).decode("ascii")


def _verify_sync(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(_prehash(password), hashed.encode("ascii"))
    except ValueError:
        return False


async def hash_password(password: str) -> str:
    return await asyncio.to_thread(_hash_sync, password)


async def verify_password(password: str, hashed: str) -> bool:
    return await asyncio.to_thread(_verify_sync, password, hashed)


@lru_cache
def _dummy_hash_for(rounds: int) -> str:
    return bcrypt.hashpw(b"dummy", bcrypt.gensalt(rounds=rounds)).decode("ascii")


# Tokens


def _password_tag(password_hash: str | None) -> str | None:
    """Ties a token to the password it was issued under (None for a guest).

    Changing the password changes the tag, which invalidates older tokens. The bcrypt
    hash is the HMAC key, so the tag reveals nothing about it.
    """
    if password_hash is None:
        return None
    key = password_hash.encode("ascii")
    return hmac.new(key, b"access-token", hashlib.sha256).hexdigest()[:32]


def create_access_token(
    user_id: uuid.UUID,
    session_id: str,
    settings: Settings,
    ttl_seconds: int | None = None,
    password_hash: str | None = None,
) -> str:
    now = int(time.time())
    ttl = settings.access_token_ttl_seconds if ttl_seconds is None else ttl_seconds
    claims: dict[str, Any] = {
        "sub": str(user_id),
        "sid": session_id,
        "iat": now,
        "exp": now + ttl,
    }
    tag = _password_tag(password_hash)
    if tag is not None:
        claims["pwt"] = tag
    return jwt.encode(claims, settings.jwt_secret_key, algorithm=JWT_ALGORITHM)


def decode_access_token(token: str, settings: Settings) -> TokenClaims:
    try:
        claims = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[JWT_ALGORITHM],
            options={"require": ["exp", "sub", "sid"]},
        )
        tag = claims.get("pwt")
        return TokenClaims(
            user_id=uuid.UUID(str(claims["sub"])),
            session_id=str(claims["sid"]),
            password_tag=None if tag is None else str(tag),
        )
    except (jwt.PyJWTError, ValueError) as exc:
        raise AuthError("Invalid or expired access token.") from exc


# Sessions


def _session_response(
    user: User, session_id: str, settings: Settings
) -> c.SessionResponse:
    return c.SessionResponse(
        access_token=create_access_token(
            user.id, session_id, settings, password_hash=user.password_hash
        ),
        session_id=session_id,
        user_id=str(user.id),
        expires_in=settings.access_token_ttl_seconds,
        email_verified=user.email_verified_at is not None,
    )


async def _open_session(
    db: AsyncSession, user: User, settings: Settings
) -> c.SessionResponse:
    chat_session = ChatSession(user_id=user.id)
    db.add(chat_session)
    await db.flush()
    response = _session_response(user, str(chat_session.id), settings)
    await db.commit()
    return response


async def start_guest_session(
    db: AsyncSession, accessibility_mode: bool, settings: Settings
) -> c.SessionResponse:
    user = User(
        is_guest=True,
        accessibility_prefs={"accessibility_mode": accessibility_mode},
    )
    db.add(user)
    await db.flush()
    return await _open_session(db, user, settings)


async def _available_email(db: AsyncSession, raw: str) -> str:
    email = normalize_email(raw)
    if not EMAIL_PATTERN.match(email):
        raise RegistrationError("Email address is not valid.", "email")
    taken = await db.scalar(select(User.id).where(User.email == email))
    if taken is not None:
        raise RegistrationError("Email is already registered.", "email")
    return email


async def register_user(
    db: AsyncSession, request: c.RegisterRequest, settings: Settings
) -> c.SessionResponse:
    email = await _available_email(db, request.email)
    user = User(
        email=email,
        password_hash=await hash_password(request.password),
        is_guest=False,
        accessibility_prefs={"accessibility_mode": request.accessibility_mode},
    )
    db.add(user)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise RegistrationError("Email is already registered.", "email") from exc
    return await _open_session(db, user, settings)


async def login(
    db: AsyncSession, email: str, password: str, settings: Settings
) -> c.SessionResponse:
    user = await db.scalar(select(User).where(User.email == normalize_email(email)))
    if user is None or user.password_hash is None:
        # Same work as a real check, so response time does not reveal the email.
        await verify_password(password, _dummy_hash_for(BCRYPT_ROUNDS))
        raise AuthError("Invalid email or password.")
    if not await verify_password(password, user.password_hash):
        raise AuthError("Invalid email or password.")
    return await _open_session(db, user, settings)


async def _lock_user(db: AsyncSession, user_id: uuid.UUID) -> User:
    """The user row, locked and fresh, so two account changes cannot overlap."""
    user = await db.get(User, user_id, with_for_update=True, populate_existing=True)
    if user is None:
        raise AuthError("Invalid or expired access token.")
    return user


async def upgrade_guest(
    db: AsyncSession,
    user_id: uuid.UUID,
    session_id: str,
    request: c.UpgradeRequest,
    settings: Settings,
) -> c.SessionResponse:
    """Give a guest an email and password; the user id, cart and orders stay."""
    email = await _available_email(db, request.email)
    password_hash = await hash_password(request.password)
    user = await _lock_user(db, user_id)
    if not user.is_guest:
        raise RegistrationError("This session already has an account.", "session")
    user.email = email
    user.password_hash = password_hash
    user.is_guest = False
    response = _session_response(user, session_id, settings)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise RegistrationError("Email is already registered.", "email") from exc
    return response


async def change_password(
    db: AsyncSession,
    user_id: uuid.UUID,
    session_id: str,
    request: c.PasswordChangeRequest,
    settings: Settings,
) -> c.SessionResponse:
    """Replace the password. Every token issued before stops working."""
    user = await _lock_user(db, user_id)
    if user.password_hash is None:
        raise RegistrationError("A guest has no password.", "session")
    # 422, not 401: the caller is signed in, only the typed password is wrong.
    if not await verify_password(request.current_password, user.password_hash):
        raise RegistrationError("Current password is wrong.", "current_password")
    user.password_hash = await hash_password(request.new_password)
    response = _session_response(user, session_id, settings)
    await db.commit()
    return response


# Email codes


def _wrong_code() -> RegistrationError:
    # The same answer for a wrong, expired or used code and an unknown email.
    return RegistrationError("The code is wrong or has expired.", "code")


async def email_to_verify(db: AsyncSession, user_id: uuid.UUID) -> str | None:
    """The account's address, or None when it is already verified."""
    user = await db.get(User, user_id)
    if user is None or user.email is None:
        raise RegistrationError("A guest has no email address.", "session")
    return None if user.email_verified_at is not None else user.email


async def verify_email(
    db: AsyncSession,
    redis_client: Redis,
    user_id: uuid.UUID,
    code: str,
    settings: Settings,
) -> None:
    email = await email_to_verify(db, user_id)
    if email is None:
        return
    if not await code_service.consume(redis_client, "verify", email, code, settings):
        raise _wrong_code()
    user = await _lock_user(db, user_id)
    user.email_verified_at = datetime.now(UTC)
    await db.commit()


async def has_account(db: AsyncSession, email: str) -> bool:
    found = await db.scalar(select(User.id).where(User.email == email))
    return found is not None


async def reset_password(
    db: AsyncSession,
    redis_client: Redis,
    request: c.PasswordResetRequest,
    settings: Settings,
) -> c.SessionResponse:
    """Set a new password with an emailed code. Every older token stops working."""
    email = normalize_email(request.email)
    if not await code_service.consume(
        redis_client, "reset", email, request.code, settings
    ):
        raise _wrong_code()
    user_id = await db.scalar(select(User.id).where(User.email == email))
    if user_id is None:
        raise _wrong_code()
    password_hash = await hash_password(request.new_password)
    user = await _lock_user(db, user_id)
    user.password_hash = password_hash
    if user.email_verified_at is None:  # the code came from that inbox
        user.email_verified_at = datetime.now(UTC)
    return await _open_session(db, user, settings)


async def load_user(db: AsyncSession, claims: TokenClaims) -> User:
    user = await db.get(User, claims.user_id)
    if user is None or claims.password_tag != _password_tag(user.password_hash):
        raise AuthError("Invalid or expired access token.")
    return user
