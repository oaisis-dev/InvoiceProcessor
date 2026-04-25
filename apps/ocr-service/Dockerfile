FROM python:3.12-slim

# System deps:
#   poppler-utils  — pdf2image (used by pdf-to-image fallback in Unstructured fast path)
#   libmagic1      — python-magic file type detection
#   libreoffice-*  — .docx → PDF conversion at intake (~300MB, only reliable cross-platform path)
#   libgl1         — opencv-python (pulled in via unstructured[pdf] → layoutparser) dlopens libGL.so.1 at import
#   libglib2.0-0   — opencv-python runtime dependency
RUN apt-get update && apt-get install -y --no-install-recommends \
    poppler-utils \
    libmagic1 \
    libreoffice-core \
    libreoffice-writer \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Pre-install CPU-only PyTorch before the rest of the deps.
# unstructured-inference requires torch at module load time, but Cloud Run has no GPU.
# Installing CPU torch first prevents pip from later pulling the default CUDA wheel
# (which would add ~2 GB of nvidia_cublas / cudnn / nccl / triton packages for nothing).
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu

# Install app deps — torch is already satisfied above, so unstructured[pdf] won't upgrade it.
COPY pyproject.toml .
RUN pip install --no-cache-dir ".[dev]" 2>/dev/null || pip install --no-cache-dir .

COPY src/ src/

ENV PORT=8081
EXPOSE 8081

# Shell form so $PORT (Cloud Run injects this for the ingress container;
# set explicitly for sidecar containers) is honored at runtime.
CMD exec uvicorn src.main:app --host 0.0.0.0 --port ${PORT:-8081}
