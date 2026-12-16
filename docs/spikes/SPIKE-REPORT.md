# Browser memory and voice latency spike

The local Python integration tests ran against isolated PostgreSQL and Redis containers. The voice test used scripted speech and language-model providers. The image test used real JPEG decoding and color extraction and a fixed embedding.

| Measurement | Local result | Project target |
| --- | ---: | ---: |
| Camera ROI to stored visual features | 763.6 ms cold, 28.2 ms warmed | < 800 ms |
| `AUDIO_END` to first response chunk | 110.9 ms and 344.7 ms across two runs | < 1,500 ms |
| English mock TTS first chunk, median of five | 0.6 ms | End-to-end target above |
| Vietnamese mock TTS first chunk, median of five | 0.6 ms | End-to-end target above |

Chromium’s synthetic camera produced a 320 × 320 JPEG of 2,684 bytes through MediaPipe. Its synthetic microphone produced 20 ms PCM frames, followed by `AUDIO_END` when push-to-talk was released.

The mock provider produced at least 30 English and 40 Vietnamese text-derived viseme frames. It uses placeholder audio. Measure Azure speech separately with real audio and provider credentials before evaluating live latency or native viseme quality.

## Measure the browser session

Export the Unity WebGL build and serve the probe at the same origin as the app, for example by copying `memory_probe.html` into `apps/web/public` for a local test build. Enter a guest session and record the browser task manager’s tab memory footprint with the 3D store open, the camera enabled, and a product preview open. After 20 open and close cycles, sample again and check for sustained JS or GPU memory growth. Check the full session against the 512 MB budget and confirm at least 30 FPS during normal navigation.

The local Unity editor had no valid license, so the WebGL memory, FPS, live lip-sync, and spoken navigation checks are pending. The results above measure the local server pipeline with test providers.
