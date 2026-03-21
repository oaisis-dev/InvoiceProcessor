FROM python:3.12-slim

WORKDIR /app

# Install shared package first (better layer caching)
COPY shared/ /tmp/shared/
RUN pip install --no-cache-dir /tmp/shared && rm -rf /tmp/shared

COPY worker-email-intake/ /tmp/worker-email-intake/
RUN pip install --no-cache-dir /tmp/worker-email-intake && rm -rf /tmp/worker-email-intake

WORKDIR /app/worker-email-intake
COPY worker-email-intake/src/ src/

ENV PYTHONPATH=/app/worker-email-intake

CMD ["python", "-m", "src.main"]
