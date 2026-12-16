import asyncio

from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models.domain import ProductVariant
from app.schemas.contracts import Order
from scripts.seed_store import seed

BASE = "/api/v1"
CHECKOUT = {
    "shipping_info": {
        "full_name": "Test Shopper",
        "address": "Example",
        "phone": "1234",
    },
    "payment_method": "SIMULATED",
}
VARIANT = "var_001_M"


async def _guest(client: AsyncClient) -> dict[str, str]:
    response = await client.post(f"{BASE}/auth/session", json={"mode": "guest"})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


async def _add_item(client: AsyncClient, headers: dict[str, str]) -> str:
    response = await client.post(
        f"{BASE}/cart/items",
        headers=headers,
        json={"variant_id": VARIANT, "quantity": 1},
    )
    assert response.status_code == 200, response.text
    return str(response.json()["cart_id"])


async def test_checkout_creates_order_and_replaces_cart(
    client: AsyncClient, db_engine: AsyncEngine, db_session: AsyncSession
) -> None:
    await seed(db_engine)
    shopper = await _guest(client)
    previous_cart_id = await _add_item(client, shopper)

    response = await client.post(f"{BASE}/checkout", headers=shopper, json=CHECKOUT)
    assert response.status_code == 201, response.text
    order = Order.model_validate(response.json())
    assert order.items[0].unit_price == 450_000
    assert order.total_amount == 450_000
    assert (
        await db_session.scalar(
            select(ProductVariant.stock_qty).where(ProductVariant.public_id == VARIANT)
        )
        == 4
    )

    order_url = f"{BASE}/orders/{order.order_id}"
    assert (await client.get(order_url, headers=shopper)).json() == response.json()
    other_shopper = await _guest(client)
    assert (await client.get(order_url, headers=other_shopper)).status_code == 404
    cart = (await client.get(f"{BASE}/cart", headers=shopper)).json()
    assert cart["cart_id"] != previous_cart_id
    assert cart["version"] == 0
    assert cart["items"] == []


async def test_empty_cart_is_rejected(client: AsyncClient) -> None:
    shopper = await _guest(client)
    response = await client.post(f"{BASE}/checkout", headers=shopper, json=CHECKOUT)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


async def test_concurrent_checkouts_cannot_oversell_last_variant(
    client: AsyncClient, db_engine: AsyncEngine, db_session: AsyncSession
) -> None:
    await seed(db_engine)
    await db_session.execute(
        update(ProductVariant)
        .where(ProductVariant.public_id == VARIANT)
        .values(stock_qty=1)
    )
    await db_session.commit()
    first, second = await _guest(client), await _guest(client)
    await _add_item(client, first)
    await _add_item(client, second)

    responses = await asyncio.gather(
        client.post(f"{BASE}/checkout", headers=first, json=CHECKOUT),
        client.post(f"{BASE}/checkout", headers=second, json=CHECKOUT),
    )
    assert sorted(response.status_code for response in responses) == [201, 409]
    winner, loser = sorted(responses, key=lambda response: response.status_code)
    assert Order.model_validate(winner.json()).items[0].quantity == 1
    assert loser.json()["error"]["code"] == "STOCK_INSUFFICIENT"
    assert (
        await db_session.scalar(
            select(ProductVariant.stock_qty).where(ProductVariant.public_id == VARIANT)
        )
        == 0
    )
