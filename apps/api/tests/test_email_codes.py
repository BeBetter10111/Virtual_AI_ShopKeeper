"""Email verification and password reset with emailed codes."""

import asyncio
import re
from collections.abc import Awaitable
from email.message import EmailMessage
from typing import Any, cast

import pytest
from httpx import AsyncClient, Response
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import Settings, get_settings
from app.services import auth_service, code_service, mail_service
from scripts.seed_store import seed

BASE = "/api/v1/auth"
EMAIL = "shopper@example.com"
OLD = "first-password"
NEW = "second-password"

Outbox = list[tuple[str, str]]


@pytest.fixture(autouse=True)
def fast_bcrypt(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(auth_service, "BCRYPT_ROUNDS", 4)


@pytest.fixture(autouse=True)
def outbox(monkeypatch: pytest.MonkeyPatch) -> Outbox:
    """(recipient, code) of every email that would have been sent."""
    sent: Outbox = []

    async def fake_send(message: EmailMessage, email: str, _: Settings) -> None:
        found = re.search(r"\b\d{6}\b", message.get_content())
        assert found
        sent.append((email, found.group()))

    monkeypatch.setattr(mail_service, "send", fake_send)
    return sent


def bearer(session: dict[str, Any]) -> dict[str, str]:
    return {"Authorization": f"Bearer {session['access_token']}"}


async def register(client: AsyncClient) -> dict[str, Any]:
    body = {"email": " Shopper@Example.com ", "password": OLD}
    response = await client.post(f"{BASE}/register", json=body)
    assert response.status_code == 200, response.text
    return dict(response.json())


async def login(client: AsyncClient, password: str) -> Response:
    body = {"mode": "login", "email": EMAIL, "password": password}
    return await client.post(f"{BASE}/session", json=body)


async def verify(client: AsyncClient, session: dict[str, Any], code: str) -> Response:
    return await client.post(
        f"{BASE}/email/verify", json={"code": code}, headers=bearer(session)
    )


async def forgot(client: AsyncClient, email: str = EMAIL) -> Response:
    return await client.post(f"{BASE}/password/forgot", json={"email": email})


async def reset(client: AsyncClient, code: str, email: str = EMAIL) -> Response:
    body = {"email": email, "code": code, "new_password": NEW}
    return await client.post(f"{BASE}/password/reset", json=body)


def other_than(code: str) -> str:
    return f"{(int(code) + 1) % 1_000_000:06d}"


def assert_wrong_code(response: Response) -> None:
    assert response.status_code == 422, response.text
    assert response.json()["error"]["details"] == {"field": "code"}


async def test_register_then_verify(client: AsyncClient, outbox: Outbox) -> None:
    session = await register(client)
    assert session["email_verified"] is False
    [(address, code)] = outbox
    assert address == EMAIL
    assert_wrong_code(await verify(client, session, other_than(code)))
    assert (await verify(client, session, code)).status_code == 204
    assert (await login(client, OLD)).json()["email_verified"] is True
    # Already verified: nothing more is sent.
    again = await client.post(f"{BASE}/email/send-code", headers=bearer(session))
    assert again.status_code == 204
    assert len(outbox) == 1


async def test_guest_upgrade_sends_a_code(client: AsyncClient, outbox: Outbox) -> None:
    guest = (await client.post(f"{BASE}/session", json={"mode": "guest"})).json()
    assert guest["email_verified"] is False
    refused = await client.post(f"{BASE}/email/send-code", headers=bearer(guest))
    assert refused.status_code == 422
    body = {"email": EMAIL, "password": OLD}
    response = await client.post(f"{BASE}/upgrade", json=body, headers=bearer(guest))
    assert response.status_code == 200
    assert (await verify(client, response.json(), outbox[0][1])).status_code == 204


async def test_reset_replaces_password_and_tokens(
    client: AsyncClient, outbox: Outbox
) -> None:
    old_session = await register(client)
    assert (await forgot(client, "SHOPPER@example.com")).status_code == 204
    code = outbox[-1][1]
    response = await reset(client, code)
    assert response.status_code == 200, response.text
    assert response.json()["email_verified"] is True
    cart = "/api/v1/cart"
    assert (await client.get(cart, headers=bearer(old_session))).status_code == 401
    assert (await client.get(cart, headers=bearer(response.json()))).status_code == 200
    assert (await login(client, OLD)).status_code == 401
    assert (await login(client, NEW)).status_code == 200
    assert_wrong_code(await reset(client, code))  # used


async def test_unknown_email_looks_the_same(
    client: AsyncClient, outbox: Outbox
) -> None:
    await register(client)
    outbox.clear()
    known, unknown = await forgot(client), await forgot(client, "nobody@example.com")
    assert (known.status_code, known.content) == (unknown.status_code, unknown.content)
    assert [address for address, _ in outbox] == [EMAIL]
    wrong = other_than(outbox[0][1])
    first = await reset(client, wrong)
    second = await reset(client, wrong, "nobody@example.com")
    assert_wrong_code(first)
    assert first.json() == second.json()
    limited = [await forgot(client), await forgot(client, "nobody@example.com")]
    assert [response.status_code for response in limited] == [429, 429]


async def test_verify_code_cannot_reset(client: AsyncClient, outbox: Outbox) -> None:
    await register(client)
    assert_wrong_code(await reset(client, outbox[0][1]))
    assert (await login(client, OLD)).status_code == 200


async def test_code_is_discarded_after_five_wrong_tries(
    client: AsyncClient, outbox: Outbox
) -> None:
    session = await register(client)
    code = outbox[0][1]
    for _ in range(5):
        assert_wrong_code(await verify(client, session, other_than(code)))
    assert_wrong_code(await verify(client, session, code))


async def test_code_expires_and_is_not_stored_readably(
    client: AsyncClient, outbox: Outbox, redis_client: Redis
) -> None:
    session = await register(client)
    code = outbox[0][1]
    [key] = [key async for key in redis_client.scan_iter("emailcode:*")]
    assert EMAIL not in key
    stored = await cast("Awaitable[dict[str, str]]", redis_client.hgetall(key))
    assert code not in stored.values()
    assert 0 < await redis_client.ttl(key) <= code_service.CODE_TTL_SECONDS
    await redis_client.pexpire(key, 1)
    await asyncio.sleep(0.05)
    assert_wrong_code(await verify(client, session, code))


async def test_parallel_resets_use_the_code_once(
    client: AsyncClient, outbox: Outbox
) -> None:
    await register(client)
    await forgot(client)
    code = outbox[-1][1]
    responses = await asyncio.gather(reset(client, code), reset(client, code))
    assert sorted(response.status_code for response in responses) == [200, 422]


async def test_resend_is_limited_and_replaces_the_code(
    client: AsyncClient, outbox: Outbox, redis_client: Redis
) -> None:
    session = await register(client)

    async def resend() -> int:
        response = await client.post(f"{BASE}/email/send-code", headers=bearer(session))
        return response.status_code

    async def skip_a_minute() -> None:
        async for key in redis_client.scan_iter("ratelimit:codemail:minute:*"):
            await redis_client.delete(key)

    assert await resend() == 429
    for _ in range(4):
        await skip_a_minute()
        assert await resend() == 204
    await skip_a_minute()
    assert await resend() == 429  # five in this hour
    if outbox[0][1] != outbox[-1][1]:
        assert_wrong_code(await verify(client, session, outbox[0][1]))
    assert (await verify(client, session, outbox[-1][1])).status_code == 204


async def test_mail_failure_does_not_stop_registration(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    async def broken(*_: object) -> None:
        raise OSError(f"cannot reach {EMAIL}")

    monkeypatch.setattr(mail_service, "send", broken)
    await register(client)
    assert (await login(client, OLD)).status_code == 200
    assert "Could not send a verify code: OSError" in caplog.text
    assert EMAIL not in caplog.text


def test_message_has_the_code_in_both_languages() -> None:
    message = mail_service.build_message("reset", EMAIL, "012345", get_settings())
    assert message["To"] == EMAIL
    assert message.get_content().count("012345") == 2


async def test_seed_adds_the_column_to_an_older_database(
    db_engine: AsyncEngine,
) -> None:
    async with db_engine.begin() as conn:
        await conn.execute(text("ALTER TABLE users DROP COLUMN email_verified_at"))
        await conn.execute(
            text(
                "INSERT INTO users (id, email, password_hash) "
                "VALUES (gen_random_uuid(), 'old@example.com', 'x')"
            )
        )
    await seed(db_engine)
    await seed(db_engine)
    async with db_engine.connect() as conn:
        rows = await conn.execute(text("SELECT email, email_verified_at FROM users"))
        assert [tuple(row) for row in rows] == [("old@example.com", None)]
