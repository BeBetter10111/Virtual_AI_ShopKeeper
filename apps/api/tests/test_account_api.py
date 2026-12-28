"""Guest upgrade, password change and order history."""

import asyncio
from typing import Any

import pytest
from httpx import AsyncClient, Response
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import get_settings
from app.schemas.contracts import OrderHistory, SessionResponse
from app.services import auth_service
from scripts.seed_store import seed

BASE = "/api/v1"
EMAIL = "shopper@example.com"
OLD = "first-password"
NEW = "second-password"
CHECKOUT = {
    "shipping_info": {"full_name": "Test", "address": "Example", "phone": "1234"},
    "payment_method": "SIMULATED",
}


@pytest.fixture(autouse=True)
def fast_bcrypt(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(auth_service, "BCRYPT_ROUNDS", 4)


def bearer(session: dict[str, Any]) -> dict[str, str]:
    return {"Authorization": f"Bearer {session['access_token']}"}


async def post(
    client: AsyncClient, path: str, body: dict[str, Any], session: dict[str, Any]
) -> Response:
    return await client.post(f"{BASE}{path}", json=body, headers=bearer(session))


async def guest(client: AsyncClient) -> dict[str, Any]:
    response = await client.post(f"{BASE}/auth/session", json={"mode": "guest"})
    assert response.status_code == 200, response.text
    return dict(response.json())


async def register(client: AsyncClient, email: str = EMAIL) -> dict[str, Any]:
    body = {"email": email, "password": OLD}
    response = await client.post(f"{BASE}/auth/register", json=body)
    assert response.status_code == 200, response.text
    return dict(response.json())


async def login(client: AsyncClient, password: str) -> Response:
    body = {"mode": "login", "email": EMAIL, "password": password}
    return await client.post(f"{BASE}/auth/session", json=body)


async def cart_status(client: AsyncClient, session: dict[str, Any]) -> int:
    response = await client.get(f"{BASE}/cart", headers=bearer(session))
    return response.status_code


async def order_one(client: AsyncClient, session: dict[str, Any], variant: str) -> str:
    item = {"variant_id": variant, "quantity": 1}
    assert (await post(client, "/cart/items", item, session)).status_code == 200
    response = await post(client, "/checkout", CHECKOUT, session)
    assert response.status_code == 201, response.text
    return str(response.json()["order_id"])


async def history(client: AsyncClient, session: dict[str, Any]) -> OrderHistory:
    response = await client.get(f"{BASE}/orders", headers=bearer(session))
    assert response.status_code == 200, response.text
    return OrderHistory.model_validate(response.json())


async def test_upgrade_keeps_user_session_cart_and_orders(
    client: AsyncClient, db_engine: AsyncEngine
) -> None:
    await seed(db_engine)
    before = await guest(client)
    order_id = await order_one(client, before, "var_001_M")
    item = {"variant_id": "var_002_M", "quantity": 2}
    assert (await post(client, "/cart/items", item, before)).status_code == 200

    body = {"email": " Shopper@Example.com ", "password": OLD}
    response = await post(client, "/auth/upgrade", body, before)
    assert response.status_code == 200, response.text
    after = response.json()
    SessionResponse.model_validate(after)
    assert after["user_id"] == before["user_id"]
    assert after["session_id"] == before["session_id"]

    cart = (await client.get(f"{BASE}/cart", headers=bearer(after))).json()
    assert cart["item_count"] == 2
    assert [e.order.order_id for e in (await history(client, after)).orders] == [
        order_id
    ]
    assert await cart_status(client, before) == 401
    signed_in = await login(client, OLD)
    assert signed_in.status_code == 200
    assert signed_in.json()["user_id"] == before["user_id"]


async def test_upgrade_rejects_bad_email_taken_email_and_accounts(
    client: AsyncClient,
) -> None:
    account = await register(client)
    visitor = await guest(client)
    for email, password in (
        ("nope", OLD),
        ("SHOPPER@example.com", OLD),
        ("new@example.com", "short"),
    ):
        body = {"email": email, "password": password}
        response = await post(client, "/auth/upgrade", body, visitor)
        assert response.status_code == 422, email
    body = {"email": "other@example.com", "password": NEW}
    response = await post(client, "/auth/upgrade", body, account)
    assert response.status_code == 422
    # Nothing changed for either of them.
    assert await cart_status(client, visitor) == 200
    assert (await login(client, OLD)).status_code == 200


async def test_concurrent_upgrades_with_one_email_create_one_account(
    client: AsyncClient,
) -> None:
    visitors = [await guest(client), await guest(client)]
    body = {"email": EMAIL, "password": OLD}
    responses = await asyncio.gather(
        *(post(client, "/auth/upgrade", body, visitor) for visitor in visitors)
    )
    assert sorted(response.status_code for response in responses) == [200, 422]


async def test_password_change_invalidates_every_older_token(
    client: AsyncClient,
) -> None:
    here = await register(client)
    elsewhere = (await login(client, OLD)).json()
    body = {"current_password": OLD, "new_password": NEW}
    response = await post(client, "/auth/password", body, here)
    assert response.status_code == 200, response.text
    renewed = response.json()
    assert renewed["session_id"] == here["session_id"]

    assert await cart_status(client, renewed) == 200
    assert await cart_status(client, here) == 401
    assert await cart_status(client, elsewhere) == 401
    assert (await login(client, OLD)).status_code == 401
    assert (await login(client, NEW)).status_code == 200


async def test_wrong_current_password_is_not_a_sign_out(client: AsyncClient) -> None:
    session = await register(client)
    body = {"current_password": "wrong", "new_password": NEW}
    response = await post(client, "/auth/password", body, session)
    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "VALIDATION_ERROR"
    assert error["details"] == {"field": "current_password"}
    assert await cart_status(client, session) == 200
    assert (await login(client, OLD)).status_code == 200


async def test_password_attempts_are_limited_per_user(client: AsyncClient) -> None:
    session = await register(client)
    other = await register(client, "other@example.com")
    wrong = {"current_password": "wrong", "new_password": NEW}
    for _ in range(5):
        assert (await post(client, "/auth/password", wrong, session)).status_code == 422
    right = {"current_password": OLD, "new_password": NEW}
    limited = await post(client, "/auth/password", right, session)
    assert limited.status_code == 429
    assert limited.json()["error"]["code"] == "RATE_LIMITED"
    assert (await post(client, "/auth/password", right, other)).status_code == 200


async def test_guest_has_no_password_to_change(client: AsyncClient) -> None:
    session = await guest(client)
    body = {"current_password": OLD, "new_password": NEW}
    assert (await post(client, "/auth/password", body, session)).status_code == 422


async def test_account_token_without_password_tag_is_rejected(
    client: AsyncClient,
) -> None:
    session = await register(client)
    claims = auth_service.decode_access_token(session["access_token"], get_settings())
    untagged = auth_service.create_access_token(
        claims.user_id, claims.session_id, get_settings()
    )
    assert await cart_status(client, {"access_token": untagged}) == 401


async def test_order_history_is_newest_first_and_private(
    client: AsyncClient, db_engine: AsyncEngine
) -> None:
    await seed(db_engine)
    shopper = await guest(client)
    assert (await history(client, shopper)).orders == []
    first = await order_one(client, shopper, "var_001_M")
    second = await order_one(client, shopper, "var_002_M")
    entries = (await history(client, shopper)).orders
    assert [entry.order.order_id for entry in entries] == [second, first]
    assert entries[0].created_at >= entries[1].created_at
    assert entries[1].order.total_amount == 450_000

    assert (await history(client, await guest(client))).orders == []
    assert (await client.get(f"{BASE}/orders")).status_code == 401
