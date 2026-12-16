import asyncio
import io
import time
from collections.abc import Callable, Iterator
from typing import Any

import cv2
import numpy as np
import pytest
import pytest_asyncio
from httpx import AsyncClient, Response
from numpy.typing import NDArray
from PIL import Image
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.api import rest_routes
from app.models.domain import Product
from app.schemas import contracts as c
from app.services.vision_service import (
    DEFAULT_LABELS,
    EncodedImage,
    VisionService,
    get_vision_service,
)
from scripts.seed_store import seed

URL = "/api/v1/products/visual-search"
NAVY, RED, BLACK = "#1F3A5F", "#B22222", "#1A1A1A"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def unit_vector(index: int = 0) -> list[float]:
    return [1.0 if i == index else 0.0 for i in range(512)]


def probs_for(**weights: float) -> dict[str, float]:
    labels = [spec.label for spec in DEFAULT_LABELS]
    given = {k.replace("_", " "): v for k, v in weights.items()}
    rest = [label for label in labels if label not in given]
    share = max(0.0, 1.0 - sum(given.values())) / len(rest)
    return {**{label: share for label in rest}, **given}


class FakeEncoder:
    """Stands in for CLIP: fixed probabilities and embedding; records its input."""

    def __init__(
        self, probs: dict[str, float] | None = None, delay: float = 0.0
    ) -> None:
        self.probs = probs or probs_for(shirt=0.9)
        self.delay = delay
        self.shapes: list[tuple[int, ...]] = []

    def load(self) -> None:
        pass

    def encode(self, rgb: NDArray[np.uint8]) -> EncodedImage:
        self.shapes.append(tuple(rgb.shape))
        if self.delay:
            time.sleep(self.delay)  # runs in a worker thread, like the real model
        return EncodedImage(unit_vector(0), self.probs)


def bgr(hex_color: str) -> tuple[int, int, int]:
    return (int(hex_color[5:7], 16), int(hex_color[3:5], 16), int(hex_color[1:3], 16))


def solid(hex_color: str, width: int = 320, height: int = 320) -> NDArray[np.uint8]:
    frame = np.zeros((height, width, 3), dtype=np.uint8)
    frame[:] = bgr(hex_color)
    return frame


def png(frame: NDArray[np.uint8]) -> bytes:
    return cv2.imencode(".png", frame)[1].tobytes()


def jpeg(frame: NDArray[np.uint8]) -> bytes:
    return cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 80])[1].tobytes()


def encoded(image_format: str) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (64, 64), (200, 30, 30)).save(buffer, format=image_format)
    return buffer.getvalue()


async def upload(
    client: AsyncClient,
    headers: dict[str, str],
    data: bytes,
    *,
    filename: str = "photo.png",
    content_type: str = "image/png",
    query_text: str | None = None,
    field: str = "image",
) -> Response:
    form = {"query_text": query_text} if query_text is not None else None
    return await client.post(
        URL, headers=headers, files={field: (filename, data, content_type)}, data=form
    )


def assert_error(response: Response, status: int, code: str) -> dict[str, Any]:
    assert response.status_code == status, response.text
    body = response.json()
    c.ApiError.model_validate(body)
    assert body["error"]["code"] == code
    error: dict[str, Any] = body["error"]
    return error


def ids(response: Response, key: str = "matches") -> list[str]:
    return [m["product_id"] for m in response.json()[key]]


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest_asyncio.fixture
async def seeded(db_engine: AsyncEngine) -> None:
    await seed(db_engine)


@pytest_asyncio.fixture
async def neutral(db_session: AsyncSession, seeded: None) -> None:
    """Same embedding everywhere, so only colour decides the ranking."""
    await db_session.execute(update(Product).values(image_embedding=unit_vector(0)))
    await db_session.commit()


@pytest_asyncio.fixture
async def auth(client: AsyncClient, seeded: None) -> dict[str, str]:
    response = await client.post("/api/v1/auth/session", json={"mode": "guest"})
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


