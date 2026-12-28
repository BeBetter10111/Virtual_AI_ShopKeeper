import asyncio
import base64
import io
import json
import time
from typing import Any

from httpx import AsyncClient
from PIL import Image
from pytest import MonkeyPatch
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncEngine
from test_nlp_agent import FakeModel, call_chunks

from app.api.ws_handler import serve
from app.core.database import create_session_factory
from app.services.nlp_agent import ShopkeeperAgent, latest_cv_key
from app.services.session_manager import SessionManager, SqlBackend
from app.services.speech_service import MockSpeechProvider, SpeechService
from app.services.vision_service import EncodedImage, Image8, VisionService
from scripts.seed_store import make_seed_embedding, seed


class SampleEncoder:
    def load(self) -> None:
        pass

    def encode(self, rgb: Image8) -> EncodedImage:
        assert rgb.shape == (96, 96, 3)
        return EncodedImage(make_seed_embedding("prod_001"), {"shirt": 1.0})


class LocalSocket:
    headers: dict[str, str] = {}

    def __init__(self) -> None:
        self.incoming: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        self.outgoing: asyncio.Queue[dict[str, Any]] = asyncio.Queue()

    async def accept(self) -> None:
        pass

    async def close(self, code: int) -> None:
        raise AssertionError(f"Unexpected socket close code {code}")

    async def receive(self) -> dict[str, Any]:
        return await self.incoming.get()

    async def send_text(self, text: str) -> None:
        self.outgoing.put_nowait(json.loads(text))

    def send(self, event: str, payload: dict[str, Any]) -> None:
        text = json.dumps(
            {"type": event, "timestamp": int(time.time() * 1000), "payload": payload}
        )
        self.incoming.put_nowait({"type": "websocket.receive", "text": text})

    def pcm(self) -> None:
        self.incoming.put_nowait(
            {"type": "websocket.receive", "bytes": b"\x01" + bytes(640)}
        )

    async def expect(self, event: str) -> dict[str, Any]:
        async with asyncio.timeout(4):
            while True:
                message = await self.outgoing.get()
                assert message["type"] != "ERROR", message
                if message["type"] == event:
                    return dict(message["payload"])


async def test_photo_and_voice_to_checkout(
    client: AsyncClient,
    db_engine: AsyncEngine,
    redis_client: Redis,
    monkeypatch: MonkeyPatch,
) -> None:
    await seed(db_engine)
    guest = await client.post("/api/v1/auth/session", json={"mode": "guest"})
    assert guest.status_code == 200, guest.text
    session = guest.json()
    session_id, token = session["session_id"], session["access_token"]
    auth = {"Authorization": f"Bearer {token}"}
    model = FakeModel(
        [
            call_chunks("navigate_to_product", {"product_id": "prod_001"}),
            call_chunks("add_to_cart", {"variant_id": "var_001_M", "quantity": 1}),
        ]
    )
    roi_key = latest_cv_key(session_id)
    roi_saved = asyncio.Event()
    redis_set = redis_client.set

    async def track_roi(key: str, value: str, **kwargs: Any) -> Any:
        reply = await redis_set(key, value, **kwargs)
        if key == roi_key:
            roi_saved.set()
        return reply

    monkeypatch.setattr(redis_client, "set", track_roi)
    vision = VisionService(SampleEncoder())
    manager = SessionManager(
        redis=redis_client,
        backend=SqlBackend(create_session_factory(db_engine)),
        vision=vision,
        speech=SpeechService(
            MockSpeechProvider(
                transcript="Take me to the blue shirt like this.",
                language="en",
            )
        ),
        agent_provider=lambda: ShopkeeperAgent(model),
    )
    socket = LocalSocket()
    connection = asyncio.create_task(serve(socket, session_id, token, manager))
    try:
        assert (await socket.expect("SESSION_SYNC"))["cart"]["items"] == []
        photo = io.BytesIO()
        Image.new("RGB", (96, 96), (38, 76, 134)).save(photo, format="JPEG")
        await vision.analyze(photo.getvalue())
        image = base64.b64encode(photo.getvalue()).decode("ascii")
        started = time.monotonic()
        socket.send(
            "CV_FRAME_ROI",
            {
                "image_base64": image,
                "hand_confidence": 0.9,
                "gaze_target_product_id": None,
            },
        )
        await asyncio.wait_for(roi_saved.wait(), timeout=0.8)
        vision_ms = (time.monotonic() - started) * 1000
        features = await redis_client.get(roi_key)
        assert features
        visual_context = json.loads(features)
        assert visual_context["category_label"] == "shirt"

        socket.pcm()
        audio_end = time.monotonic()
        socket.send("AUDIO_END", {"audio_mode": "ptt"})
        navigation = await socket.expect("UNITY_COMMAND")
        assert any(
            command["action"] == "NAVIGATE_TO_WAYPOINT"
            and command["payload"]["waypoint_id"] == "WP_AISLE_01_SHIRTS"
            for command in navigation["commands"]
        )
        first_chunk = await socket.expect("AGENT_RESPONSE_STREAM")
        first_audio_ms = (time.monotonic() - audio_end) * 1000
        assert first_audio_ms < 1500
        assert first_chunk["audio_base64"] and first_chunk["visemes"]
        assert any(
            f"main colour {visual_context['color_name']}" in str(messages)
            for _, messages in model.calls
        )
        print(
            f"Vision {vision_ms:.1f} ms, "
            f"AUDIO_END to first chunk {first_audio_ms:.1f} ms"
        )
        while not first_chunk["is_final"]:
            first_chunk = await socket.expect("AGENT_RESPONSE_STREAM")

        socket.send(
            "TEXT_MESSAGE",
            {
                "text": "Add the medium blue shirt to the cart.",
                "language": "en",
                "want_audio": False,
            },
        )
        cart = await socket.expect("CART_UPDATED")
        assert cart["items"][0]["variant_id"] == "var_001_M"
        assert cart["item_count"] == 1

        checkout = await client.post(
            "/api/v1/checkout",
            headers=auth,
            json={
                "shipping_info": {
                    "full_name": "Sample Shopper",
                    "address": "Test",
                    "phone": "1234",
                },
                "payment_method": "SIMULATED",
            },
        )
        assert checkout.status_code == 201, checkout.text
        order = checkout.json()
        assert order["status"] == "CONFIRMED"
        assert order["total_amount"] == cart["total_amount"]
        assert order["items"] == cart["items"]
        new_cart = (await client.get("/api/v1/cart", headers=auth)).json()
        assert new_cart["cart_id"] != cart["cart_id"]
        assert new_cart["items"] == []
    finally:
        socket.incoming.put_nowait({"type": "websocket.disconnect"})
        await asyncio.wait_for(connection, timeout=5)
