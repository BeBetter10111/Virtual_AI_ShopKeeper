"""Measure first-chunk TTS latency and viseme coverage in English and Vietnamese."""

import argparse
import asyncio
import statistics
import time
from contextlib import aclosing

from app.schemas.contracts import Language
from app.services.speech_service import get_speech_service

SAMPLES: dict[Language, str] = {
    "en": "I can show you a blue shirt in aisle one.",
    "vi": "Tôi có thể dẫn bạn đến xem áo sơ mi xanh ở lối đi số một.",
}


async def probe(attempts: int) -> None:
    service = get_speech_service()
    print(f"provider={service.provider_name}")
    for language, sample in SAMPLES.items():
        latencies = []
        native = []
        viseme_counts = []
        for _ in range(attempts):
            started = time.perf_counter()
            async with aclosing(service.speak(sample, language)) as chunks:
                first = await anext(chunks)
                latencies.append((time.perf_counter() - started) * 1000)
                native.append(not first.used_fallback)
                viseme_counts.append(len(first.visemes))
        print(
            f"{language} first_ms={latencies[0]:.1f} "
            f"median_ms={statistics.median(latencies):.1f} max_ms={max(latencies):.1f} "
            f"native_visemes={sum(native)}/{attempts} frames_min={min(viseme_counts)}"
        )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--attempts", type=int, default=5)
    args = parser.parse_args()
    if args.attempts < 1:
        parser.error("--attempts must be at least one")
    asyncio.run(probe(args.attempts))


if __name__ == "__main__":
    main()
