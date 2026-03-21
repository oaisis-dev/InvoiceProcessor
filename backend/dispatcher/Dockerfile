FROM python:3.11-slim

WORKDIR /app

# Install shared package first (layer caching)
COPY backend/shared/ /app/shared/
RUN pip install --no-cache-dir /app/shared/

# Install dispatcher
COPY backend/dispatcher/ /app/dispatcher/
RUN pip install --no-cache-dir /app/dispatcher/

WORKDIR /app/dispatcher

EXPOSE 8080

CMD ["uvicorn", "src.main:app", "--host", "0.0.0.0", "--port", "8080"]
