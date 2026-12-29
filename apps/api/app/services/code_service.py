"""Six-digit codes that prove someone can read an email address.

Codes live in Redis for a few minutes. Keys and values are HMACs, so reading Redis
reveals neither the address nor the code.
"""

import hashlib
import hmac
import secrets
from collections.abc import Awaitable
from typing import Literal, cast

from redis.asyncio import Redis

from app.core.config import Settings

CodePurpose = Literal["verify", "reset"]

CODE_TTL_SECONDS = 600

# One step, so a new code never inherits old attempts or loses its expiry.
_ISSUE = """
redis.call('DEL', KEYS[1])
redis.call('HSET', KEYS[1], 'digest', ARGV[1], 'attempts', 0)
redis.call('EXPIRE', KEYS[1], ARGV[2])
return 1
"""


def _digest(settings: Settings, *parts: str) -> str:
    key = settings.jwt_secret_key.encode("utf-8")
    return hmac.new(key, "\n".join(parts).encode("utf-8"), hashlib.sha256).hexdigest()


def email_key(prefix: str, purpose: CodePurpose, email: str, settings: Settings) -> str:
    """A Redis key for this address. `email` must already be normalized."""
    return f"{prefix}:{purpose}:{_digest(settings, 'email', email)}"


async def issue(
    redis_client: Redis, purpose: CodePurpose, email: str, settings: Settings
) -> str:
    """Create a code; it replaces an earlier one for the same purpose."""
    code = f"{secrets.randbelow(1_000_000):06d}"
    await cast(
        "Awaitable[int]",
        redis_client.eval(
            _ISSUE,
            1,
            email_key("emailcode", purpose, email, settings),
            _digest(settings, "code", purpose, email, code),
            str(CODE_TTL_SECONDS),
        ),
    )
    return code