@pytest.fixture
def install_vision() -> Iterator[Callable[[FakeEncoder], VisionService]]:
    """Swap the vision service used by the endpoint for one with a fake encoder."""
    from app.main import app

    def install(encoder: FakeEncoder) -> VisionService:
        service = VisionService(encoder)
        app.dependency_overrides[get_vision_service] = lambda: service
        return service

    yield install
    app.dependency_overrides.pop(get_vision_service, None)


# ---------------------------------------------------------------------------
# Successful searches
# ---------------------------------------------------------------------------


async def test_a_shirt_photo_finds_the_matching_shirt(
    client: AsyncClient, auth: dict[str, str], neutral: None, install_vision: Any
) -> None:
    install_vision(FakeEncoder())
    response = await upload(client, auth, jpeg(solid(NAVY)), filename="shirt.jpg",
                            content_type="image/jpeg")

    assert response.status_code == 200, response.text
    body = c.VisualSearchResponse.model_validate(response.json())
    assert body.detected_color_name == "Navy Blue"
    assert (body.category_label, body.is_in_domain) == ("shirt", True)
    assert body.quality_warning is None
    best = body.matches[0]
    assert best.product_id == "prod_001" and best.waypoint_id == "WP_AISLE_01_SHIRTS"
    assert best.in_stock is True and body.alternatives == []
    found = {m.product_id for m in body.matches}
    assert found == {"prod_001", "prod_002", "prod_003", "prod_004"}


@pytest.mark.parametrize("image_format", ["JPEG", "PNG", "WEBP"])
async def test_jpeg_png_and_webp_are_accepted(
    client: AsyncClient, auth: dict[str, str], neutral: None, install_vision: Any,
    image_format: str,
) -> None:
    install_vision(FakeEncoder())
    buffer = io.BytesIO()
    Image.new("RGB", (200, 200), (31, 58, 95)).save(buffer, format=image_format)
    response = await upload(client, auth, buffer.getvalue())
    assert response.status_code == 200, response.text
    assert response.json()["detected_color_name"] == "Navy Blue"


async def test_large_images_are_downscaled_to_320_pixels_before_analysis(
    client: AsyncClient, auth: dict[str, str], neutral: None, install_vision: Any
) -> None:
    encoder = FakeEncoder()
    install_vision(encoder)
    response = await upload(client, auth, jpeg(solid(NAVY, 1200, 900)))

    assert response.status_code == 200
    (shape,) = encoder.shapes
    assert max(shape[:2]) <= 320
    assert shape[0] < shape[1]  # the aspect ratio is kept


async def test_a_sold_out_match_comes_with_an_alternative(
    client: AsyncClient, auth: dict[str, str], neutral: None, install_vision: Any
) -> None:
    install_vision(FakeEncoder())
    response = await upload(client, auth, png(solid(RED)))

    body = response.json()
    assert (body["matches"][0]["product_id"], body["matches"][0]["in_stock"]) == (
        "prod_003", False,
    )
    assert ids(response, "alternatives") == ["prod_004"]
    assert body["alternatives"][0]["delta_e00"] < 10


async def test_an_object_the_store_does_not_sell_gets_no_matches(
    client: AsyncClient, auth: dict[str, str], neutral: None, install_vision: Any
) -> None:
    install_vision(FakeEncoder(probs_for(mug=0.92)))
    response = await upload(client, auth, png(solid("#808080")))

    body = c.VisualSearchResponse.model_validate(response.json())
    assert (body.is_in_domain, body.category_label) == (False, "mug")
    assert body.matches == [] and body.alternatives == []
    assert body.category_confidence < 0.45


