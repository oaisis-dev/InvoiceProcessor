FROM python:3.12-slim

WORKDIR /app

# Install system dependencies for PyMuPDF
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
    libmupdf-dev \
    && rm -rf /var/lib/apt/lists/*

# Install shared package first (better layer caching)
COPY backend/shared/ /tmp/shared/
RUN pip install --no-cache-dir /tmp/shared && rm -rf /tmp/shared

# Install worker package (pulls deps from pyproject.toml)
COPY backend/worker-invoice-processor/ /tmp/worker/
RUN pip install --no-cache-dir /tmp/worker && rm -rf /tmp/worker

COPY backend/worker-invoice-processor/src/ src/

ENV PYTHONPATH=/app
ENV PORT=8080

EXPOSE 8080

CMD ["uvicorn", "src.main:app", "--host", "0.0.0.0", "--port", "8080"]
