FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /shopkeeper/apps/api

COPY apps/api/requirements.txt ./
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu "torch>=2.2,<3" "torchvision>=0.17" \
    && pip install --no-cache-dir -r requirements.txt

COPY apps/api/app ./app
COPY apps/api/scripts ./scripts
EXPOSE 8000
CMD ["sh", "-c", "python -m scripts.seed_store && exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --log-level warning"]