@pytest.mark.parametrize(
    ("level", "warning"), [(15, "LOW_LIGHT"), (128, None), (250, "OVEREXPOSED")]
)
async def test_brightness_problems_are_reported(
    client: AsyncClient, auth: dict[str, str], neutral: None, install_vision: Any,
    level: int, warning: str | None,
) -> None:
    install_vision(FakeEncoder())
    frame = np.full((320, 320, 3), level, dtype=np.uint8)
    response = await upload(client, auth, png(frame))
    assert response.status_code == 200
    assert response.json()["quality_warning"] == warning


# ---------------------------------------------------------------------------
# query_text
# ---------------------------------------------------------------------------


async def test_query_text_takes_priority_over_the_detected_category(
    client: AsyncClient, auth: dict[str, str], neutral: None, install_vision: Any
) -> None:
    install_vision(FakeEncoder())  # the photo looks like a shirt...
    response = await upload(client, auth, png(solid(BLACK)), query_text="jacket")

    assert response.status_code == 200
    assert ids(response) == ["prod_005", "prod_006"]  # ...but the words say jackets
    assert response.json()["category_label"] == "shirt"  # detection is still reported


async def test_query_text_works_for_a_colour_reference_that_is_not_a_garment(
    client: AsyncClient, auth: dict[str, str], neutral: None, install_vision: Any
) -> None:
    install_vision(FakeEncoder(probs_for(mug=0.92)))
    response = await upload(client, auth, png(solid(NAVY)), query_text="shirt")

    body = response.json()
    assert body["is_in_domain"] is False
    assert ids(response)[0] == "prod_001"  # shirts ranked by the navy colour


async def test_query_text_with_a_sold_out_best_match_offers_alternatives(
    client: AsyncClient, auth: dict[str, str], neutral: None, install_vision: Any
) -> None:
    install_vision(FakeEncoder())
    response = await upload(client, auth, png(solid(RED)), query_text="shirt")
    assert ids(response)[0] == "prod_003"
    assert ids(response, "alternatives") == ["prod_004"]


async def test_blank_query_text_is_ignored(
    client: AsyncClient, auth: dict[str, str], neutral: None, install_vision: Any
) -> None:
    install_vision(FakeEncoder())
    blank = await upload(client, auth, png(solid(NAVY)), query_text="   ")
    plain = await upload(client, auth, png(solid(NAVY)))
    assert blank.json() == plain.json()


async def test_query_text_that_matches_nothing_gives_no_matches(
    client: AsyncClient, auth: dict[str, str], neutral: None, install_vision: Any
) -> None:
    install_vision(FakeEncoder())
    response = await upload(client, auth, png(solid(NAVY)), query_text="spaceship")
    assert response.status_code == 200 and response.json()["matches"] == []


async def test_overlong_query_text_is_rejected(
    client: AsyncClient, auth: dict[str, str], install_vision: Any
) -> None:
    install_vision(FakeEncoder())
    response = await upload(client, auth, png(solid(NAVY)), query_text="x" * 201)
    assert_error(response, 422, "VALIDATION_ERROR")


# ---------------------------------------------------------------------------
# Bad uploads
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("data", "name", "status"),
    [
        (b"this is plainly not an image", "notes.txt", 415),
        (encoded("GIF"), "photo.gif", 415),  # real images, but not supported formats
        (encoded("BMP"), "photo.bmp", 415),
        (encoded("TIFF"), "photo.tiff", 415),
        (b"\xff\xd8\xff" + b"\x00" * 40, "broken.jpg", 415),
        (b"", "empty.png", 422),
    ],
    ids=["text file", "gif", "bmp", "tiff", "damaged jpeg", "empty file"],
)
async def test_unreadable_uploads_are_image_invalid(
    client: AsyncClient, auth: dict[str, str], install_vision: Any,
    data: bytes, name: str, status: int,
) -> None:
    install_vision(FakeEncoder())
    response = await upload(client, auth, data, filename=name)
    assert_error(response, status, "IMAGE_INVALID")


