import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.domain import (
    CART_STATUS_ACTIVE,
    CART_STATUS_CHECKED_OUT,
    Cart,
    Order,
    OrderItem,
    ProductVariant,
)
from app.schemas import contracts as c
from app.services.cart_service import (
    CartError,
    active_cart,
    check_stock,
    not_found,
    rollback_on_error,
    size_sort_key,
)

ORDER_HISTORY_LIMIT = 50


def _order_summary(order: Order) -> c.Order:
    rows = sorted(
        order.items,
        key=lambda row: (
            row.variant.product.public_id,
            size_sort_key(row.variant.size),
        ),
    )
    return c.Order(
        order_id=order.public_id,
        status="CONFIRMED",
        total_amount=int(order.total_amount),
        items=[
            c.CartItem(
                product_id=row.variant.product.public_id,
                variant_id=row.variant.public_id,
                name=row.variant.product.name,
                size=row.variant.size,
                quantity=row.quantity,
                unit_price=int(row.unit_price),
            )
            for row in rows
        ],
    )


async def checkout(
    db: AsyncSession, user_id: uuid.UUID, request: c.CheckoutRequest
) -> c.Order:
    async with rollback_on_error(db):
        cart = await active_cart(db, user_id, lock=True)
        if not cart.items:
            raise CartError("VALIDATION_ERROR", 422, "The cart is empty.")

        quantities = {item.variant_id: item.quantity for item in cart.items}
        # Lock stock in the same order across carts and refresh any objects that
        # were loaded before a concurrent checkout committed.
        variants = (
            await db.scalars(
                select(ProductVariant)
                .where(ProductVariant.id.in_(quantities))
                .options(selectinload(ProductVariant.product))
                .order_by(ProductVariant.id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
        ).all()
        for variant in variants:
            check_stock(variant, quantities[variant.id])

        items = [
            OrderItem(
                variant=variant,
                quantity=quantities[variant.id],
                unit_price=variant.product.base_price + variant.price_delta,
            )
            for variant in variants
        ]
        for item in items:
            item.variant.stock_qty -= item.quantity
        order = Order(
            public_id=f"ord_{uuid.uuid4().hex[:28]}",
            user_id=user_id,
            cart_id=cart.id,
            items=items,
            total_amount=sum(item.unit_price * item.quantity for item in items),
            shipping_info=request.shipping_info.model_dump(mode="json"),
            payment_method=request.payment_method,
        )
        cart.status = CART_STATUS_CHECKED_OUT
        cart.version += 1
        db.add(order)
        # The old cart must leave the partial unique index before the insert.
        await db.flush()
        db.add(Cart(user_id=user_id, status=CART_STATUS_ACTIVE, version=0))
        summary = _order_summary(order)
        await db.commit()
        return summary


async def list_orders(db: AsyncSession, user_id: uuid.UUID) -> c.OrderHistory:
    """The shopper's latest orders, newest first."""
    orders = await db.scalars(
        select(Order)
        .where(Order.user_id == user_id)
        .order_by(Order.created_at.desc(), Order.id)
        .limit(ORDER_HISTORY_LIMIT)
        .options(
            selectinload(Order.items)
            .selectinload(OrderItem.variant)
            .selectinload(ProductVariant.product)
        )
    )
    return c.OrderHistory(
        orders=[
            c.OrderHistoryEntry(
                order=_order_summary(order), created_at=order.created_at.isoformat()
            )
            for order in orders
        ]
    )


async def get_order(db: AsyncSession, user_id: uuid.UUID, order_id: str) -> c.Order:
    order = await db.scalar(
        select(Order)
        .where(Order.user_id == user_id, Order.public_id == order_id)
        .options(
            selectinload(Order.items)
            .selectinload(OrderItem.variant)
            .selectinload(ProductVariant.product)
        )
    )
    if order is None:
        raise not_found("Order not found.")
    return _order_summary(order)
