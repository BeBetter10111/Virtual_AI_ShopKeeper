import logging
import uuid
from collections import defaultdict
from collections.abc import Awaitable, Callable, Coroutine
from dataclasses import dataclass
from typing import Annotated, Any, cast

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    Header,
    Request,
    Response,
    UploadFile,
)
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from redis.asyncio import Redis
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import noload

from app.core.config import Settings, get_settings
from app.core.database import get_db_session, get_redis
from app.models.domain import Product, ShelfLocation
from app.schemas import contracts as c
from app.services import (
    auth_service,
    cart_service,
    code_service,
    mail_service,
    order_service,
)
from app.services.auth_service import AuthError, RegistrationError
from app.services.cart_service import CartError, size_sort_key
from app.services.code_service import CodePurpose
from app.services.inventory_search import (
    MAX_MATCHES,
    pick_alternatives,
    rank_products,
    to_match,
    visual_search,
)
from app.services.vision_service import (
    ImageDecodeError,
    VisionResult,
    VisionService,
    get_vision_service,
)

logger = logging.getLogger("app.api")

CHECKOUT_WAYPOINT_ID = "WP_CHECKOUT"

MAX_UPLOAD_BYTES = 2 * 1024 * 1024  # fallback image upload limit
MAX_QUERY_TEXT_CHARS = 200
VISUAL_SEARCH_PER_MINUTE = 10  # per user; each upload costs a model pass
PASSWORD_CHANGES_PER_MINUTE = 5  # per user; slows down guessing the old password
CODE_EMAILS_PER_MINUTE = 1  # per address and purpose
CODE_EMAILS_PER_HOUR = 5
CODE_ATTEMPTS_PER_MINUTE = 10  # per address and purpose

SERVICE_ERRORS = (AuthError, RegistrationError, CartError)