async def test_uploads_over_2_mb_are_rejected_but_exactly_2_mb_is_not_a_size_error(
    client: AsyncClient, auth: dict[str, str], install_vision: Any
) -> None:
    install_vision(FakeEncoder())
    too_big = await upload(client, auth, b"\x00" * (rest_routes.MAX_UPLOAD_BYTES + 1))
    error = assert_error(too_big, 422, "IMAGE_INVALID")
    assert "2 MB" in error["message"]

    at_limit = await upload(client, auth, b"\x00" * rest_routes.MAX_UPLOAD_BYTES)
    # It passes the size check, but is not an image.
    assert_error(at_limit, 415, "IMAGE_INVALID")


async def test_absurd_dimensions_and_tiny_images_are_rejected(
    client: AsyncClient, auth: dict[str, str], install_vision: Any
) -> None:
    install_vision(FakeEncoder())
    huge = np.zeros((5000, 5000, 3), dtype=np.uint8)  # 25 million pixels, tiny as a PNG
    assert_error(await upload(client, auth, png(huge)), 422, "IMAGE_INVALID")
    tiny = np.zeros((8, 8, 3), dtype=np.uint8)
    assert_error(await upload(client, auth, png(tiny)), 422, "IMAGE_INVALID")


async def test_a_missing_image_field_is_a_validation_error(
    client: AsyncClient, auth: dict[str, str], install_vision: Any
) -> None:
    install_vision(FakeEncoder())
    wrong_field = await upload(client, auth, png(solid(NAVY)), field="file")
    assert_error(wrong_field, 422, "VALIDATION_ERROR")


async def test_a_token_is_required(client: AsyncClient, seeded: None) -> None:
    response = await upload(client, {}, png(solid(NAVY)))
    assert_error(response, 401, "UNAUTHORIZED")


# ---------------------------------------------------------------------------
# Rate limit and responsiveness
# ---------------------------------------------------------------------------


async def test_uploads_are_rate_limited_per_user(
    client: AsyncClient, auth: dict[str, str], neutral: None, install_vision: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    install_vision(FakeEncoder())
    monkeypatch.setattr(rest_routes, "VISUAL_SEARCH_PER_MINUTE", 3)
    image = png(solid(NAVY))

    for _ in range(3):
        assert (await upload(client, auth, image)).status_code == 200
    assert_error(await upload(client, auth, image), 429, "RATE_LIMITED")

    other = await client.post("/api/v1/auth/session", json={"mode": "guest"})
    other_auth = {"Authorization": f"Bearer {other.json()['access_token']}"}
    assert (await upload(client, other_auth, image)).status_code == 200


async def test_invalid_uploads_count_towards_the_limit(
    client: AsyncClient, auth: dict[str, str], install_vision: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    install_vision(FakeEncoder())
    monkeypatch.setattr(rest_routes, "VISUAL_SEARCH_PER_MINUTE", 2)
    for _ in range(2):
        assert_error(await upload(client, auth, b"junk"), 415, "IMAGE_INVALID")
    assert_error(await upload(client, auth, b"junk"), 429, "RATE_LIMITED")


async def test_analysis_does_not_block_the_event_loop(
    client: AsyncClient, auth: dict[str, str], neutral: None, install_vision: Any
) -> None:
    install_vision(FakeEncoder(delay=0.4))  # a slow model pass, in a worker thread
    stop = asyncio.Event()

    async def ticker() -> list[float]:
        gaps, last = [], time.perf_counter()
        while not stop.is_set():
            await asyncio.sleep(0.01)
            now = time.perf_counter()
            gaps.append(now - last)
            last = now
        return gaps

    watcher = asyncio.create_task(ticker())
    started = time.perf_counter()
    response = await upload(client, auth, png(solid(NAVY)))
    elapsed = time.perf_counter() - started
    stop.set()
    gaps = await watcher

    assert response.status_code == 200
    assert elapsed >= 0.4  # the slow analysis really happened during the request
    assert max(gaps) < 0.1  # ...while the event loop kept running
