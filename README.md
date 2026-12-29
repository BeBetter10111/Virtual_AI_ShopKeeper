# Virtual AI Shopkeeper

A browser-based retail simulator with a Unity WebGL store, a React storefront, and a FastAPI shopkeeper. You can browse, search with a photo, chat, inspect products, and place simulated orders.

## Run the store

1. Copy `.env.example` to `.env` if you do not already have one.
2. Open `apps/unity-client` in Unity 6000.6.3f1 with Web Build Support. Use **Shopkeeper → Build WebGL** to write the build to `apps/web/public/webgl-build`. The catalog and online shop work without a Unity build.
3. Run `docker compose up --build`. Open `http://localhost:8080` and enter as a guest. PostgreSQL is seeded on the first API startup.

If those host ports are in use, set `POSTGRES_PORT`, `REDIS_PORT`, `MAILPIT_PORT`, `MAILPIT_SMTP_PORT`, or `NGINX_PORT` before starting Compose. The services keep their internal ports.

Camera and microphone access require localhost or HTTPS. The default mock speech provider exercises streaming. Set `SPEECH_PROVIDER=azure`, `AZURE_SPEECH_KEY`, and `AZURE_SPEECH_REGION` for spoken conversations. Configure `LLM_MODEL` and the corresponding provider credentials for model-backed replies. Camera search uses the MediaPipe hand model. Set `VITE_HAND_MODEL_URL` to override its hosted model URL when building locally.

Email verification and password reset use six-digit codes. In development, Mailpit catches every email: read them at `http://localhost:8025`. To send real email, set the `SMTP_*` and `MAIL_FROM` variables shown in `.env.example`.

## Verify locally

Run the API commands from `apps/api` after installing `requirements.txt`. Run the web commands separately from `apps/web`.

```text
python -m pytest
python -m scripts.tts_viseme_probe
npm ci
npm run typecheck
npm run lint
npm test
npm run build
```

The database integration tests need PostgreSQL with pgvector and a Redis test database. The Python fixtures use a PostgreSQL database ending in `_test` and a separate Redis index. See [spike notes](docs/spikes/SPIKE-REPORT.md) for the memory and latency measurements.