def error_response(
    status_code: int,
    code: c.ApiErrorCode,
    message: str,
    details: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    body = c.ApiError(error=c.ApiErrorBody(code=code, message=message, details=details))
    return JSONResponse(
        status_code=status_code,
        content=body.model_dump(mode="json", exclude_none=True),
        headers=headers,
    )


class ApiRoute(APIRoute):
    """Turn service errors and request-validation errors into ApiError responses."""

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        original = super().get_route_handler()

        async def handler(request: Request) -> Response:
            try:
                return await original(request)
            except RequestValidationError as exc:
                errors = [
                    {"loc": list(e["loc"]), "msg": e["msg"], "type": e["type"]}
                    for e in exc.errors()
                ]
                return error_response(
                    422,
                    "VALIDATION_ERROR",
                    "Request validation failed.",
                    {"errors": errors},
                )
            except SERVICE_ERRORS as exc:
                is_auth = isinstance(exc, AuthError)
                headers = {"WWW-Authenticate": "Bearer"} if is_auth else None
                return error_response(
                    exc.status_code, exc.code, exc.message, exc.details, headers
                )

        return handler


router = APIRouter(prefix="/api/v1", route_class=ApiRoute)

bearer_scheme = HTTPBearer(auto_error=False)
DbSession = Annotated[AsyncSession, Depends(get_db_session)]
AppSettings = Annotated[Settings, Depends(get_settings)]
RedisClient = Annotated[Redis, Depends(get_redis)]


@dataclass(frozen=True)
class AuthContext:
    user_id: uuid.UUID
    session_id: str


async def get_auth_context(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
    db: DbSession,
    settings: AppSettings,
) -> AuthContext:
    if credentials is None:
        raise AuthError("Missing bearer token.")
    claims = auth_service.decode_access_token(credentials.credentials, settings)
    user = await auth_service.load_user(db, claims)
    return AuthContext(user_id=user.id, session_id=claims.session_id)


CurrentUser = Annotated[AuthContext, Depends(get_auth_context)]


def parse_if_match(value: str | None) -> int | None:
    """Accept `7` or `"7"` (ETag style); None when the header is absent."""
    if value is None:
        return None
    try:
        return int(value.strip().strip('"'))
    except ValueError:
        raise CartError(
            "VALIDATION_ERROR", 422, "If-Match must be the cart version number."
        ) from None


IfMatch = Annotated[str | None, Header(alias="If-Match")]


async def _enforce_rate_limit(
    redis_client: Redis, key: str, limit: int, message: str, window_seconds: int = 60
) -> None:
    """Allow `limit` calls per key per window (fails open)."""
    try:
        # The key is created with its expiry in one step, so it can never get stuck.
        await cast(
            "Awaitable[Any]", redis_client.set(key, 0, ex=window_seconds, nx=True)
        )
        count = int(await cast("Awaitable[int]", redis_client.incr(key)))
    except Exception:
        logger.warning("Rate limiter unavailable; allowing the request", exc_info=True)
        return
    if count > limit:
        raise CartError("RATE_LIMITED", 429, message)


# --- Auth ---------------------------------------------------------------------


async def _limit_code_emails(
    redis_client: Redis, purpose: CodePurpose, email: str, settings: Settings
) -> None:
    message = "A code was just requested. Try again later."
    for prefix, limit, window in (
        ("ratelimit:codemail:minute", CODE_EMAILS_PER_MINUTE, 60),
        ("ratelimit:codemail:hour", CODE_EMAILS_PER_HOUR, 3600),
    ):
        key = code_service.email_key(prefix, purpose, email, settings)
        await _enforce_rate_limit(redis_client, key, limit, message, window)


async def _limit_code_attempts(
    redis_client: Redis, purpose: CodePurpose, email: str, settings: Settings
) -> None:
    await _enforce_rate_limit(
        redis_client,
        code_service.email_key("ratelimit:codetry", purpose, email, settings),
        CODE_ATTEMPTS_PER_MINUTE,
        "Too many attempts. Try again in a minute.",
    )


async def _welcome(
    background: BackgroundTasks, redis_client: Redis, raw: str, settings: Settings
) -> None:
    """Mail the first verification code; the new account never depends on it."""
    email = auth_service.normalize_email(raw)
    try:
        await _limit_code_emails(redis_client, "verify", email, settings)
    except CartError:
        return
    background.add_task(mail_service.send_code, redis_client, "verify", email, settings)


@router.post("/auth/session")
async def create_session(
    body: c.SessionRequest, db: DbSession, settings: AppSettings
) -> c.SessionResponse:
    if body.mode == "guest":
        return await auth_service.start_guest_session(
            db, body.accessibility_mode, settings
        )
    if body.email is None or body.password is None:
        raise AuthError("Email and password are required.")
    return await auth_service.login(db, body.email, body.password, settings)


@router.post("/auth/register")
async def register(
    body: c.RegisterRequest,
    db: DbSession,
    settings: AppSettings,
    redis_client: RedisClient,
    background: BackgroundTasks,
) -> c.SessionResponse:
    session = await auth_service.register_user(db, body, settings)
    await _welcome(background, redis_client, body.email, settings)
    return session


@router.post("/auth/upgrade")
async def upgrade_guest(
    body: c.UpgradeRequest,
    user: CurrentUser,
    db: DbSession,
    settings: AppSettings,
    redis_client: RedisClient,
    background: BackgroundTasks,
) -> c.SessionResponse:
    session = await auth_service.upgrade_guest(
        db, user.user_id, user.session_id, body, settings
    )
    await _welcome(background, redis_client, body.email, settings)
    return session


@router.post("/auth/email/send-code", status_code=204)
async def send_verification_code(
    user: CurrentUser,
    db: DbSession,
    settings: AppSettings,
    redis_client: RedisClient,
    background: BackgroundTasks,
) -> None:
    email = await auth_service.email_to_verify(db, user.user_id)
    await db.close()  # sending can be slow; do not hold a connection meanwhile
    if email is None:
        return
    await _limit_code_emails(redis_client, "verify", email, settings)
    background.add_task(mail_service.send_code, redis_client, "verify", email, settings)


@router.post("/auth/email/verify", status_code=204)
async def verify_email(
    body: c.EmailVerifyRequest,
    user: CurrentUser,
    db: DbSession,
    settings: AppSettings,
    redis_client: RedisClient,
) -> None:
    email = await auth_service.email_to_verify(db, user.user_id)
    if email is None:
        return
    await _limit_code_attempts(redis_client, "verify", email, settings)
    await auth_service.verify_email(db, redis_client, user.user_id, body.code, settings)


@router.post("/auth/password/forgot", status_code=204)
async def forgot_password(
    body: c.PasswordForgotRequest,
    db: DbSession,
    settings: AppSettings,
    redis_client: RedisClient,
    background: BackgroundTasks,
) -> None:
    """Mail a reset code. The answer never tells whether the account exists."""
    email = auth_service.normalize_email(body.email)
    await _limit_code_emails(redis_client, "reset", email, settings)
    known = await auth_service.has_account(db, email)
    await db.close()  # sending can be slow; do not hold a connection meanwhile
    if known:
        background.add_task(
            mail_service.send_code, redis_client, "reset", email, settings
        )


@router.post("/auth/password/reset")
async def reset_password(
    body: c.PasswordResetRequest,
    db: DbSession,
    settings: AppSettings,
    redis_client: RedisClient,
) -> c.SessionResponse:
    email = auth_service.normalize_email(body.email)
    await _limit_code_attempts(redis_client, "reset", email, settings)
    return await auth_service.reset_password(db, redis_client, body, settings)


@router.post("/auth/password")
async def change_password(
    body: c.PasswordChangeRequest,
    user: CurrentUser,
    db: DbSession,
    settings: AppSettings,
    redis_client: Annotated[Redis, Depends(get_redis)],
) -> c.SessionResponse:
    await _enforce_rate_limit(
        redis_client,
        f"ratelimit:password:{user.user_id}",
        PASSWORD_CHANGES_PER_MINUTE,
        "Too many password attempts. Try again in a minute.",
    )
    return await auth_service.change_password(
        db, user.user_id, user.session_id, body, settings
    )


# --- Store --------------------------------------------------------------------


@router.get("/store/layout")
async def get_store_layout(_: CurrentUser, db: DbSession) -> c.StoreLayout:
    shelf_rows = (
        (await db.execute(select(ShelfLocation).order_by(ShelfLocation.aisle_code)))
        .scalars()
        .all()
    )
    product_rows = (
        (
            await db.execute(
                select(Product)
                .options(noload(Product.variants))
                .order_by(Product.public_id)
            )
        )
        .scalars()
        .all()
    )

    by_shelf: dict[uuid.UUID, list[c.ShelfProduct]] = defaultdict(list)
    for product in product_rows:
        by_shelf[product.shelf_location_id].append(
            c.ShelfProduct(
                product_id=product.public_id,
                unity_prefab_id=product.unity_prefab_id,
                glb_model_url=product.glb_model_url,
                name=product.name,
                base_price=int(product.base_price),
            )
        )

    return c.StoreLayout(
        shelves=[
            c.Shelf(
                waypoint_id=shelf.unity_waypoint_id,
                aisle_code=shelf.aisle_code,
                position=c.Vector3(x=shelf.pos_x, y=shelf.pos_y, z=shelf.pos_z),
                products=by_shelf[shelf.id],
            )
            for shelf in shelf_rows
        ],
        checkout_waypoint_id=CHECKOUT_WAYPOINT_ID,
    )


@router.get("/products/{product_id}")
async def get_product(
    product_id: str, _: CurrentUser, db: DbSession
) -> c.ProductDetail:
    product = (
        await db.execute(select(Product).where(Product.public_id == product_id))
    ).scalar_one_or_none()
    if product is None:
        raise cart_service.not_found("Product not found.")

    variants = sorted(product.variants, key=lambda v: size_sort_key(v.size))
    return c.ProductDetail(
        product_id=product.public_id,
        name=product.name,
        description=product.description,
        base_price=int(product.base_price),
        glb_model_url=product.glb_model_url,
        waypoint_id=product.shelf_location.unity_waypoint_id,
        variants=[
            c.ProductVariant(
                variant_id=v.public_id,
                size=v.size,
                color_name=v.color_name,
                stock_qty=v.stock_qty,
                price_delta=int(v.price_delta),
            )
            for v in variants
        ],
    )


# --- Visual search by image upload (fallback when the camera is unavailable) ----


def _is_supported_image(data: bytes) -> bool:
    """JPEG, PNG or WebP, judged by the file signature (not the declared type)."""
    return (
        data.startswith(b"\xff\xd8\xff")
        or data.startswith(b"\x89PNG\r\n\x1a\n")
        or (data[:4] == b"RIFF" and data[8:12] == b"WEBP")
    )


def _image_invalid(status_code: int, message: str) -> CartError:
    return CartError("IMAGE_INVALID", status_code, message)


async def run_visual_search(
    db: AsyncSession, vision: VisionService, data: bytes, query_text: str | None
) -> c.VisualSearchResponse:
    """Search the store with an uploaded image (and optional words).

    The image is downscaled to at most 320 x 320 inside `vision.analyze`, which runs in
    a worker thread, so the event loop is never blocked. Without `query_text` the
    results are the detected category's products by colour and look. With it, the words
    take priority over the detected category: products whose name or description
    contain them are ranked by the image's colour and look.
    """
    text = (query_text or "").strip() or None
    if text is not None and len(text) > MAX_QUERY_TEXT_CHARS:
        raise CartError(
            "VALIDATION_ERROR",
            422,
            f"query_text must be at most {MAX_QUERY_TEXT_CHARS} characters.",
        )
    if not data:
        raise _image_invalid(422, "The image file is empty.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise _image_invalid(422, "The image is larger than 2 MB.")
    if not _is_supported_image(data):
        raise _image_invalid(415, "Unsupported image format. Use JPEG, PNG or WebP.")

    try:
        analysis: VisionResult = await vision.analyze(data)
    except ImageDecodeError as exc:
        unreadable = "decodable" in str(exc)  # a wrong or damaged file format
        raise _image_invalid(415 if unreadable else 422, str(exc)) from exc

    if text is None:
        return await visual_search(db, analysis)

    ranked = await rank_products(
        db, query_text=text, lab=analysis.lab, embedding=analysis.embedding
    )
    matches = ranked[:MAX_MATCHES]
    alternatives: list[Any] = []
    if matches:
        category = matches[0].product.category_id
        same_category = [s for s in ranked if s.product.category_id == category]
        alternatives = pick_alternatives(same_category, matches[0])
    return c.VisualSearchResponse(
        detected_color_name=analysis.color_name,
        detected_lab=[round(v, 2) for v in analysis.lab],
        category_label=analysis.category_label,
        category_confidence=round(analysis.category_confidence, 3),
        is_in_domain=analysis.is_in_domain,
        quality_warning=analysis.quality_warning,
        matches=[to_match(s) for s in matches],
        alternatives=[to_match(s) for s in alternatives],
    )


@router.post("/products/visual-search")
async def visual_search_upload(
    user: CurrentUser,
    db: DbSession,
    redis_client: Annotated[Redis, Depends(get_redis)],
    vision: Annotated[VisionService, Depends(get_vision_service)],
    image: Annotated[UploadFile, File()],
    query_text: Annotated[str | None, Form()] = None,
) -> c.VisualSearchResponse:
    await _enforce_rate_limit(
        redis_client,
        f"ratelimit:visual_search:{user.user_id}",
        VISUAL_SEARCH_PER_MINUTE,
        "Too many image searches. Try again in a minute.",
    )
    # Read one byte more than the limit, so an oversized file is detected cheaply.
    data = await image.read(MAX_UPLOAD_BYTES + 1)
    return await run_visual_search(db, vision, data, query_text)


# --- Cart ---------------------------------------------------------------------


@router.get("/cart")
async def get_cart(user: CurrentUser, db: DbSession) -> c.CartSummary:
    return await cart_service.get_cart_summary(db, user.user_id)


@router.post("/cart/items")
async def add_cart_item(
    body: c.AddCartItemRequest,
    user: CurrentUser,
    db: DbSession,
    if_match: IfMatch = None,
) -> c.CartSummary:
    return await cart_service.add_item(
        db, user.user_id, body.variant_id, body.quantity, parse_if_match(if_match)
    )


@router.patch("/cart/items/{variant_id}")
async def update_cart_item(
    variant_id: str,
    body: c.UpdateCartItemRequest,
    user: CurrentUser,
    db: DbSession,
    if_match: IfMatch = None,
) -> c.CartSummary:
    return await cart_service.set_item_quantity(
        db, user.user_id, variant_id, body.quantity, parse_if_match(if_match)
    )


@router.delete("/cart/items/{variant_id}")
async def remove_cart_item(
    variant_id: str,
    user: CurrentUser,
    db: DbSession,
    if_match: IfMatch = None,
) -> c.CartSummary:
    return await cart_service.remove_item(
        db, user.user_id, variant_id, parse_if_match(if_match)
    )


# --- Checkout and orders ------------------------------------------------------


@router.post("/checkout", status_code=201)
async def checkout(
    body: c.CheckoutRequest, user: CurrentUser, db: DbSession
) -> c.Order:
    return await order_service.checkout(db, user.user_id, body)


@router.get("/orders")
async def list_orders(user: CurrentUser, db: DbSession) -> c.OrderHistory:
    return await order_service.list_orders(db, user.user_id)


@router.get("/orders/{order_id}")
async def get_order(order_id: str, user: CurrentUser, db: DbSession) -> c.Order:
    return await order_service.get_order(db, user.user_id, order_id)
