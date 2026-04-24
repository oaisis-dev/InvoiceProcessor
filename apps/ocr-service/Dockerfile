FROM python:3.12-slim

# System deps:
#   poppler-utils, tesseract-ocr, libmagic1  — PDF parsing + OCR (Unstructured)
#   libreoffice-core, libreoffice-writer     — .docx → PDF conversion at intake
# LibreOffice adds ~300MB but is the only reliable cross-platform docx→PDF path.
RUN apt-get update && apt-get install -y --no-install-recommends \
    poppler-utils \
    tesseract-ocr \
    libmagic1 \
    libreoffice-core \
    libreoffice-writer \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Python deps
COPY pyproject.toml .
RUN pip install --no-cache-dir ".[dev]" 2>/dev/null || pip install --no-cache-dir .

COPY src/ src/

ENV PORT=8081
EXPOSE 8081

# Shell form so $PORT (Cloud Run injects this for the ingress container;
# set explicitly for sidecar containers) is honored at runtime.
CMD exec uvicorn src.main:app --host 0.0.0.0 --port ${PORT:-8081}
